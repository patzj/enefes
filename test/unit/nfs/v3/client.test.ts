import { describe, expect, it, vi } from "vitest";
import { Nfs3Client } from "../../../../src/nfs/v3/client.js";
import { FileType, Nfs3Procedure, Nfs3Status, NfsError, readHandle } from "../../../../src/nfs/v3/types.js";
import { authSys } from "../../../../src/rpc/auth.js";
import { RpcClient } from "../../../../src/rpc/client.js";
import type { XdrWriter } from "../../../../src/xdr/writer.js";
import { fattr, writeFattr3, writePostOpAttr } from "../../helpers/nfs.js";
import { type FakeHandler, fakeServer, signal } from "../../helpers/server.js";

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

function setup(handler: FakeHandler) {
  const server = fakeServer(handler);
  return { server, nfs: new Nfs3Client(new RpcClient(server), Uint8Array.of(0)) };
}

/**
 * Serves the tree above. Handles are single bytes. READ returns at most
 * maxRead bytes, and READDIR returns one entry per call to exercise paging.
 */
function setupTree(maxRead = Infinity) {
  return setup((call, results) => {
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

async function collect(stream: ReadableStream<Uint8Array>): Promise<number[]> {
  const bytes: number[] = [];
  for await (const chunk of stream) {
    bytes.push(...chunk);
  }
  return bytes;
}

describe("Nfs3Client", () => {
  it("gets attributes", async () => {
    const { server, nfs } = setupTree();

    expect(await nfs.getattr(Uint8Array.of(2))).toEqual(attributes[2]);
    expect(server.calls[0]).toMatchObject({ program: 100003, version: 3, procedure: 1 });
  });

  it("looks up a name in a directory", async () => {
    const { nfs } = setupTree();

    expect(await nfs.lookup(Uint8Array.of(1), "a.mp4")).toEqual({
      handle: Uint8Array.of(2),
      attributes: attributes[2],
    });
  });

  it("throws NfsError for a missing name", async () => {
    const { nfs } = setupTree();

    const error = await nfs.lookup(Uint8Array.of(0), "nope").catch((error: unknown) => error);

    expect(error).toBeInstanceOf(NfsError);
    expect(error).toHaveProperty("status", Nfs3Status.NoEnt);
    expect(await nfs.getattr(nfs.root)).toEqual(attributes[0]);
  });

  it("consumes parent attributes without returning them as object attributes", async () => {
    const handle = new Uint8Array(64);
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      results.writeOpaque(handle);
      writePostOpAttr(results);
      writePostOpAttr(results, attributes[0]);
    });
    expect(await nfs.lookup(nfs.root, "movies")).toEqual({ handle, attributes: undefined });
  });

  it.each(["object flag", "parent flag", "parent attributes"])("rejects LOOKUP missing %s", async (missing) => {
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      results.writeOpaque(Uint8Array.of(1));
      if (missing !== "object flag") {
        writePostOpAttr(results);
      }
      if (missing === "parent attributes") {
        results.writeBool(true);
        results.writeUint32(1);
      }
    });
    await expect(nfs.lookup(nfs.root, "movies")).rejects.toThrow("XDR data not readable");
  });

  it("rejects oversized LOOKUP handles before reading their bytes", async () => {
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      results.writeUint32(65);
    });
    await expect(nfs.lookup(nfs.root, "movies")).rejects.toThrow("NFS file handle too long");
  });

  it("resolves a path from the root, ignoring empty and dot components", async () => {
    const { nfs } = setupTree();

    expect(await nfs.lookupPath("/movies/./a.mp4")).toEqual({
      handle: Uint8Array.of(2),
      attributes: attributes[2],
    });
  });

  it("fetches attributes when the last lookup omits them", async () => {
    const { server, nfs } = setupTree();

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
    const { server, nfs } = setupTree();

    await expect(nfs.lookup(Uint8Array.of(0), name)).rejects.toThrow("NFS name invalid");
    expect(server.calls).toHaveLength(0);
  });

  it("rejects a path that escapes the starting directory", async () => {
    const { server, nfs } = setupTree();

    await expect(nfs.lookupPath("movies/../../etc", Uint8Array.of(1))).rejects.toThrow("NFS path escapes directory");
    expect(server.calls).toHaveLength(0);
  });

  it("resolves an empty path to the root", async () => {
    const { nfs } = setupTree();

    expect(await nfs.lookupPath("/")).toEqual({ handle: Uint8Array.of(0), attributes: attributes[0] });
  });

  it("reads bytes at an offset", async () => {
    const { nfs } = setupTree();

    const result = await nfs.read(Uint8Array.of(2), 10n, 4);

    expect(result).toEqual({ data: Uint8Array.of(10, 11, 12, 13), eof: false, attributes: attributes[2] });
  });

  it("reports end of file", async () => {
    const { nfs } = setupTree();

    const result = await nfs.read(Uint8Array.of(2), 998n, 100);

    expect(Array.from(result.data)).toEqual([998 & 0xff, 999 & 0xff]);
    expect(result.eof).toBe(true);
  });

  it("decodes a literal READ reply and drops its padding", async () => {
    // Hand-encoded from RFC 5531 and RFC 1813 so the library's encoder is not involved.
    const reply = Uint8Array.of(
      0x80, 0x00, 0x00, 0x30, // Last fragment, 48 bytes
      0x00, 0x00, 0x00, 0x00, // XID, copied from the request
      0x00, 0x00, 0x00, 0x01, // REPLY
      0x00, 0x00, 0x00, 0x00, // MSG_ACCEPTED
      0x00, 0x00, 0x00, 0x00, // Verifier flavor AUTH_NONE
      0x00, 0x00, 0x00, 0x00, // Verifier length
      0x00, 0x00, 0x00, 0x00, // SUCCESS
      0x00, 0x00, 0x00, 0x00, // NFS3_OK
      0x00, 0x00, 0x00, 0x00, // No attributes
      0x00, 0x00, 0x00, 0x03, // Count
      0x00, 0x00, 0x00, 0x01, // EOF
      0x00, 0x00, 0x00, 0x03, // Data length
      0xa1, 0xb2, 0xc3, 0x00, // Data, then one padding byte
    );
    let output!: ReadableStreamDefaultController<Uint8Array>;
    const socket = {
      readable: new ReadableStream<Uint8Array>({
        start(controller) {
          output = controller;
        },
      }),
      writable: new WritableStream<Uint8Array>({
        write(request) {
          // The XID follows the 4-byte record marker in both directions.
          reply.set(request.subarray(4, 8), 4);
          output.enqueue(reply);
          output.close();
        },
      }),
    };
    const rpc = new RpcClient(socket, { credential: authSys({ uid: 1000, gid: 1000 }) });
    const nfs = new Nfs3Client(rpc, Uint8Array.of(0));
    const file = Uint8Array.of(2);

    try {
      const result = await nfs.read(file, 0n, 4);

      expect(Array.from(result.data)).toEqual([0xa1, 0xb2, 0xc3]);
      expect(result.eof).toBe(true);
      expect(result.attributes).toBeUndefined();
    } finally {
      await nfs.close();
    }
  });

  it("allows direct zero-count READ", async () => {
    const { nfs, server } = setupTree();
    expect(await nfs.read(Uint8Array.of(2), 0n, 0)).toMatchObject({ data: new Uint8Array(), eof: false });
    expect(server.calls).toHaveLength(1);
  });

  it.each([
    [1, 2, "NFS read count mismatch"],
    [2, 1, "NFS read count mismatch"],
    [5, 5, "NFS read returned too much data"],
  ])("rejects READ count %i with %i bytes", async (count, length, message) => {
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeUint32(count);
      results.writeBool(false);
      results.writeOpaque(new Uint8Array(length));
    });
    await expect(nfs.read(nfs.root, 0n, 4)).rejects.toThrow(message);
  });

  it("rejects an oversized READ length before reading the payload", async () => {
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeUint32(5);
      results.writeBool(false);
      results.writeUint32(5);
    });
    await expect(nfs.read(nfs.root, 0n, 4)).rejects.toThrow("NFS read returned too much data");
  });

  it("errors when a directory listing makes no progress", async () => {
    const { server, nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeFixedOpaque(verifier);
      results.writeBool(false);
      results.writeBool(false);
    });

    await expect(nfs.readdir(Uint8Array.of(0))).rejects.toThrow("NFS readdir made no progress");
    expect(server.calls).toHaveLength(1);
  });

  it("errors when a directory listing returns to an earlier cookie", async () => {
    // Cookies cycle 1, 2, 1, 2, ..., which would loop forever.
    const { server, nfs } = setup((call, results) => {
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

    await expect(nfs.readdir(Uint8Array.of(0))).rejects.toThrow("NFS readdir made no progress");
    expect(server.calls).toHaveLength(3);
  });

  it("lists a directory across multiple calls, resending the cookie verifier", async () => {
    const { server, nfs } = setupTree();

    expect(await nfs.readdir(Uint8Array.of(0))).toEqual([
      { fileid: 100n, name: "." },
      { fileid: 101n, name: ".." },
      { fileid: 102n, name: "movies" },
    ]);
    expect(server.calls).toHaveLength(3);
  });

  function directoryWithName(bytes: Uint8Array) {
    const { nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeFixedOpaque(verifier);
      results.writeBool(true);
      results.writeUint64(1n);
      results.writeOpaque(bytes);
      results.writeUint64(1n);
      results.writeBool(false);
      results.writeBool(true);
    });
    return nfs;
  }

  it.each(["", "a/b", "a\0b"])("rejects invalid entry %j", async (name) => {
    const nfs = directoryWithName(new TextEncoder().encode(name));
    await expect(nfs.readdir(nfs.root)).rejects.toThrow("NFS name invalid");
  });

  it("rejects malformed UTF-8 in directory names", async () => {
    const nfs = directoryWithName(Uint8Array.of(0xff));
    await expect(nfs.readdir(nfs.root)).rejects.toThrow(TypeError);
  });

  it("preserves a leading U+FEFF in a directory name", async () => {
    const name = "\uFEFFmovies";
    const nfs = directoryWithName(new TextEncoder().encode(name));
    expect(await nfs.readdir(nfs.root)).toEqual([{ fileid: 1n, name }]);
  });

  it("closes the connection", async () => {
    const { server, nfs } = setupTree();

    await nfs.close();

    expect(server.closed).toBe(true);
  });
});

