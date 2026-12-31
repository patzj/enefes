import { paddingSize } from "./utils.js";

export class XdrReader {
  private readonly view: DataView;
  private offset = 0;

  /**
   * Creates a reader bounded to the supplied bytes.
   *
   * @param bytes - Encoded data to read without copying.
   */
  constructor(bytes: Uint8Array) {
    // Preserve XDR bounds within the RPC buffer.
    this.view = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
  }

  /** Number of unread bytes. */
  get remaining(): number {
    return this.view.byteLength - this.offset;
  }

  /**
   * Reads an unsigned 32-bit XDR integer.
   *
   * @returns The decoded integer.
   * @throws RangeError if fewer than four bytes remain.
   */
  readUint32(): number {
    this.ensureReadable(4);
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }

  /**
   * Reads an unsigned 64-bit XDR integer.
   *
   * @returns The decoded integer.
   * @throws RangeError if fewer than eight bytes remain.
   */
  readUint64(): bigint {
    this.ensureReadable(8);
    const value = this.view.getBigUint64(this.offset, false);
    this.offset += 8;
    return value;
  }

  /**
   * Reads a signed 64-bit XDR integer.
   *
   * @returns The decoded integer.
   * @throws RangeError if fewer than eight bytes remain.
   */
  readInt64(): bigint {
    this.ensureReadable(8);
    const value = this.view.getBigInt64(this.offset, false);
    this.offset += 8;
    return value;
  }

  /**
   * Reads a signed 32-bit XDR integer.
   *
   * @returns The decoded integer.
   * @throws RangeError if fewer than four bytes remain.
   */
  readInt32(): number {
    this.ensureReadable(4);
    const value = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return value;
  }

  /**
   * Reads an XDR boolean encoded as zero or one.
   *
   * @returns The decoded boolean.
   * @throws RangeError if the value is invalid or fewer than four bytes remain.
   */
  readBool(): boolean {
    this.ensureReadable(4);
    const value = this.view.getUint32(this.offset, false);

    if (value !== 0 && value !== 1) {
      throw new RangeError("XDR bool must be zero or one");
    }

    this.offset += 4;
    return value === 1;
  }

  /**
   * Reads fixed-length XDR bytes and consumes their zero padding.
   *
   * @param length - Byte count, excluding padding.
   * @returns A copy of the decoded bytes.
   * @throws RangeError if the length or padding is invalid, or data is incomplete.
   */
  readFixedOpaque(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new RangeError("XDR length out of range");
    }

    const padding = paddingSize(length);
    this.ensureReadable(length + padding);

    for (let index = 0; index < padding; index += 1) {
      if (this.view.getUint8(this.offset + length + index) !== 0) {
        throw new RangeError("XDR padding must be zero");
      }
    }

    // Map the XDR offset into the RPC buffer.
    const value = new Uint8Array(
      this.view.buffer,
      this.view.byteOffset + this.offset,
      length,
    ).slice();
    this.offset += length + padding;
    return value;
  }

  /**
   * Reads length-prefixed XDR bytes and consumes their zero padding.
   *
   * @returns A copy of the decoded bytes.
   * @throws RangeError if padding is nonzero or data is incomplete.
   */
  readOpaque(): Uint8Array {
    return this.readFixedOpaque(this.readUint32());
  }

  /**
   * Reads a length-prefixed UTF-8 XDR string.
   *
   * @returns The decoded string.
   * @throws RangeError if padding is nonzero or data is incomplete.
   * @throws TypeError if UTF-8 is invalid; the encoded bytes are already consumed.
   */
  readString(): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.readOpaque());
  }

  /**
   * Reads an XDR enum as a signed 32-bit integer.
   *
   * @returns The enum value without membership validation.
   * @throws RangeError if fewer than four bytes remain.
   */
  readEnum(): number {
    return this.readInt32();
  }

  /**
   * Reads a fixed-length XDR array without a count prefix.
   *
   * @typeParam T - Element type.
   * @param length - Number of elements to read.
   * @param readElement - Reads one element from this reader.
   * @returns The decoded elements in order.
   * @throws RangeError if the length is not a nonnegative safe integer.
   */
  readFixedArray<T>(length: number, readElement: () => T): T[] {
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new RangeError("XDR length out of range");
    }

    const values: T[] = [];
    for (let index = 0; index < length; index += 1) {
      values.push(readElement());
    }
    return values;
  }

  /**
   * Reads an XDR array prefixed by its element count.
   *
   * @typeParam T - Element type.
   * @param readElement - Reads one element from this reader.
   * @returns The decoded elements in order.
   * @throws RangeError if the element count is incomplete.
   */
  readArray<T>(readElement: () => T): T[] {
    return this.readFixedArray(this.readUint32(), readElement);
  }

  /**
   * Reads a 32-bit XDR floating-point value.
   *
   * @returns The decoded value.
   * @throws RangeError if fewer than four bytes remain.
   */
  readFloat(): number {
    this.ensureReadable(4);
    const value = this.view.getFloat32(this.offset, false);
    this.offset += 4;
    return value;
  }

  /**
   * Reads a 64-bit XDR floating-point value.
   *
   * @returns The decoded value.
   * @throws RangeError if fewer than eight bytes remain.
   */
  readDouble(): number {
    this.ensureReadable(8);
    const value = this.view.getFloat64(this.offset, false);
    this.offset += 8;
    return value;
  }

  /** Reads an XDR void value without consuming bytes. */
  readVoid(): void {}

  /**
   * Checks that enough bytes remain for a read.
   *
   * @param length - Required byte count.
   * @throws RangeError if the read would exceed the input bounds.
   */
  private ensureReadable(length: number): void {
    if (length > this.remaining) {
      throw new RangeError("XDR data not readable");
    }
  }
}
