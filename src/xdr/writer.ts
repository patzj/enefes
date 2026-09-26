import { paddingSize } from "./utils";

export default class XdrWriter {
  private readonly buffer: ArrayBuffer;
  private readonly view: DataView;
  private offset = 0;

  constructor(capacity: number) {
    this.buffer = new ArrayBuffer(capacity);
    this.view = new DataView(this.buffer);
  }

  writeUint32(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      throw new RangeError("XDR uint32 out of range");
    }

    this.ensureWritable(4);
    this.view.setUint32(this.offset, value, false);
    this.offset += 4;
  }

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

  writeInt32(value: number): void {
    if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {
      throw new RangeError("XDR int32 out of range");
    }

    this.ensureWritable(4);
    this.view.setInt32(this.offset, value, false);
    this.offset += 4;
  }

  writeBool(value: boolean): void {
    if (typeof value !== "boolean") {
      throw new TypeError("XDR bool must be a boolean");
    }

    this.writeUint32(value ? 1 : 0);
  }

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

  writeOpaque(value: Uint8Array): void {
    if (!(value instanceof Uint8Array)) {
      throw new TypeError("XDR opaque must be a Uint8Array");
    }

    this.writeUint32(value.length);
    this.writeFixedOpaque(value);
  }

  writeString(value: string): void {
    if (typeof value !== "string") {
      throw new TypeError("XDR string must be a string");
    }

    const bytes = new TextEncoder().encode(value);
    this.writeOpaque(bytes);
  }

  writeEnum(value: number): void {
    this.writeInt32(value);
  }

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

  writeArray<T>(
    values: readonly T[],
    writeElement: (value: T) => void,
  ): void {
    this.writeUint32(values.length);

    for (const value of values) {
      writeElement(value);
    }
  }

  writeFloat(value: number): void {
    if (typeof value !== "number") {
      throw new TypeError("XDR float must be a number");
    }

    this.ensureWritable(4);
    this.view.setFloat32(this.offset, value);
    this.offset += 4;
  }

  writeDouble(value: number): void {
    if (typeof value !== "number") {
      throw new TypeError("XDR double must be a number");
    }

    this.ensureWritable(8);
    this.view.setFloat64(this.offset, value);
    this.offset += 8;
  }

  writeVoid(): void {}

  bytes(): Uint8Array {
    return new Uint8Array(this.buffer, 0, this.offset);
  }

  private ensureWritable(length: number): void {
    if (length > this.buffer.byteLength - this.offset) {
      throw new RangeError("XDR buffer not writable");
    }
  }
}
