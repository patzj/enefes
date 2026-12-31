import { describe, expect, it } from "vitest";
import { Nfs2Client, Nfs2Error, Nfs2FileType, Nfs2Status, RpcClient } from "../../../../src/index.js";
import type { XdrWriter } from "../../../../src/xdr/writer.js";
import { fakeServer, type FakeHandler } from "../../helpers/server.js";

const root = new Uint8Array(32).fill(1);
const file = new Uint8Array(32).fill(2);

function setup(handler: FakeHandler) {
  const server = fakeServer(handler);
  return { server, client: new Nfs2Client(new RpcClient(server), root) };
}

function writeFattr2(writer: XdrWriter, size = 0xffffffff) {
  for (const value of [1, 0o100644, 2, 3, 4, size, 4096, 6, 7, 0x80000000, 0xffffffff,
    10, 111111, 20, 222222, 30, 333333]) {
    writer.writeUint32(value);
  }
}

describe("NFSv2 attributes and lookup", () => {
  it("decodes unsigned fields and microsecond times for the mount root", async () => {
    const { server, client } = setup((_, results) => {
      results.writeEnum(0);
      writeFattr2(results);
    });
    expect(await client.lookupPath("/./")).toEqual({
      handle: root,
      attributes: {
        type: Nfs2FileType.Regular, mode: 0o100644, nlink: 2, uid: 3, gid: 4,
        size: 0xffffffffn, blocksize: 4096, rdev: 6, blocks: 7,
        fsid: 0x80000000n, fileid: 0xffffffffn,
        atime: { seconds: 10, useconds: 111111 },
        mtime: { seconds: 20, useconds: 222222 },
        ctime: { seconds: 30, useconds: 333333 },
      },
    });
    expect(server.calls[0]).toMatchObject({ program: 100003, version: 2, procedure: 1 });
    expect(server.calls[0]!.args.readFixedOpaque(32)).toEqual(root);
  });

  it("uses LOOKUP procedure 4 and the previous handle for each component", async () => {
    const { server, client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeFixedOpaque(file);
      writeFattr2(results, 12);
    });
    const name = "é".repeat(127) + "a";
    const result = await client.lookupPath("/dir//./" + name);
    expect(result).toMatchObject({ handle: file, attributes: { size: 12n } });
    expect(server.calls).toHaveLength(2);
    for (const [index, call] of server.calls.entries()) {
      expect(call).toMatchObject({ program: 100003, version: 2, procedure: 4 });
      expect(call.args.readFixedOpaque(32)).toEqual(index ? file : root);
      expect(call.args.readString()).toBe(index ? name : "dir");
    }
  });

  it("rejects invalid names, parent traversal and wrong handle lengths locally", async () => {
    const { server, client } = setup(() => {});
    for (const name of ["", "x/y", "a\0b", "é".repeat(128)]) {
      await expect(client.lookup(root, name)).rejects.toThrow(RangeError);
    }
    await expect(client.lookupPath("x/../y")).rejects.toThrow(RangeError);
    for (const length of [31, 33]) {
      await expect(client.getattr(new Uint8Array(length))).rejects.toThrow(RangeError);
    }
    expect(server.calls).toHaveLength(0);
  });

  it("rejects missing mandatory attributes", async () => {
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeFixedOpaque(file);
    });
    await expect(client.lookup(root, "a")).rejects.toThrow(RangeError);
  });

  it("throws typed errors before reading success fields", async () => {
    const { client } = setup((_, results) => results.writeEnum(70));
    const result = client.getattr(root);
    await expect(result).rejects.toBeInstanceOf(Nfs2Error);
    await expect(result).rejects.toMatchObject({ status: Nfs2Status.Stale });
  });

  it("reports unknown statuses numerically", async () => {
    const { client } = setup((_, results) => results.writeEnum(555));
    await expect(client.readdir(root)).rejects.toThrow("NFS failed: 555");
  });
});

function reads(size: number, ...chunks: number[][]) {
  return setup((_, results) => {
    results.writeEnum(0);
    writeFattr2(results, size);
    results.writeOpaque(Uint8Array.from(chunks.shift() ?? []));
  });
}

