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
  type Fattr2,
  NFS_V2,
  NFS2_MAXDATA,
  NFS2_MAXNAMLEN,
  Nfs2Procedure,
  readFattr2,
  readHandle,
  readStatus,
  writeHandle,
} from "./types.js";

/** @experimental */
export type Nfs2LookupResult = {
  handle: Uint8Array;
  attributes: Fattr2;
};

/** @experimental */
export type Nfs2ReadResult = {
  data: Uint8Array;
  eof: boolean;
  attributes: Fattr2;
};

function checkOffset(offset: bigint): void {
  if (typeof offset !== "bigint" || offset < 0n || offset > 0xffffffffn) {
    throw new RangeError("NFS offset out of range");
  }
}

/** @experimental */
export class Nfs2Client {
  constructor(
    readonly rpc: RpcClient,
    readonly root: Uint8Array,
  ) {}

  /** Gets the attributes of a file or directory. */
  async getattr(handle: Uint8Array): Promise<Fattr2> {
    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V2, Nfs2Procedure.GetAttr, (writer) =>
      writeHandle(writer, handle),
    );
    readStatus(reader);
    return readFattr2(reader);
  }

  /** Looks up a single name of up to 255 UTF-8 bytes. */
  async lookup(directory: Uint8Array, name: string): Promise<Nfs2LookupResult> {
    checkName(name);

    const bytes = new TextEncoder().encode(name);
    if (bytes.length > NFS2_MAXNAMLEN) {
      throw new RangeError("NFS name too long");
    }

    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V2, Nfs2Procedure.Lookup, (writer) => {
      writeHandle(writer, directory);
      writer.writeOpaque(bytes);
    });
    readStatus(reader);
    return { handle: readHandle(reader), attributes: readFattr2(reader) };
  }

  /** Resolves a path relative to the supplied directory or mount root. */
  async lookupPath(path: string, from = this.root): Promise<Nfs2LookupResult> {
    const names = pathComponents(path);
    let handle = from;
    let attributes: Fattr2 | undefined;

    for (const name of names) {
      const result = await this.lookup(handle, name);
      handle = result.handle;
      attributes = result.attributes;
    }

    return { handle, attributes: attributes ?? (await this.getattr(handle)) };
  }

  /** Reads up to 8192 bytes at an unsigned 32-bit byte offset. */
  async read(handle: Uint8Array, offset: bigint, count: number): Promise<Nfs2ReadResult> {
    checkOffset(offset);
    if (!Number.isInteger(count) || count < 0 || count > NFS2_MAXDATA) {
      throw new RangeError("NFS read count out of range");
    }

    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V2, Nfs2Procedure.Read, (writer) => {
      writeHandle(writer, handle);
      writer.writeUint32(Number(offset));
      writer.writeUint32(count);
      writer.writeUint32(count); // totalcount for this standalone read
    });
    readStatus(reader);
    const attributes = readFattr2(reader);
    const data = readData(reader, count);

    // NFSv2 has no EOF flag. A short read alone need not end the stream.
    const eof = offset + BigInt(data.length) >= attributes.size;
    return { data, eof, attributes };
  }

  /**
   * Lists all entries in server order, including "." and "..".
   * Throws a RangeError if the listing exceeds `maxBytes`.
   */
  async readdir(directory: Uint8Array, options: ReaddirOptions = {}): Promise<DirEntry[]> {
    const maxBytes = readdirLimit(options);
    const entries: DirEntry[] = [];
    // A uint32 round-trips the four opaque cookie bytes and compares by value.
    const requested = new Set<number>();
    let cookie = 0;
    let received = 0;

    while (!requested.has(cookie)) {
      requested.add(cookie);
      const reader = await this.rpc.call(NFS_PROGRAM, NFS_V2, Nfs2Procedure.ReadDir, (writer) => {
        writeHandle(writer, directory);
        writer.writeUint32(cookie);
        writer.writeUint32(NFS2_MAXDATA);
      });

      // Unique cookies alone would let a server grow the listing forever.
      received += reader.remaining;
      if (received > maxBytes) {
        throw new RangeError("NFS readdir too large");
      }

      readStatus(reader);

      while (reader.readBool()) {
        const fileid = BigInt(reader.readUint32());
        const name = readName(reader, NFS2_MAXNAMLEN);
        cookie = reader.readUint32();
        entries.push({ fileid, name });
      }

      if (reader.readBool()) {
        return entries;
      }
    }

    throw new Error("NFS readdir made no progress");
  }

  /** Streams a byte range with an exclusive end and chunks of up to 8192 bytes. */
  readStream(handle: Uint8Array, options: ReadStreamOptions = {}): ReadableStream<Uint8Array> {
    const { start, end, chunkSize = NFS2_MAXDATA } = options;
    if (start !== undefined) {
      checkOffset(start);
    }
    if (end !== undefined) {
      checkOffset(end);
    }
    if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > NFS2_MAXDATA) {
      throw new RangeError("NFS chunk size out of range");
    }

    return streamFile(this, handle, chunkSize, options);
  }

  /** Closes the connection to the NFS server. */
  async close(): Promise<void> {
    await this.rpc.close();
  }
}