describe("Nfs3Client.readStream", () => {
  it("rejects invalid options synchronously, even for empty ranges", () => {
    const { nfs, server } = setupTree();
    for (const offset of [-1n, 0x10000000000000000n, 0 as unknown as bigint]) {
      expect(() => nfs.readStream(nfs.root, { start: offset })).toThrow(RangeError);
      expect(() => nfs.readStream(nfs.root, { end: offset })).toThrow(RangeError);
    }
    for (const chunkSize of [-1, 0, 1.5, 0x100000000, NaN, Infinity]) {
      expect(() => nfs.readStream(nfs.root, { end: 0n, chunkSize })).toThrow(RangeError);
    }
    expect(server.calls).toHaveLength(0);
  });

  it("accepts maximum offsets, reversed ranges, and the default and boundary chunk sizes", async () => {
    const { server, nfs } = setup((_, results) => {
      results.writeEnum(Nfs3Status.Ok);
      writePostOpAttr(results);
      results.writeUint32(0);
      results.writeBool(true);
      results.writeOpaque(new Uint8Array());
    });
    const max = 0xffffffffffffffffn;
    expect(await collect(nfs.readStream(nfs.root, { start: max, end: max - 1n }))).toEqual([]);
    expect(server.calls).toHaveLength(0);
    for (const options of [{}, { chunkSize: 1 }, { chunkSize: 0xffffffff }]) {
      await collect(nfs.readStream(Uint8Array.of(2), { start: max, ...options }));
    }
    expect(server.calls.map(({ args }) => {
      readHandle(args);
      expect(args.readUint64()).toBe(max);
      return args.readUint32();
    })).toEqual([256 * 1024, 1, 0xffffffff]);
  });

  it("streams a whole file in chunks", async () => {
    const { server, nfs } = setupTree();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { chunkSize: 300 }))).toEqual(Array.from(content));
    expect(server.calls).toHaveLength(4);
  });

  it("streams a byte range with an exclusive end", async () => {
    const { nfs } = setupTree();

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 100n, end: 350n, chunkSize: 100 }));

    expect(bytes).toEqual(Array.from(content.subarray(100, 350)));
  });

  it("continues after short reads", async () => {
    const { nfs } = setupTree(64);

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 900n }));

    expect(bytes).toEqual(Array.from(content.subarray(900)));
  });

  it("stops at end of file when the range extends past it", async () => {
    const { nfs } = setupTree();

    const bytes = await collect(nfs.readStream(Uint8Array.of(2), { start: 990n, end: 2000n }));

    expect(bytes).toEqual(Array.from(content.subarray(990)));
  });

  it("is empty for an empty range without calling the server", async () => {
    const { server, nfs } = setupTree();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { start: 5n, end: 5n }))).toEqual([]);
    expect(server.calls).toHaveLength(0);
  });

  it("errors when the server makes no progress", async () => {
    const { nfs } = setupTree(0);

    await expect(collect(nfs.readStream(Uint8Array.of(2)))).rejects.toThrow("NFS read returned no data");
  });

  it("leaves the client open by default", async () => {
    const { server, nfs } = setupTree();

    await collect(nfs.readStream(Uint8Array.of(2)));

    expect(server.closed).toBe(false);
  });

  it("closes the client at end of file with autoClose", async () => {
    const { server, nfs } = setupTree();

    expect(await collect(nfs.readStream(Uint8Array.of(2), { autoClose: true }))).toEqual(Array.from(content));
    expect(server.closed).toBe(true);
  });

  it("closes the client when a read fails with autoClose", async () => {
    const { server, nfs } = setupTree(0);

    await expect(collect(nfs.readStream(Uint8Array.of(2), { autoClose: true })))
      .rejects.toThrow("NFS read returned no data");
    expect(server.closed).toBe(true);
  });

  it("closes the client when cancelled with autoClose", async () => {
    const { server, nfs } = setupTree();
    const reader = nfs.readStream(Uint8Array.of(2), { autoClose: true, chunkSize: 100 }).getReader();

    await reader.read();
    await reader.cancel();

    expect(server.closed).toBe(true);
  });

  it.each([Nfs3Status.Ok, Nfs3Status.Access])("ignores late READ status %i and allows reuse", async (status) => {
    const pending = signal();
    const release = signal();
    const server = fakeServer(({ procedure }, results) => {
      if (procedure === Nfs3Procedure.GetAttr) {
        results.writeEnum(Nfs3Status.Ok);
        writeFattr3(results, attributes[0]!);
        return;
      }
      results.writeEnum(status);
      writePostOpAttr(results);
      if (status === Nfs3Status.Ok) {
        results.writeUint32(1);
        results.writeBool(false);
        results.writeOpaque(Uint8Array.of(42));
      }
    });
    server.readable = server.readable.pipeThrough(new TransformStream({
      async transform(chunk, controller) {
        pending.resolve();
        await release.promise;
        controller.enqueue(chunk);
      },
    }));
    const nfs = new Nfs3Client(new RpcClient(server), Uint8Array.of(0));
    const reader = nfs.readStream(nfs.root).getReader();
    const read = reader.read();
    await pending.promise;
    await reader.cancel();
    expect(await read).toEqual({ done: true, value: undefined });
    const next = nfs.getattr(nfs.root);
    release.resolve();
    expect(await next).toEqual(attributes[0]);
    expect(server.calls.map(({ procedure }) => procedure)).toEqual([Nfs3Procedure.Read, Nfs3Procedure.GetAttr]);
    expect(server.closed).toBe(false);
  });

  it("closes once when cancellation interrupts an outstanding READ", async () => {
    const pending = signal();
    const close = vi.fn();
    const rpc = new RpcClient({
      readable: new ReadableStream<Uint8Array>(),
      writable: new WritableStream<Uint8Array>({ write: pending.resolve }),
      close,
    });
    const nfs = new Nfs3Client(rpc, Uint8Array.of(0));
    const reader = nfs.readStream(nfs.root, { autoClose: true }).getReader();
    const read = reader.read();
    await pending.promise;
    await reader.cancel();
    expect(await read).toEqual({ done: true, value: undefined });
    expect(close).toHaveBeenCalledOnce();
  });

  it("preserves READ errors when autoClose fails", async () => {
    const server = fakeServer((_, results) => results.writeEnum(Nfs3Status.Access));
    const close = vi.fn(async () => { throw new Error("Close failed"); });
    const nfs = new Nfs3Client(new RpcClient({ ...server, close }), Uint8Array.of(0));
    const stream = nfs.readStream(nfs.root, { autoClose: true });
    await expect(collect(stream)).rejects.toMatchObject({ name: "NfsError", status: Nfs3Status.Access });
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps EOF successful and exposes the cleanup error through explicit close", async () => {
    const { server, nfs } = setupTree();
    const failure = new Error("Close failed");
    const close = vi.spyOn(server, "close").mockImplementation(() => { throw failure; });
    expect(await collect(nfs.readStream(Uint8Array.of(2), { autoClose: true }))).toEqual(Array.from(content));
    await expect(nfs.close()).rejects.toBe(failure);
    expect(close).toHaveBeenCalledOnce();
  });

  it("reports cleanup failure on explicit cancellation", async () => {
    const { server, nfs } = setupTree();
    const close = vi.spyOn(server, "close").mockImplementation(() => { throw new Error("Close failed"); });
    await expect(nfs.readStream(nfs.root, { autoClose: true }).cancel()).rejects.toThrow("Close failed");
    expect(close).toHaveBeenCalledOnce();
  });
});

