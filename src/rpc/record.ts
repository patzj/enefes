// ONC RPC over TCP frames each message as a record of one or more fragments
// (RFC 5531, section 11). Each fragment starts with a 4-byte header whose
// high bit marks the last fragment and whose low 31 bits hold its length.
const LAST_FRAGMENT = 0x80000000;
const MAX_FRAGMENT_LENGTH = 0x7fffffff;
const MAX_EMPTY_FRAGMENTS = 1024;

// Large enough for a 1 MiB NFS READ reply plus headers.
export const DEFAULT_MAX_RECORD_SIZE = 2 * 1024 * 1024;

export function checkMaxRecordSize(size: number): void {
  if (!Number.isSafeInteger(size) || size <= 0) {
    throw new RangeError("RPC max record size invalid");
  }
}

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
  // Bytes received from the stream but not yet consumed.
  private pending: Uint8Array = new Uint8Array(0);

  /**
   * Creates a reader that reassembles records from a byte stream.
   *
   * @param reader - Stream reader yielding arbitrary chunk boundaries.
   * @param maxRecordSize - Largest accepted record, guarding memory use.
   * @throws RangeError if maxRecordSize is not a positive safe integer.
   */
  constructor(
    private readonly reader: ReadableStreamDefaultReader<Uint8Array>,
    private readonly maxRecordSize = DEFAULT_MAX_RECORD_SIZE,
  ) {
    checkMaxRecordSize(maxRecordSize);
  }

  /**
   * Reads the next complete record.
   *
   * @returns The record payload without fragment headers.
   * @throws RangeError if the record exceeds the size or consecutive empty fragment limit.
   * @throws Error if the stream ends before the record is complete.
   */
  async read(): Promise<Uint8Array> {
    const header = new Uint8Array(4);
    const view = new DataView(header.buffer);
    let record = new Uint8Array(0);
    let size = 0;
    let emptyFragments = 0;
    let last = false;

    while (!last) {
      await this.readInto(header);
      const value = view.getUint32(0);
      const length = value & MAX_FRAGMENT_LENGTH;
      last = value >= LAST_FRAGMENT;

      // Empty fragments consume no part of the record size budget.
      if (length === 0 && !last) {
        if (++emptyFragments > MAX_EMPTY_FRAGMENTS) {
          throw new RangeError("RPC too many empty fragments");
        }
        continue;
      }
      emptyFragments = 0;

      if (size + length > this.maxRecordSize) {
        throw new RangeError("RPC record too large");
      }

      // Copy into one growing buffer, since an array per tiny fragment would
      // use far more memory than the limit allows.
      if (size + length > record.length) {
        const grown = new Uint8Array(
          Math.min(Math.max(size + length, record.length * 2), this.maxRecordSize),
        );
        grown.set(record.subarray(0, size));
        record = grown;
      }

      await this.readInto(record.subarray(size, size + length));
      size += length;
    }

    return record.subarray(0, size);
  }

  /**
   * Fills the target with the next bytes, waiting for more chunks.
   *
   * @param target - Array to fill completely.
   * @throws Error if the stream ends first.
   */
  private async readInto(target: Uint8Array): Promise<void> {
    let filled = 0;

    while (filled < target.length) {
      if (this.pending.length === 0) {
        const { done, value } = await this.reader.read();

        if (done) {
          throw new Error("RPC connection closed");
        }

        this.pending = value;
        continue;
      }

      const take = Math.min(this.pending.length, target.length - filled);
      target.set(this.pending.subarray(0, take), filled);
      this.pending = this.pending.subarray(take);
      filled += take;
    }
  }
}
