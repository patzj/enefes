import { describe, expect, it } from "vitest";
import { Nfs3Client } from "../../../../src/nfs/v3/client.js";
import { FileType, Nfs3Procedure, Nfs3Status, NfsError, readHandle } from "../../../../src/nfs/v3/types.js";
import { RpcClient } from "../../../../src/rpc/client.js";
import { fattr, writeFattr3, writePostOpAttr } from "../../helpers/nfs.js";
import { type FakeCall, fakeServer } from "../../helpers/server.js";

// A tiny tree: root (0) contains "movies" (1), which contains "a.mp4" (2).
const content = Uint8Array.from({ length: 1000 }, (_, index) => index & 0xff);
const directories: Record<number, Record<string, number>> = {
  0: { movies: 1 },
  1: { "a.mp4": 2 },
};
const attributes: Record<number, ReturnType<typeof fattr>> = {
  0: fattr({ type: FileType.Directory, fileid: 10n }),
  1: fattr({ type: FileType.Directory, fileid: 11n }),
  2: fattr({ size: BigInt(content.length), fileid: 12n }),
};
const listing = [".", "..", "movies"];
const verifier = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);

/**
 * Serves the tree above. Handles are single bytes. READ returns at most
 * maxRead bytes, and READDIR returns one entry per call to exercise paging.
 */
function nfsServer(maxRead = Infinity) {
  return fakeServer((call: FakeCall, results) => {
    const handle = readHandle(call.args)[0]!;

    switch (call.procedure) {
      case Nfs3Procedure.GetAttr:
        results.writeEnum(Nfs3Status.Ok);
        writeFattr3(results, attributes[handle]!);
        return;
      case Nfs3Procedure.Lookup: {
        const child = directories[handle]?.[call.args.readString()];
        if (child === undefined) {
          results.writeEnum(Nfs3Status.NoEnt);
          writePostOpAttr(results);
          return;
        }
        results.writeEnum(Nfs3Status.Ok);
        results.writeOpaque(Uint8Array.of(child));
        writePostOpAttr(results, child === 1 ? undefined : attributes[child]);
        writePostOpAttr(results);
        return;
      }
      case Nfs3Procedure.Read: {
        const offset = Number(call.args.readUint64());
        const count = Math.min(call.args.readUint32(), maxRead);
        const data = content.subarray(offset, offset + count);
        results.writeEnum(Nfs3Status.Ok);
        writePostOpAttr(results, attributes[handle]);
        results.writeUint32(data.length);
        results.writeBool(offset + data.length >= content.length);
        results.writeOpaque(data);
        return;
      }
      case Nfs3Procedure.ReadDir: {
        const cookie = Number(call.args.readUint64());
        const sentVerifier = call.args.readFixedOpaque(8);
        if (cookie > 0 && sentVerifier.some((byte, index) => byte !== verifier[index])) {
          results.writeEnum(Nfs3Status.BadCookie);
          return;
        }
        results.writeEnum(Nfs3Status.Ok);
        writePostOpAttr(results);
        results.writeFixedOpaque(verifier);
        results.writeBool(true);
        results.writeUint64(BigInt(100 + cookie));
        results.writeString(listing[cookie]!);
        results.writeUint64(BigInt(cookie + 1));
        results.writeBool(false);
        results.writeBool(cookie + 1 === listing.length);
        return;
      }
    }
  });
}