describe("NFSv3 READDIR limits", () => {
  const PAGE_BYTES = 52;
  const root = Uint8Array.of(0);

  function writeEntry(results: XdrWriter, cookie: number, name: string) {
    results.writeEnum(Nfs3Status.Ok);
    writePostOpAttr(results);
    results.writeFixedOpaque(verifier);
    results.writeBool(true);
    results.writeUint64(BigInt(cookie));
    results.writeString(name);
    results.writeUint64(BigInt(cookie));
  }

  /** Serves `last` one-entry pages of PAGE_BYTES each, with unique cookies. */
  function pagedDirectory(last = Infinity) {
    let page = 0;
    return setup((_, results) => {
      page += 1;
      writeEntry(results, page, "a");
      results.writeBool(false);
      results.writeBool(page === last);
    });
  }

  it("stops a listing with endless unique cookies", async () => {
    const { server, nfs } = pagedDirectory();
    await expect(nfs.readdir(root, { maxBytes: PAGE_BYTES * 10 })).rejects.toThrow("NFS readdir too large");
    expect(server.calls).toHaveLength(11);
  });

  it("limits listings by default", async () => {
    let cookie = 0;
    const { server, nfs } = setup((_, results) => {
      cookie += 1;
      writeEntry(results, cookie, "a".repeat(512 * 1024));
      results.writeBool(false);
      results.writeBool(false);
    });
    await expect(nfs.readdir(root)).rejects.toThrow("NFS readdir too large");
    // Names fill 4 MiB in 8 pages, so their overhead crosses the limit.
    expect(server.calls).toHaveLength(8);
  });

  it("accepts a listing of exactly maxBytes", async () => {
    const { nfs } = pagedDirectory(3);
    expect(await nfs.readdir(root, { maxBytes: PAGE_BYTES * 3 })).toHaveLength(3);
  });

  it("rejects a final page that exceeds maxBytes and stays usable", async () => {
    const { server, nfs } = pagedDirectory(3);
    await expect(nfs.readdir(root, { maxBytes: PAGE_BYTES * 3 - 1 })).rejects.toThrow(RangeError);
    expect(server.calls).toHaveLength(3);
    await expect(nfs.rpc.call(100003, 3, 0)).resolves.toBeDefined();
  });

  it.each([0, -1, 1.5, NaN, Infinity])("rejects maxBytes %d before sending", async (maxBytes) => {
    const { server, nfs } = pagedDirectory(1);
    await expect(nfs.readdir(root, { maxBytes })).rejects.toThrow("NFS readdir limit invalid");
    expect(server.calls).toHaveLength(0);
  });
});
