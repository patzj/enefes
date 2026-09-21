export class XdrWriter {
  private buffer: ArrayBuffer;
  private view: DataView;
  private offset = 0;

  constructor() {
    this.buffer = new ArrayBuffer(1024);
    this.view = new DataView(this.buffer);
  }

  writeUint32(value: number): void {
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      throw new RangeError("XDR uint32 out of range");
    }

    // TODO: ensure capacity
    this.view.setUint32(this.offset, value, false);
    this.offset += 4;
  }

  writeInt32(value: number): void {
    if (!Number.isInteger(value) || value < -0x80000000 || value > 0x7fffffff) {
      throw new RangeError("XDR int32 out of range");
    }
    
    // TODO: ensure capacity
    this.view.setInt32(this.offset, value, false);
    this.offset += 4;
  }

  bytes(): Uint8Array {
    return new Uint8Array(this.buffer, 0, this.offset);
  }
}