function client(maxRead?: number) {
  const server = nfsServer(maxRead);
  return { server, nfs: new Nfs3Client(new RpcClient(server), Uint8Array.of(0)) };
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<number[]> {
  const bytes: number[] = [];
  for await (const chunk of stream) {
    bytes.push(...chunk);
  }
  return bytes;
}

describe("Nfs3Client", () => {
  it("gets attributes", async () => {
    const { server, nfs } = client();

    expect(await nfs.getattr(Uint8Array.of(2))).toEqual(attributes[2]);
    expect(server.calls[0]).toMatchObject({ program: 100003, version: 3, procedure: 1 });
  });

  it("looks up a name in a directory", async () => {
    const { nfs } = client();

    expect(await nfs.lookup(Uint8Array.of(1), "a.mp4")).toEqual({
      handle: Uint8Array.of(2),
      attributes: attributes[2],
    });
  });

  it("throws NfsError for a missing name", async () => {
    const { nfs } = client();

    const error = await nfs.lookup(Uint8Array.of(0), "nope").catch((error: unknown) => error);

    expect(error).toBeInstanceOf(NfsError);
    expect(error).toHaveProperty("status", Nfs3Status.NoEnt);
  });

  it("resolves a path from the root, ignoring empty and dot components", async () => {
    const { nfs } = client();

    expect(await nfs.lookupPath("/movies/./a.mp4")).toEqual({
      handle: Uint8Array.of(2),
      attributes: attributes[2],
    });
  });

  it("fetches attributes when the last lookup omits them", async () => {
    const { server, nfs } = client();

    expect(await nfs.lookupPath("movies")).toEqual({
      handle: Uint8Array.of(1),
      attributes: attributes[1],
    });
    expect(server.calls.map((call) => call.procedure)).toEqual([
      Nfs3Procedure.Lookup,
      Nfs3Procedure.GetAttr,
    ]);
  });

  it.each(["", "a/b", "a\0b"])("rejects the invalid name %j", async (name) => {
    const { server, nfs } = client();

    await expect(nfs.lookup(Uint8Array.of(0), name)).rejects.toThrow("NFS name invalid");
    expect(server.calls).toHaveLength(0);
  });

  it("rejects a path that escapes the starting directory", async () => {
    const { server, nfs } = client();

    await expect(nfs.lookupPath("movies/../../etc", Uint8Array.of(1))).rejects.toThrow("NFS path escapes directory");
    expect(server.calls).toHaveLength(0);
  });

  it("resolves an empty path to the root", async () => {
    const { nfs } = client();

    expect(await nfs.lookupPath("/")).toEqual({ handle: Uint8Array.of(0), attributes: attributes[0] });
  });

  it("reads bytes at an offset", async () => {
    const { nfs } = client();

    const result = await nfs.read(Uint8Array.of(2), 10n, 4);

    expect(result).toEqual({ data: Uint8Array.of(10, 11, 12, 13), eof: false, attributes: attributes[2] });
  });

  it("reports end of file", async () => {
    const { nfs } = client();

    const result = await nfs.read(Uint8Array.of(2), 998n, 100);

    expect(Array.from(result.data)).toEqual([998 & 0xff, 999 & 0xff]);
    expect(result.eof).toBe(true);
  });

  it("rejects a read reply with more data than requested", async () => {
    const server = fakeServer((call, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeUint32(8);
      results.writeBool(false);
      results.writeOpaque(new Uint8Array(8));
    });
    const nfs = new Nfs3Client(new RpcClient(server), Uint8Array.of(0));

    await expect(nfs.read(Uint8Array.of(2), 0n, 4)).rejects.toThrow("NFS read returned too much data");
  });

  it("errors when a directory listing makes no progress", async () => {
    const server = fakeServer((call, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeFixedOpaque(verifier);
      results.writeBool(false);
      results.writeBool(false);
    });
    const nfs = new Nfs3Client(new RpcClient(server), Uint8Array.of(0));

    await expect(nfs.readdir(Uint8Array.of(0))).rejects.toThrow("NFS readdir made no progress");
    expect(server.calls).toHaveLength(1);
  });

  it("errors when a directory listing returns to an earlier cookie", async () => {
    // Cookies cycle 1, 2, 1, 2, ..., which would loop forever.
    const server = fakeServer((call, results) => {
      readHandle(call.args);
      const cookie = call.args.readUint64();
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeFixedOpaque(verifier);
      results.writeBool(true);
      results.writeUint64(cookie);
      results.writeString(`entry${cookie}`);
      results.writeUint64(cookie === 2n ? 1n : cookie + 1n);
      results.writeBool(false);
      results.writeBool(false);
    });
    const nfs = new Nfs3Client(new RpcClient(server), Uint8Array.of(0));

    await expect(nfs.readdir(Uint8Array.of(0))).rejects.toThrow("NFS readdir made no progress");
    expect(server.calls).toHaveLength(3);
  });

  it("lists a directory across multiple calls, resending the cookie verifier", async () => {
    const { server, nfs } = client();

    expect(await nfs.readdir(Uint8Array.of(0))).toEqual([
      { fileid: 100n, name: "." },
      { fileid: 101n, name: ".." },
      { fileid: 102n, name: "movies" },
    ]);
    expect(server.calls).toHaveLength(3);
  });

  it("closes the connection", async () => {
    const { server, nfs } = client();

    await nfs.close();

    expect(server.closed).toBe(true);
  });
});

describe("Nfs3Client.readStream", () => {
  it("streams a whole file in chunks", async () => {
    const { server, nfs } = client();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { chunkSize: 300 }))).toEqual(Array.from(content));
    expect(server.calls).toHaveLength(4);
  });

  it("streams a byte range with an exclusive end", async () => {
    const { nfs } = client();

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 100n, end: 350n, chunkSize: 100 }));

    expect(bytes).toEqual(Array.from(content.subarray(100, 350)));
  });

  it("continues after short reads", async () => {
    const { nfs } = client(64);

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 900n }));

    expect(bytes).toEqual(Array.from(content.subarray(900)));
  });

  it("stops at end of file when the range extends past it", async () => {
    const { nfs } = client();

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 990n, end: 2000n }));

    expect(bytes).toEqual(Array.from(content.subarray(990)));
  });

  it("is empty for an empty range without calling the server", async () => {
    const { server, nfs } = client();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { start: 5n, end: 5n }))).toEqual([]);
    expect(server.calls).toHaveLength(0);
  });

  it("errors when the server makes no progress", async () => {
    const { nfs } = client(0);

    await expect(collect(nfs.readStream(Uint8Array.of(2)))).rejects.toThrow("NFS read returned no data");
  });

  it("leaves the client open by default", async () => {
    const { server, nfs } = client();

    await collect(nfs.readStream(Uint8Array.of(2)));

    expect(server.closed).toBe(false);
  });

  it("closes the client at end of file with autoClose", async () => {
    const { server, nfs } = client();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { autoClose: true }))).toEqual(Array.from(content));
    expect(server.closed).toBe(true);
  });

  it("closes the client when a read fails with autoClose", async () => {
    const { server, nfs } = client(0);

    await expect(collect(nfs.readStream(Uint8Array.of(2), { autoClose: true })))
      .rejects.toThrow("NFS read returned no data");
    expect(server.closed).toBe(true);
  });

  it("closes the client when cancelled with autoClose", async () => {
    const { server, nfs } = client();
    const reader = nfs.readStream(Uint8Array.of(2), { autoClose: true, chunkSize: 100 }).getReader();

    await reader.read();
    await reader.cancel();

    expect(server.closed).toBe(true);
  });
});
