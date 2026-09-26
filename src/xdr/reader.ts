import { paddingSize } from "./utils";

export class XdrReader {
  private readonly view: DataView;
  private offset = 0;

  constructor(bytes: Uint8Array) {
    // Preserve XDR bounds within the RPC buffer
    this.view = new DataView(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
  }

  readUint32(): number {
    this.ensureReadable(4);
    const value = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return value;
  }

  readUint64(): bigint {
    this.ensureReadable(8);
    const value = this.view.getBigUint64(this.offset, false);
    this.offset += 8;
    return value;
  }

  readInt64(): bigint {
    this.ensureReadable(8);
    const value = this.view.getBigInt64(this.offset, false);
    this.offset += 8;
    return value;
  }

  readInt32(): number {
    this.ensureReadable(4);
    const value = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return value;
  }

  readBool(): boolean {
    this.ensureReadable(4);
    const value = this.view.getUint32(this.offset, false);

    if (value !== 0 && value !== 1) {
      throw new RangeError("XDR bool must be zero or one");
    }

    this.offset += 4;
    return value === 1;
  }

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

    // Map the XDR offset into the RPC buffer
    const value = new Uint8Array(
      this.view.buffer,
      this.view.byteOffset + this.offset,
      length,
    ).slice();
    this.offset += length + padding;
    return value;
  }

  readOpaque(): Uint8Array {
    // Variable opaque is encoded as [uint32 length][data][padding]
    return this.readFixedOpaque(this.readUint32());
  }

  readString(): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.readOpaque());
  }

  readEnum(): number {
    return this.readInt32();
  }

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

  readArray<T>(readElement: () => T): T[] {
    // Variable arrays are encoded as [uint32 element count][elements...]
    return this.readFixedArray(this.readUint32(), readElement);
  }

  readFloat(): number {
    this.ensureReadable(4);
    const value = this.view.getFloat32(this.offset);
    this.offset += 4;
    return value;
  }

  readDouble(): number {
    this.ensureReadable(8);
    const value = this.view.getFloat64(this.offset);
    this.offset += 8;
    return value;
  }

  readVoid(): void {}

  private ensureReadable(length: number): void {
    if (length > this.view.byteLength - this.offset) {
      throw new RangeError("XDR data not readable");
    }
  }
}