describe("NFSv2 READ", () => {
  it("encodes the maximum offset, count and totalcount", async () => {
    const { server, client } = reads(0xffffffff);
    const result = await client.read(file, 0xffffffffn, 8192);
    expect(result).toMatchObject({ eof: true, attributes: { size: 0xffffffffn } });
    const call = server.calls[0]!;
    expect(call).toMatchObject({ program: 100003, version: 2, procedure: 6 });
    expect(call.args.readFixedOpaque(32)).toEqual(file);
    expect(call.args.readFixedArray(3, () => call.args.readUint32())).toEqual([0xffffffff, 8192, 8192]);
  });

  it("validates counts and ranges before sending", async () => {
    const { server, client } = reads(0);
    for (const offset of [-1n, 0x100000000n]) {
      await expect(client.read(file, offset, 1)).rejects.toThrow(RangeError);
      expect(() => client.readStream(file, { start: offset })).toThrow(RangeError);
      expect(() => client.readStream(file, { end: offset })).toThrow(RangeError);
    }
    for (const count of [-1, 1.5, 8193, NaN]) {
      await expect(client.read(file, 0n, count)).rejects.toThrow(RangeError);
      expect(() => client.readStream(file, { chunkSize: count })).toThrow(RangeError);
    }
    expect(() => client.readStream(file, { chunkSize: 0 })).toThrow(RangeError);
    expect(server.calls).toHaveLength(0);
  });

  it("rejects more data than requested", async () => {
    const { client } = reads(2, [1, 2]);
    await expect(client.read(file, 0n, 1)).rejects.toThrow(RangeError);
  });

  it("rejects an oversized READ length before reading the payload", async () => {
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      writeFattr2(results);
      results.writeUint32(2);
    });
    await expect(client.read(file, 0n, 1)).rejects.toThrow("NFS read returned too much data");
  });

  it("continues after short reads until the reported file size", async () => {
    const { server, client } = reads(3, [1], [2, 3]);
    const stream = client.readStream(file, { autoClose: true });
    expect(await new Response(stream).bytes()).toEqual(Uint8Array.of(1, 2, 3));
    expect(server.closed).toBe(true);
    expect(server.calls.map(({ args }) => {
      args.readFixedOpaque(32);
      return [args.readUint32(), args.readUint32()];
    })).toEqual([[0, 8192], [1, 8192]]);
  });

  it("limits the final chunk to the exclusive end", async () => {
    const { server, client } = reads(100, [1, 2], [3]);
    const stream = client.readStream(file, { start: 9n, end: 12n, chunkSize: 2 });
    expect(await new Response(stream).bytes()).toEqual(Uint8Array.of(1, 2, 3));
    expect(server.calls.map(({ args }) => {
      args.readFixedOpaque(32);
      return [args.readUint32(), args.readUint32()];
    })).toEqual([[9, 2], [11, 1]]);
    expect(server.closed).toBe(false);
  });

  it("handles empty files and cancellation", async () => {
    const { server, client } = reads(0);
    expect(await new Response(client.readStream(file)).text()).toBe("");
    await client.readStream(file, { autoClose: true }).cancel();
    expect(server.closed).toBe(true);
    expect(server.calls).toHaveLength(1);
  });

  it("closes on a stalled stream", async () => {
    const { server, client } = reads(10);
    const reader = client.readStream(file, { autoClose: true }).getReader();
    await expect(reader.read()).rejects.toThrow("NFS read returned no data");
    expect(server.closed).toBe(true);
  });
});

