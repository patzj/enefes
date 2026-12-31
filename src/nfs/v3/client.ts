import type { RpcClient } from "../../rpc/client.js";
import {
  checkName,
  type DirEntry,
  NFS_PROGRAM,
  pathComponents,
  readData,
  readdirLimit,
  type ReaddirOptions,
  readName,
  type ReadStreamOptions,
  streamFile,
} from "../common.js";
import {
  type Fattr3,
  NFS3_COOKIEVERFSIZE,
  NFS_V3,
  Nfs3Procedure,
  readFattr3,
  readHandle,
  readPostOpAttr,
  readStatus,
  writeHandle,
} from "./types.js";

// Fewer round trips than small reads while staying well under the default
// maximum record size. Servers may still return less than requested.
const DEFAULT_CHUNK_SIZE = 256 * 1024;
const READDIR_COUNT = 32 * 1024;

export type LookupResult = {
  handle: Uint8Array;
  attributes: Fattr3 | undefined;
};

export type PathResult = {
  handle: Uint8Array;
  attributes: Fattr3;
};

export type ReadResult = {
  data: Uint8Array;
  eof: boolean;
  attributes: Fattr3 | undefined;
};

function checkOffset(offset: bigint): void {
  if (typeof offset !== "bigint" || offset < 0n || offset > 0xffffffffffffffffn) {
    throw new RangeError("NFS offset out of range");
  }
}

export class Nfs3Client {
  /**
   * Creates a client for an NFSv3 server.
   *
   * @param rpc - Client connected to the NFS server.
   * @param root - Root file handle from the mount protocol.
   */
  constructor(
    readonly rpc: RpcClient,
    readonly root: Uint8Array,
  ) {}

  /**
   * Gets the attributes of a file or directory.
   *
   * @param handle - File handle.
   * @returns The attributes.
   * @throws NfsError if the server reports a failure.
   */
  async getattr(handle: Uint8Array): Promise<Fattr3> {
    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.GetAttr, (writer) =>
      writeHandle(writer, handle),
    );
    readStatus(reader);
    return readFattr3(reader);
  }

  /**
   * Looks up a single name within a directory.
   *
   * @param directory - Directory file handle.
   * @param name - Entry name, without slashes.
   * @returns The entry's handle and attributes when the server provides them.
   * @throws NfsError if the server reports a failure.
   * @throws RangeError if the name is empty or contains a slash or NUL.
   */
  async lookup(directory: Uint8Array, name: string): Promise<LookupResult> {
    checkName(name);

    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.Lookup, (writer) => {
      writeHandle(writer, directory);
      writer.writeString(name);
    });
    readStatus(reader);
    const handle = readHandle(reader);
    const attributes = readPostOpAttr(reader);
    readPostOpAttr(reader); // Parent directory attributes.
    return { handle, attributes };
  }

  /**
   * Resolves a slash-separated path one component at a time. Paths often come
   * from untrusted input, so `..` is rejected to keep lookups within `from`.
   *
   * @param path - Path relative to the starting directory, e.g. `movies/a.mp4`.
   * @param from - Starting directory handle. Defaults to the mount root.
   * @returns The final handle and its attributes.
   * @throws NfsError if a component cannot be found.
   * @throws RangeError if a component is `..` or contains NUL.
   */
  async lookupPath(path: string, from = this.root): Promise<PathResult> {
    const names = pathComponents(path);
    let handle = from;
    let attributes: Fattr3 | undefined;

    for (const name of names) {
      const result = await this.lookup(handle, name);
      handle = result.handle;
      attributes = result.attributes;
    }

    return { handle, attributes: attributes ?? (await this.getattr(handle)) };
  }

  /**
   * Reads bytes from a file.
   *
   * @param handle - File handle.
   * @param offset - Byte offset to start reading at.
   * @param count - Maximum bytes to read; servers may return fewer.
   * @returns The bytes read and whether the end of file was reached.
   * @throws NfsError if the server reports a failure.
   * @throws RangeError if the server returns more than requested or a mismatched count.
   */
  async read(handle: Uint8Array, offset: bigint, count: number): Promise<ReadResult> {
    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.Read, (writer) => {
      writeHandle(writer, handle);
      writer.writeUint64(offset);
      writer.writeUint32(count);
    });
    readStatus(reader);
    const attributes = readPostOpAttr(reader);
    const returned = reader.readUint32();
    const eof = reader.readBool();
    const data = readData(reader, count);

    if (data.length !== returned) {
      throw new RangeError("NFS read count mismatch");
    }

    return { data, eof, attributes };
  }

  /**
   * Lists every entry in a directory, including `.` and `..`.
   * The whole listing is held in memory.
   *
   * @param directory - Directory file handle.
   * @param options - Limit on the size of the listing.
   * @returns The entries in server order.
   * @throws NfsError if the server reports a failure.
   * @throws RangeError if the listing exceeds `maxBytes`, or an entry name is
   * empty or contains a slash or NUL.
   * @throws Error if a page repeats an earlier cookie without reaching the end.
   */
  async readdir(directory: Uint8Array, options: ReaddirOptions = {}): Promise<DirEntry[]> {
    const maxBytes = readdirLimit(options);
    const entries: DirEntry[] = [];
    const requested = new Set<bigint>();
    let cookie = 0n;
    let received = 0;
    let verifier: Uint8Array = new Uint8Array(NFS3_COOKIEVERFSIZE);

    // Any repeated cookie, not just the last, would loop forever.
    while (!requested.has(cookie)) {
      requested.add(cookie);
      const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.ReadDir, (writer) => {
        writeHandle(writer, directory);
        writer.writeUint64(cookie);
        writer.writeFixedOpaque(verifier);
        writer.writeUint32(READDIR_COUNT);
      });

      // Unique cookies alone would let a server grow the listing forever.
      received += reader.remaining;
      if (received > maxBytes) {
        throw new RangeError("NFS readdir too large");
      }

      readStatus(reader);
      readPostOpAttr(reader);
      verifier = reader.readFixedOpaque(NFS3_COOKIEVERFSIZE);

      // entry3 is a linked list encoded as a sequence of optional values.
      while (reader.readBool()) {
        const fileid = reader.readUint64();
        const name = readName(reader);
        cookie = reader.readUint64();
        entries.push({ fileid, name });
      }

      if (reader.readBool()) {
        return entries;
      }
    }

    throw new Error("NFS readdir made no progress");
  }

  /**
   * Streams a file or byte range, e.g. as a `Response` body for media.
   * Each pull issues one READ call, so only one chunk is buffered at a time.
   *
   * @param handle - File handle.
   * @param options - Byte range, chunk size, and whether to close the client.
   * @returns A stream of the file's bytes.
   * @throws RangeError if an offset or the chunk size is out of range.
   */
  readStream(handle: Uint8Array, options: ReadStreamOptions = {}): ReadableStream<Uint8Array> {
    const { start, end, chunkSize = DEFAULT_CHUNK_SIZE } = options;
    if (start !== undefined) {
      checkOffset(start);
    }
    if (end !== undefined) {
      checkOffset(end);
    }
    if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > 0xffffffff) {
      throw new RangeError("NFS chunk size out of range");
    }

    return streamFile(this, handle, chunkSize, options);
  }

  /** Closes the connection to the NFS server. */
  async close(): Promise<void> {
    await this.rpc.close();
  }
}
