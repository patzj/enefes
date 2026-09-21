import { it, describe, expect } from "vitest";
import { XdrWriter } from "../../src/xdr/writer";

describe("XdrWriter", () => {
  describe("writeUint32", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter();
      writer.writeUint32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter();
      writer.writeUint32(0x12345678);
      writer.writeUint32(0x90abcdef);

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0x34,
        0x56,
        0x78,
        0x90,
        0xab,
        0xcd,
        0xef,
      ]);
    });

    it("accepts the minimum value", () => {
      const writer = new XdrWriter();
      writer.writeUint32(0);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter();
      writer.writeUint32(0xffffffff);

      expect(Array.from(writer.bytes())).toEqual([0xff, 0xff, 0xff, 0xff]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint32(-1)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint32(0x100000000)).toThrow(RangeError);
    });

    it("rejects non-integer values", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint32(1.5)).toThrow(RangeError);
      expect(() => writer.writeUint32(Number.NaN)).toThrow(RangeError);
      expect(() => writer.writeUint32(Number.POSITIVE_INFINITY)).toThrow(
        RangeError,
      );
    });
  });

  describe("writeInt32", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter();
      writer.writeInt32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("writes negative values using two's complement", () => {
      const writer = new XdrWriter();
      writer.writeInt32(-1);

      expect(Array.from(writer.bytes())).toEqual([0xff, 0xff, 0xff, 0xff]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter();
      writer.writeInt32(-1);
      writer.writeInt32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([
        0xff,
        0xff,
        0xff,
        0xff,
        0x12,
        0x34,
        0x56,
        0x78,
      ]);
    });

    it("accepts the minimum value", () => {
      const writer = new XdrWriter();
      writer.writeInt32(-0x80000000);

      expect(Array.from(writer.bytes())).toEqual([0x80, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter();
      writer.writeInt32(0x7fffffff);

      expect(Array.from(writer.bytes())).toEqual([0x7f, 0xff, 0xff, 0xff]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt32(-0x80000001)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt32(0x80000000)).toThrow(RangeError);
    });

    it("rejects non-integer values", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt32(1.5)).toThrow(RangeError);
      expect(() => writer.writeInt32(Number.NaN)).toThrow(RangeError);
      expect(() => writer.writeInt32(Number.POSITIVE_INFINITY)).toThrow(
        RangeError,
      );
    });
  });

  describe("bytes", () => {
    it("returns an empty array when nothing has been written", () => {
      const writer = new XdrWriter();

      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("returns only the written bytes", () => {
      const writer = new XdrWriter();
      writer.writeUint32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });
  });
});