describe("NFSv2 READDIR", () => {
  const PAGE_BYTES = 32;

  it("preserves a leading U+FEFF in a 255-byte name", async () => {
    const name = "\uFEFF" + "é".repeat(126);
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeBool(true);
      results.writeUint32(1);
      results.writeString(name);
      results.writeUint32(1);
      results.writeBool(false);
      results.writeBool(true);
    });
    expect(await client.readdir(root)).toEqual([{ fileid: 1n, name }]);
  });

  it.each(["", "a/b", "a\0b"])("rejects invalid entry %j", async (name) => {
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeBool(true);
      results.writeUint32(1);
      results.writeString(name);
    });
    await expect(client.readdir(root)).rejects.toThrow("NFS name invalid");
  });

  it("returns entries in order and echoes the last opaque cookie without a verifier", async () => {
    const cookie = Uint8Array.of(255, 0, 128, 3);
    let first = true;
    const { server, client } = setup((_, results) => {
      results.writeEnum(0);
      for (const name of first ? [".", ".."] : ["é"]) {
        results.writeBool(true);
        results.writeUint32(0xffffffff);
        results.writeString(name);
        results.writeFixedOpaque(name === "." ? new Uint8Array(4) : cookie);
      }
      results.writeBool(false);
      results.writeBool(!first);
      first = false;
    });

    expect(await client.readdir(root)).toEqual([
      { fileid: 0xffffffffn, name: "." },
      { fileid: 0xffffffffn, name: ".." },
      { fileid: 0xffffffffn, name: "é" },
    ]);
    expect(server.calls).toHaveLength(2);
    for (const [index, call] of server.calls.entries()) {
      expect(call).toMatchObject({ program: 100003, version: 2, procedure: 16 });
      expect(call.args.readFixedOpaque(32)).toEqual(root);
      expect(call.args.readFixedOpaque(4)).toEqual(index ? cookie : new Uint8Array(4));
      expect(call.args.readUint32()).toBe(8192);
      expect(() => call.args.readUint32()).toThrow(RangeError);
    }
  });

  it("rejects a cycle across multiple pages", async () => {
    const cookies = [1, 2, 1];
    const { server, client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeBool(true);
      results.writeUint32(1);
      results.writeString("a");
      results.writeUint32(cookies.shift()!);
      results.writeBool(false);
      results.writeBool(false);
    });
    await expect(client.readdir(root)).rejects.toThrow("NFS readdir made no progress");
    expect(server.calls).toHaveLength(3);
  });

  it("rejects empty non-final pages", async () => {
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeBool(false);
      results.writeBool(false);
    });
    await expect(client.readdir(root)).rejects.toThrow("NFS readdir made no progress");
  });

  it("rejects oversized names in replies", async () => {
    const { client } = setup((_, results) => {
      results.writeEnum(0);
      results.writeBool(true);
      results.writeUint32(1);
      results.writeUint32(256);
    });
    await expect(client.readdir(root)).rejects.toThrow("NFS name too long");
  });

  /** Serves `last` one-entry pages of PAGE_BYTES each, with unique cookies. */
  function pagedDirectory(last = Infinity) {
    let page = 0;
    return setup((_, results) => {
      page += 1;
      results.writeEnum(0);
      results.writeBool(true);
      results.writeUint32(page);
      results.writeString("a");
      results.writeUint32(page);
      results.writeBool(false);
      results.writeBool(page === last);
    });
  }

  it("stops a listing with endless unique cookies", async () => {
    const { server, client } = pagedDirectory();
    await expect(client.readdir(root, { maxBytes: PAGE_BYTES * 10 })).rejects.toThrow("NFS readdir too large");
    expect(server.calls).toHaveLength(11);
  });

  it("limits listings by default", async () => {
    let cookie = 0;
    const { server, client } = setup((_, results) => {
      results.writeEnum(0);
      for (let index = 0; index < 1000; index += 1) {
        cookie += 1;
        results.writeBool(true);
        results.writeUint32(cookie);
        results.writeString("a".repeat(255));
        results.writeUint32(cookie);
      }
      results.writeBool(false);
      results.writeBool(false);
    });
    await expect(client.readdir(root)).rejects.toThrow("NFS readdir too large");
    // Each page is 272,012 bytes, so the 16th crosses 4 MiB.
    expect(server.calls).toHaveLength(16);
  });

  it("accepts a listing of exactly maxBytes", async () => {
    const { client } = pagedDirectory(3);
    expect(await client.readdir(root, { maxBytes: PAGE_BYTES * 3 })).toHaveLength(3);
  });

  it("rejects a final page that exceeds maxBytes and stays usable", async () => {
    const { server, client } = pagedDirectory(3);
    await expect(client.readdir(root, { maxBytes: PAGE_BYTES * 3 - 1 })).rejects.toThrow(RangeError);
    expect(server.calls).toHaveLength(3);
    await expect(client.rpc.call(100003, 2, 0)).resolves.toBeDefined();
  });

  it.each([0, -1, 1.5, NaN, Infinity])("rejects maxBytes %d before sending", async (maxBytes) => {
    const { server, client } = pagedDirectory(1);
    await expect(client.readdir(root, { maxBytes })).rejects.toThrow("NFS readdir limit invalid");
    expect(server.calls).toHaveLength(0);
  });
});
