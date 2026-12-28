import { Buffer } from "node:buffer";
import { buffer, text } from "node:stream/consumers";
import { describe, expect, it, vi } from "vitest";
import { authSys } from "../../src/index.ts";
import { connect } from "./connect.mjs";
import { expectAccessDenied, openExport, versions } from "./helpers.mjs";

const GIB = 2n ** 30n;
const LIMIT = 2n ** 32n;
const LARGE_SIZE = LIMIT + 65537n;
const TWO_GIB_MARKER = "NFS-2GIB-MARKER!";
const FOUR_GIB_MARKER = "NFS-4GIB-MARKER!";
const EOF_MARKER = "NFS-EOF--MARKER!";

const pattern = Buffer.from(Uint8Array.from({ length: 1024 * 1024 + 37 }, (_, i) => i % 251));

async function open(version, path) {
  const client = await openExport(version);
  const { handle, attributes } = await client.lookupPath(path);
  return { client, handle, attributes };
}

describe.each(versions)("$name streaming", (version) => {
  it("streams a complete file in multiple chunks", async () => {
    const { client, handle } = await open(version, "/pattern.bin");
    const chunks = [];
    for await (const chunk of client.readStream(handle)) {
      chunks.push(chunk);
    }
    expect(chunks.length).toBeGreaterThan(1);
    // Buffer.equals avoids a slow element-by-element matcher.
    expect(Buffer.concat(chunks).equals(pattern)).toBe(true);
  });

  it("streams an unaligned exclusive range", async () => {
    const { client, handle } = await open(version, "/pattern.bin");
    const stream = client.readStream(handle, { start: 4099n, end: 70001n, chunkSize: 8191 });
    expect((await buffer(stream)).equals(pattern.subarray(4099, 70001))).toBe(true);
  });

  it("returns a short final read", async () => {
    const { client, handle } = await open(version, "/pattern.bin");
    const { data, eof } = await client.read(handle, BigInt(pattern.length - 10), 64);
    expect(data).toEqual(new Uint8Array(pattern.subarray(-10)));
    expect(eof).toBe(true);
  });

  it.each([["at", 0], ["beyond", 1000]])("reads nothing %s EOF", async (_, distance) => {
    const { client, handle } = await open(version, "/pattern.bin");
    const { data, eof } = await client.read(handle, BigInt(pattern.length + distance), 64);
    expect(data.length).toBe(0);
    expect(eof).toBe(true);
  });

  it("reads a sparse hole as zeros", async () => {
    const { client, handle } = await open(version, "/sparse-4g-minus-1.bin");
    const { data, eof } = await client.read(handle, GIB, 4096);
    expect(data).toEqual(new Uint8Array(4096));
    expect(eof).toBe(false);
  });

  it("reads across 2 GiB", async () => {
    const { client, handle } = await open(version, "/sparse-4g-minus-1.bin");
    const start = 2n * GIB - 8n;
    const stream = client.readStream(handle, { start, end: start + 16n, chunkSize: 5 });
    expect(await text(stream)).toBe(TWO_GIB_MARKER);
  });

  it("reads the last byte below the 32-bit limit", async () => {
    const { client, handle, attributes } = await open(version, "/sparse-4g-minus-1.bin");
    expect(attributes.size).toBe(0xffffffffn);

    const stream = client.readStream(handle, { start: 0xffffffffn - 16n, end: 0xffffffffn });
    expect(await text(stream)).toBe(EOF_MARKER);

    const last = await client.read(handle, 0xfffffffen, 64);
    expect(last.data).toEqual(new Uint8Array(Buffer.from("!")));
    expect(last.eof).toBe(true);

    const end = await client.read(handle, 0xffffffffn, 64);
    expect(end.data.length).toBe(0);
    expect(end.eof).toBe(true);
  });

  async function openStream(path, autoClose) {
    let socket;
    const client = await openExport(version, {
      path: "/identity",
      credential: authSys({ uid: 1103, gid: 2103 }),
      connect(address) {
        // The last socket opened is the NFS connection.
        socket = connect(address);
        socket.close = vi.fn(socket.close);
        return socket;
      },
    });
    const { handle } = await client.lookupPath(path);
    // One byte per READ leaves work outstanding when a stream is cancelled.
    return { client, socket, stream: client.readStream(handle, { chunkSize: 1, autoClose }) };
  }

  async function expectClosedOnce(client, socket, autoClose) {
    if (autoClose) {
      // Only cancellation waits for the close.
      await expect.poll(() => socket.close.mock.calls.length).toBe(1);
    } else {
      await client.getattr(client.root);
      expect(socket.close).not.toHaveBeenCalled();
    }
    await client.close();
    expect(socket.close).toHaveBeenCalledTimes(1);
  }

  it.each([true, false])("closes once after completion with autoClose %s", async (autoClose) => {
    const { client, socket, stream } = await openStream("public.txt", autoClose);
    expect(await text(stream)).toBe("public.txt");
    await expectClosedOnce(client, socket, autoClose);
  });

  it.each([true, false])("closes once after cancellation with autoClose %s", async (autoClose) => {
    const { client, socket, stream } = await openStream("public.txt", autoClose);
    const reader = stream.getReader();
    expect((await reader.read()).done).toBe(false);
    await reader.cancel();
    await expectClosedOnce(client, socket, autoClose);
  });

  it.each([true, false])("closes once after failure with autoClose %s", async (autoClose) => {
    const { client, socket, stream } = await openStream("owner.txt", autoClose);
    await expectAccessDenied(version, text(stream));
    await expectClosedOnce(client, socket, autoClose);
  });
});

const [v2, v3] = versions;

describe("NFSv2 offset limit", () => {
  it("rejects 2^32 without sending a READ", async () => {
    const { client, handle } = await open(v2, "/sparse-4g-minus-1.bin");
    const call = vi.spyOn(client.rpc, "call");
    await expect(client.read(handle, LIMIT, 1)).rejects.toThrow(RangeError);
    expect(() => client.readStream(handle, { start: LIMIT })).toThrow(RangeError);
    expect(() => client.readStream(handle, { end: LIMIT })).toThrow(RangeError);
    expect(call).not.toHaveBeenCalled();
  });
});

describe("NFSv3 64-bit offsets", () => {
  it("reads across 4 GiB", async () => {
    const { client, handle, attributes } = await open(v3, "/sparse-over-4g.bin");
    expect(attributes.size).toBe(LARGE_SIZE);
    const stream = client.readStream(handle, { start: LIMIT - 8n, end: LIMIT + 8n, chunkSize: 5 });
    expect(await text(stream)).toBe(FOUR_GIB_MARKER);
  });

  it("reads above 4 GiB", async () => {
    const { client, handle } = await open(v3, "/sparse-over-4g.bin");
    const hole = await client.read(handle, LIMIT + 4096n, 4096);
    expect(hole.data).toEqual(new Uint8Array(4096));
    expect(hole.eof).toBe(false);

    expect(await text(client.readStream(handle, { start: LARGE_SIZE - 16n }))).toBe(EOF_MARKER);
  });

  it("reads nothing at EOF above 4 GiB", async () => {
    const { client, handle } = await open(v3, "/sparse-over-4g.bin");
    const { data, eof } = await client.read(handle, LARGE_SIZE, 64);
    expect(data.length).toBe(0);
    expect(eof).toBe(true);
  });
});
