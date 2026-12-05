// ONC RPC over TCP frames each message as a record of one or more fragments
// (RFC 5531, section 11). Each fragment starts with a 4-byte header whose
// high bit marks the last fragment and whose low 31 bits hold its length.
const LAST_FRAGMENT = 0x80000000;
const MAX_FRAGMENT_LENGTH = 0x7fffffff;

// Large enough for a 1 MiB NFS READ reply plus headers.
export const DEFAULT_MAX_RECORD_SIZE = 2 * 1024 * 1024;

/**
 * Frames a message as a single-fragment record.
 *
 * @param message - Encoded RPC message.
 * @returns A copy of the message prefixed by its fragment header.
 * @throws RangeError if the message is too large for one fragment.
 */
export function frameRecord(message: Uint8Array): Uint8Array {
  if (message.length > MAX_FRAGMENT_LENGTH) {
    throw new RangeError("RPC record too large");
  }

  const record = new Uint8Array(4 + message.length);
  new DataView(record.buffer).setUint32(0, LAST_FRAGMENT + message.length);
  record.set(message, 4);
  return record;
}

export class RecordReader {
  private chunks: Uint8Array[] = [];
  private available = 0;

  /**
   * Creates a reader that reassembles records from a byte stream.
   *
   * @param reader - Stream reader yielding arbitrary chunk boundaries.
   * @param maxRecordSize - Largest accepted record, guarding memory use.
   */
  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly maxRecordSize = DEFAULT_MAX_RECORD_SIZE,
  ) {}

  /**
   * Reads the next complete record.
   *
   * @returns The record payload without fragment headers.
   * @throws RangeError if the record exceeds the maximum size.
   * @throws Error if the stream ends before the record is complete.
   */
  async read(): Promise<Uint8Array> {
    const fragments: Uint8Array[] = [];
    let size = 0;
    let last = false;

    while (!last) {
      const header = await this.readExact(4);
      const value = new DataView(header.buffer, header.byteOffset).getUint32(0);
      const length = value & MAX_FRAGMENT_LENGTH;
      last = value >= LAST_FRAGMENT;
      size += length;

      if (size > this.maxRecordSize) {
        throw new RangeError("RPC record too large");
      }

      // Empty fragments add nothing, and keeping them would let a peer grow
      // memory without ever reaching the size limit.
      if (length > 0) {
        fragments.push(await this.readExact(length));
      }
    }

    if (fragments.length <= 1) {
      return fragments[0] ?? new Uint8Array();
    }

    const record = new Uint8Array(size);
    let offset = 0;
    for (const fragment of fragments) {
      record.set(fragment, offset);
      offset += fragment.length;
    }
    return record;
  }

  /**
   * Reads exactly the requested number of bytes, waiting for more chunks.
   *
   * @param length - Byte count to read.
   * @returns A new array holding the bytes.
   * @throws Error if the stream ends first.
   */
  private async readExact(length: number): Promise<Uint8Array> {
    while (this.available < length) {
      const { done, value } = await this.reader.read();

      if (done) {
        throw new Error("RPC connection closed");
      }

      this.chunks.push(value);
      this.available += value.length;
    }

    const bytes = new Uint8Array(length);
    let filled = 0;

    while (filled < length) {
      const chunk = this.chunks[0]!;
      const take = Math.min(chunk.length, length - filled);
      bytes.set(chunk.subarray(0, take), filled);
      filled += take;

      if (take === chunk.length) {
        this.chunks.shift();
      } else {
        this.chunks[0] = chunk.subarray(take);
      }
    }

    this.available -= length;
    return bytes;
  }
}
