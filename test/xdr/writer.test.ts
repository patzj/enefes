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

  describe("writeUint64", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter();
      writer.writeUint64(0x123456789abcdef0n);

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0x34,
        0x56,
        0x78,
        0x9a,
        0xbc,
        0xde,
        0xf0,
      ]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter();
      writer.writeUint64(0x0123456789abcdefn);
      writer.writeUint64(0xfedcba9876543210n);

      expect(Array.from(writer.bytes())).toEqual([
        0x01,
        0x23,
        0x45,
        0x67,
        0x89,
        0xab,
        0xcd,
        0xef,
        0xfe,
        0xdc,
        0xba,
        0x98,
        0x76,
        0x54,
        0x32,
        0x10,
      ]);
    });

    it("accepts the minimum value", () => {
      const writer = new XdrWriter();
      writer.writeUint64(0n);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter();
      writer.writeUint64(0xffffffffffffffffn);

      expect(Array.from(writer.bytes())).toEqual([
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
      ]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint64(-1n)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint64(0x10000000000000000n)).toThrow(
        RangeError,
      );
    });

    it("rejects non-bigint values", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeUint64(1 as unknown as bigint)).toThrow(
        RangeError,
      );
      expect(() => writer.writeUint64(Number.NaN as unknown as bigint)).toThrow(
        RangeError,
      );
    });
  });

  describe("writeInt64", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter();
      writer.writeInt64(0x123456789abcdef0n);

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0x34,
        0x56,
        0x78,
        0x9a,
        0xbc,
        0xde,
        0xf0,
      ]);
    });

    it("writes negative values using two's complement", () => {
      const writer = new XdrWriter();
      writer.writeInt64(-1n);

      expect(Array.from(writer.bytes())).toEqual([
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
      ]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter();
      writer.writeInt64(-1n);
      writer.writeInt64(0x0123456789abcdefn);

      expect(Array.from(writer.bytes())).toEqual([
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0x01,
        0x23,
        0x45,
        0x67,
        0x89,
        0xab,
        0xcd,
        0xef,
      ]);
    });

    it("accepts the minimum value", () => {
      const writer = new XdrWriter();
      writer.writeInt64(-0x8000000000000000n);

      expect(Array.from(writer.bytes())).toEqual([
        0x80,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
      ]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter();
      writer.writeInt64(0x7fffffffffffffffn);

      expect(Array.from(writer.bytes())).toEqual([
        0x7f,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
        0xff,
      ]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt64(-0x8000000000000001n)).toThrow(
        RangeError,
      );
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt64(0x8000000000000000n)).toThrow(
        RangeError,
      );
    });

    it("rejects non-bigint values", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeInt64(1 as unknown as bigint)).toThrow(
        RangeError,
      );
      expect(() => writer.writeInt64(Number.NaN as unknown as bigint)).toThrow(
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

  describe("writeBool", () => {
    it("writes false as zero", () => {
      const writer = new XdrWriter();
      writer.writeBool(false);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("writes true as one", () => {
      const writer = new XdrWriter();
      writer.writeBool(true);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter();
      writer.writeBool(true);
      writer.writeBool(false);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1, 0, 0, 0, 0]);
    });

    it("rejects non-boolean values", () => {
      const writer = new XdrWriter();

      expect(() => writer.writeBool(1 as unknown as boolean)).toThrow(TypeError);
      expect(() => writer.writeBool(null as unknown as boolean)).toThrow(
        TypeError,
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
