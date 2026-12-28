import type { XdrReader } from "../xdr/reader.js";

export const NFS_PROGRAM = 100003;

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

export function checkName(name: string): void {
  if (name === "" || name.includes("/") || name.includes("\0")) {
    throw new RangeError("NFS name invalid");
  }
}

// A leading U+FEFF is part of the filename.
const nameDecoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function readName(reader: XdrReader, maxLength = Infinity): string {
  const length = reader.readUint32();

  if (length > maxLength) {
    throw new RangeError("NFS name too long");
  }

  const name = nameDecoder.decode(reader.readFixedOpaque(length));
  checkName(name);
  return name;
}

export function readData(reader: XdrReader, requested: number): Uint8Array {
  const length = reader.readUint32();

  if (length > requested) {
    throw new RangeError("NFS read returned too much data");
  }

  return reader.readFixedOpaque(length);
}

export function pathComponents(path: string): string[] {
  const names = path.split("/").filter((name) => name !== "" && name !== ".");

  if (names.includes("..")) {
    throw new RangeError("NFS path escapes directory");
  }

  return names;
}

type FileReader = {
  read(handle: Uint8Array, offset: bigint, count: number): Promise<{ data: Uint8Array; eof: boolean }>;
  close(): Promise<void>;
};

export function streamFile(
  client: FileReader,
  handle: Uint8Array,
  options: ReadStreamOptions,
  defaultChunkSize: number,
): ReadableStream<Uint8Array> {
  const { end, chunkSize = defaultChunkSize, autoClose = false } = options;
  let offset = options.start ?? 0n;
  let cancelled = false;

  // A failed close must not replace the data or the READ error.
  const finish = () => {
    if (autoClose) {
      client.close().catch(() => {});
    }
  };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      try {
        const remaining = end === undefined ? undefined : end - offset;

        if (remaining !== undefined && remaining <= 0n) {
          controller.close();
          finish();
          return;
        }

        const count = remaining === undefined || remaining > BigInt(chunkSize)
          ? chunkSize
          : Number(remaining);
        const result = await client.read(handle, offset, count);

        if (cancelled) {
          return;
        }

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
          finish();
        }
      } catch (error) {
        finish();
        throw error;
      }
    },
    cancel: async () => {
      cancelled = true;

      if (autoClose) {
        await client.close();
      }
    },
  });
}
