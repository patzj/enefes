import type { RpcClient } from "../../rpc/client.js";
import {
  type Fattr3,
  NFS3_COOKIEVERFSIZE,
  NFS_PROGRAM,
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

export type DirEntry = {
  fileid: bigint;
  name: string;
};

export type ReadStreamOptions = {
  /** First byte to read. Defaults to zero. */
  start?: bigint;
  /** Byte offset to stop before, like `Blob.slice`. Defaults to end of file. */
  end?: bigint;
  /** Bytes requested per READ call. */
  chunkSize?: number;
  /** Closes the client when the stream ends, fails, or is cancelled. */
  autoClose?: boolean;
};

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
    if (name === "" || name.includes("/") || name.includes("\0")) {
      throw new RangeError("NFS name invalid");
    }

    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.Lookup, (writer) => {
      writeHandle(writer, directory);
      writer.writeString(name);
    });
    readStatus(reader);
    const handle = readHandle(reader);
    return { handle, attributes: readPostOpAttr(reader) };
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
    const names = path.split("/").filter((name) => name !== "" && name !== ".");

    if (names.includes("..")) {
      throw new RangeError("NFS path escapes directory");
    }
    let result: LookupResult = { handle: from, attributes: undefined };

    for (const name of names) {
      result = await this.lookup(result.handle, name);
    }

    return {
      handle: result.handle,
      attributes: result.attributes ?? (await this.getattr(result.handle)),
    };
  }

  /**
   * Reads bytes from a file.
   *
   * @param handle - File handle.
   * @param offset - Byte offset to start reading at.
   * @param count - Maximum bytes to read; servers may return fewer.
   * @returns The bytes read and whether the end of file was reached.
   * @throws NfsError if the server reports a failure.
   * @throws RangeError if the server returns more bytes than requested.
   */
  async read(handle: Uint8Array, offset: bigint, count: number): Promise<ReadResult> {
    const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.Read, (writer) => {
      writeHandle(writer, handle);
      writer.writeUint64(offset);
      writer.writeUint32(count);
    });
    readStatus(reader);
    const attributes = readPostOpAttr(reader);
    reader.readUint32(); // count, which repeats the data length
    const eof = reader.readBool();
    const data = reader.readOpaque();

    // Callers such as readStream rely on this to stay within a byte range.
    if (data.length > count) {
      throw new RangeError("NFS read returned too much data");
    }

    return { data, eof, attributes };
  }

  /**
   * Lists every entry in a directory, including `.` and `..`.
   * The whole listing is held in memory.
   *
   * @param directory - Directory file handle.
   * @returns The entries in server order.
   * @throws NfsError if the server reports a failure.
   * @throws Error if a page repeats an earlier cookie without reaching the end.
   */
  async readdir(directory: Uint8Array): Promise<DirEntry[]> {
    const entries: DirEntry[] = [];
    const requested = new Set<bigint>();
    let cookie = 0n;
    let verifier: Uint8Array = new Uint8Array(NFS3_COOKIEVERFSIZE);
    let eof = false;

    while (!eof) {
      requested.add(cookie);
      const reader = await this.rpc.call(NFS_PROGRAM, NFS_V3, Nfs3Procedure.ReadDir, (writer) => {
        writeHandle(writer, directory);
        writer.writeUint64(cookie);
        writer.writeFixedOpaque(verifier);
        writer.writeUint32(READDIR_COUNT);
      });
      readStatus(reader);
      readPostOpAttr(reader);
      verifier = reader.readFixedOpaque(NFS3_COOKIEVERFSIZE);

      // entry3 is a linked list encoded as a sequence of optional values.
      while (reader.readBool()) {
        const fileid = reader.readUint64();
        const name = reader.readString();
        cookie = reader.readUint64();
        entries.push({ fileid, name });
      }

      eof = reader.readBool();

      // Any repeated cookie, not just the last, would loop forever.
      if (!eof && requested.has(cookie)) {
        throw new Error("NFS readdir made no progress");
      }
    }

    return entries;
  }

  /**
   * Streams a file or byte range, e.g. as a `Response` body for media.
   * Each pull issues one READ call, so only one chunk is buffered at a time.
   *
   * @param handle - File handle.
   * @param options - Byte range, chunk size, and whether to close the client.
   * @returns A stream of the file's bytes.
   */
  readStream(handle: Uint8Array, options: ReadStreamOptions = {}): ReadableStream<Uint8Array> {
    const { end, chunkSize = DEFAULT_CHUNK_SIZE, autoClose = false } = options;
    let offset = options.start ?? 0n;
    const finish = async () => {
      if (autoClose) {
        await this.close();
      }
    };

    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        try {
          const remaining = end === undefined ? undefined : end - offset;

          if (remaining !== undefined && remaining <= 0n) {
            controller.close();
            await finish();
            return;
          }

          const count = remaining === undefined || remaining > BigInt(chunkSize)
            ? chunkSize
            : Number(remaining);
          const result = await this.read(handle, offset, count);

          // Without progress or EOF the stream would loop forever.
          if (result.data.length === 0 && !result.eof) {
            throw new Error("NFS read returned no data");
          }

          offset += BigInt(result.data.length);

          if (result.data.length > 0) {
            controller.enqueue(result.data);
          }

          if (result.eof || offset === end) {
            controller.close();
            await finish();
          }
        } catch (error) {
          await finish();
          throw error;
        }
      },
      cancel: finish,
    });
  }

  /** Closes the connection to the NFS server. */
  async close(): Promise<void> {
    await this.rpc.close();
  }
}
