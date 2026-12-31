import { paddingSize } from "./utils.js";

export class XdrWriter {
  private readonly buffer: ArrayBuffer;
  private readonly view: DataView;
  private offset = 0;

  /**
   * Creates a writer with a fixed buffer capacity.
   *
   * @param capacity - Buffer size in bytes.
   * @throws RangeError if the buffer size is invalid or cannot be allocated.
   */
  constructor(capacity: number) {
    this.buffer = new ArrayBuffer(capacity);
    this.view = new DataView(this.buffer);
  }

  /**
   * Writes an unsigned 32-bit XDR integer.
   *
   * @param value - Integer to encode.
   * @throws RangeError if the value is out of range or the buffer is full.
   */
  writeUint32(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      throw new RangeError("XDR uint32 out of range");
    }

    this.ensureWritable(4);
    this.view.setUint32(this.offset, value, false);
    this.offset += 4;
  }

  /**
   * Writes an unsigned 64-bit XDR integer.
   *
   * @param value - Integer to encode.
   * @throws RangeError if the value is not an unsigned 64-bit bigint or the buffer is full.
   */
  writeUint64(value: bigint): void {
    if (
      typeof value !== "bigint" ||
      value < 0n ||
      value > 0xffffffffffffffffn
    ) {
      throw new RangeError("XDR uint64 out of range");
    }

    this.ensureWritable(8);
    this.view.setBigUint64(this.offset, value, false);
    this.offset += 8;
  }

  /**
   * Writes a signed 64-bit XDR integer.
   *
   * @param value - Integer to encode.
   * @throws RangeError if the value is not a signed 64-bit bigint or the buffer is full.
   */
  writeInt64(value: bigint): void {
    if (
      typeof value !== "bigint" ||
      value < -0x8000000000000000n ||
      value > 0x7fffffffffffffffn
    ) {
      throw new RangeError("XDR int64 out of range");
    }

    this.ensureWritable(8);
    this.view.setBigInt64(this.offset, value, false);
    this.offset += 8;
  }

  /**
   * Writes a signed 32-bit XDR integer.
   *
   * @param value - Integer to encode.
   * @throws RangeError if the value is out of range or the buffer is full.
   */
  writeInt32(value: number): void {
    if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {
      throw new RangeError("XDR int32 out of range");
    }

    this.ensureWritable(4);
    this.view.setInt32(this.offset, value, false);
    this.offset += 4;
  }

  /**
   * Writes an XDR boolean as zero or one.
   *
   * @param value - Boolean to encode.
   * @throws TypeError if the value is not a boolean.
   * @throws RangeError if the buffer is full.
   */
  writeBool(value: boolean): void {
    if (typeof value !== "boolean") {
      throw new TypeError("XDR bool must be a boolean");
    }

    this.writeUint32(value ? 1 : 0);
  }

  /**
   * Writes fixed-length XDR bytes with zero padding and no length prefix.
   *
   * @param value - Bytes to encode.
   * @throws TypeError if the value is not a Uint8Array.
   * @throws RangeError if the bytes and padding exceed the remaining capacity.
   */
  writeFixedOpaque(value: Uint8Array): void {
    if (!(value instanceof Uint8Array)) {
      throw new TypeError("XDR fixed opaque must be a Uint8Array");
    }

    const length = value.length;
    const padding = paddingSize(length);
    this.ensureWritable(length + padding);

    const bytes = new Uint8Array(this.buffer);
    bytes.set(value, this.offset);
    this.offset += length + padding;
  }

  /**
   * Writes length-prefixed XDR bytes with zero padding.
   *
   * @param value - Bytes to encode.
   * @throws TypeError if the value is not a Uint8Array.
   * @throws RangeError if the length exceeds uint32 or the buffer lacks space.
   */
  writeOpaque(value: Uint8Array): void {
    if (!(value instanceof Uint8Array)) {
      throw new TypeError("XDR opaque must be a Uint8Array");
    }

    this.writeUint32(value.length);
    this.writeFixedOpaque(value);
  }

  /**
   * Writes a UTF-8 XDR string prefixed by its byte length.
   *
   * @param value - String to encode.
   * @throws TypeError if the value is not a string.
   * @throws RangeError if the byte length exceeds uint32 or the buffer lacks space.
   */
  writeString(value: string): void {
    if (typeof value !== "string") {
      throw new TypeError("XDR string must be a string");
    }

    const bytes = new TextEncoder().encode(value);
    this.writeOpaque(bytes);
  }

  /**
   * Writes an XDR enum as a signed 32-bit integer.
   *
   * @param value - Enum value to encode without membership validation.
   * @throws RangeError if the value is out of range or the buffer is full.
   */
  writeEnum(value: number): void {
    this.writeInt32(value);
  }

  /**
   * Writes a fixed-length XDR array without a count prefix.
   *
   * @typeParam T - Element type.
   * @param values - Elements to encode in order.
   * @param length - Required element count.
   * @param writeElement - Writes one element to this writer.
   * @throws RangeError if the element count does not match the required length.
   */
  writeFixedArray<T>(
    values: readonly T[],
    length: number,
    writeElement: (value: T) => void,
  ): void {
    if (values.length !== length) {
      throw new RangeError("XDR fixed array length mismatch");
    }

    for (const value of values) {
      writeElement(value);
    }
  }

  /**
   * Writes an XDR array prefixed by its element count.
   *
   * @typeParam T - Element type.
   * @param values - Elements to encode in order.
   * @param writeElement - Writes one element to this writer.
   * @throws RangeError if the count exceeds uint32 or its prefix does not fit.
   */
  writeArray<T>(
    values: readonly T[],
    writeElement: (value: T) => void,
  ): void {
    this.writeUint32(values.length);

    for (const value of values) {
      writeElement(value);
    }
  }

  /**
   * Writes a 32-bit XDR floating-point value.
   *
   * @param value - Number to encode.
   * @throws TypeError if the value is not a number.
   * @throws RangeError if the buffer is full.
   */
  writeFloat(value: number): void {
    if (typeof value !== "number") {
      throw new TypeError("XDR float must be a number");
    }

    this.ensureWritable(4);
    this.view.setFloat32(this.offset, value, false);
    this.offset += 4;
  }

  /**
   * Writes a 64-bit XDR floating-point value.
   *
   * @param value - Number to encode.
   * @throws TypeError if the value is not a number.
   * @throws RangeError if the buffer is full.
   */
  writeDouble(value: number): void {
    if (typeof value !== "number") {
      throw new TypeError("XDR double must be a number");
    }

    this.ensureWritable(8);
    this.view.setFloat64(this.offset, value, false);
    this.offset += 8;
  }

  /** Writes an XDR void value without producing bytes. */
  writeVoid(): void {}

  /**
   * Returns the bytes written so far.
   *
   * @returns A view of the written bytes that shares the writer's buffer.
   */
  bytes(): Uint8Array {
    return new Uint8Array(this.buffer, 0, this.offset);
  }

  /**
   * Checks that enough buffer capacity remains for a write.
   *
   * @param length - Required byte count.
   * @throws RangeError if the write would exceed the buffer capacity.
   */
  private ensureWritable(length: number): void {
    if (length > this.buffer.byteLength - this.offset) {
      throw new RangeError("XDR buffer not writable");
    }
  }
}
