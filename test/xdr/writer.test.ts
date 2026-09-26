import { describe, expect, it, vi } from "vitest";
import XdrWriter from "../../src/xdr/writer";

describe("XdrWriter", () => {
  describe("writeUint32", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter(1024);
      writer.writeUint32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
      writer.writeUint32(0);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter(1024);
      writer.writeUint32(0xffffffff);

      expect(Array.from(writer.bytes())).toEqual([0xff, 0xff, 0xff, 0xff]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeUint32(-1)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeUint32(0x100000000)).toThrow(RangeError);
    });

    it("rejects non-integer values", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeUint32(1.5)).toThrow(RangeError);
      expect(() => writer.writeUint32(Number.NaN)).toThrow(RangeError);
      expect(() => writer.writeUint32(Number.POSITIVE_INFINITY)).toThrow(
        RangeError,
      );
    });
  });

  describe("writeUint64", () => {
    it("writes values in big-endian order", () => {
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
      writer.writeUint64(0n);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);

      expect(() => writer.writeUint64(-1n)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeUint64(0x10000000000000000n)).toThrow(
        RangeError,
      );
    });

    it("rejects non-bigint values", () => {
      const writer = new XdrWriter(1024);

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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);

      expect(() => writer.writeInt64(-0x8000000000000001n)).toThrow(
        RangeError,
      );
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeInt64(0x8000000000000000n)).toThrow(
        RangeError,
      );
    });

    it("rejects non-bigint values", () => {
      const writer = new XdrWriter(1024);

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
      const writer = new XdrWriter(1024);
      writer.writeInt32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("writes negative values using two's complement", () => {
      const writer = new XdrWriter(1024);
      writer.writeInt32(-1);

      expect(Array.from(writer.bytes())).toEqual([0xff, 0xff, 0xff, 0xff]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter(1024);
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
      const writer = new XdrWriter(1024);
      writer.writeInt32(-0x80000000);

      expect(Array.from(writer.bytes())).toEqual([0x80, 0, 0, 0]);
    });

    it("accepts the maximum value", () => {
      const writer = new XdrWriter(1024);
      writer.writeInt32(0x7fffffff);

      expect(Array.from(writer.bytes())).toEqual([0x7f, 0xff, 0xff, 0xff]);
    });

    it("rejects values below the minimum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeInt32(-0x80000001)).toThrow(RangeError);
    });

    it("rejects values above the maximum", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeInt32(0x80000000)).toThrow(RangeError);
    });

    it("rejects non-integer values", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeInt32(1.5)).toThrow(RangeError);
      expect(() => writer.writeInt32(Number.NaN)).toThrow(RangeError);
      expect(() => writer.writeInt32(Number.POSITIVE_INFINITY)).toThrow(
        RangeError,
      );
    });
  });

  describe("writeBool", () => {
    it("writes false as zero", () => {
      const writer = new XdrWriter(1024);
      writer.writeBool(false);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("writes true as one", () => {
      const writer = new XdrWriter(1024);
      writer.writeBool(true);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter(1024);
      writer.writeBool(true);
      writer.writeBool(false);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1, 0, 0, 0, 0]);
    });

    it("rejects non-boolean values", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeBool(1 as unknown as boolean)).toThrow(TypeError);
      expect(() => writer.writeBool(null as unknown as boolean)).toThrow(
        TypeError,
      );
    });
  });

  describe("writeFixedOpaque", () => {
    it("writes bytes followed by zero padding", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(Uint8Array.of(0x12, 0x34, 0x56));

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0]);
    });

    it("does not add padding when the length is a multiple of four", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(Uint8Array.of(0x12, 0x34, 0x56, 0x78));

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("writes no bytes for an empty value", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(new Uint8Array());

      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("appends padded values", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(Uint8Array.of(0x12));
      writer.writeFixedOpaque(Uint8Array.of(0x34, 0x56));

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0,
        0,
        0,
        0x34,
        0x56,
        0,
        0,
      ]);
    });

    it("rejects non-Uint8Array values", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeFixedOpaque([0x12] as unknown as Uint8Array)).toThrow(
        TypeError,
      );
    });
  });

  describe("writeOpaque", () => {
    it("writes the byte length followed by padded bytes", () => {
      const writer = new XdrWriter(1024);
      writer.writeOpaque(Uint8Array.of(0x12, 0x34, 0x56));

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        3,
        0x12,
        0x34,
        0x56,
        0,
      ]);
    });

    it("writes a zero length for an empty value", () => {
      const writer = new XdrWriter(1024);
      writer.writeOpaque(new Uint8Array());

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("appends length-prefixed values", () => {
      const writer = new XdrWriter(1024);
      writer.writeOpaque(Uint8Array.of(0x12));
      writer.writeOpaque(Uint8Array.of(0x34, 0x56));

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        1,
        0x12,
        0,
        0,
        0,
        0,
        0,
        0,
        2,
        0x34,
        0x56,
        0,
        0,
      ]);
    });

    it("delegates non-Uint8Array validation after writing the length", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeOpaque([0x12] as unknown as Uint8Array)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1]);
    });
  });

  describe("writeString", () => {
    it("writes the UTF-8 byte length followed by padded bytes", () => {
      const writer = new XdrWriter(1024);
      writer.writeString("foo");

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        3,
        0x66,
        0x6f,
        0x6f,
        0,
      ]);
    });

    it("uses the UTF-8 byte length instead of the character count", () => {
      const writer = new XdrWriter(1024);
      writer.writeString("é");

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        2,
        0xc3,
        0xa9,
        0,
        0,
      ]);
    });

    it("writes a zero length for an empty string", () => {
      const writer = new XdrWriter(1024);
      writer.writeString("");

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("appends length-prefixed strings", () => {
      const writer = new XdrWriter(1024);
      writer.writeString("a");
      writer.writeString("bc");

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        1,
        0x61,
        0,
        0,
        0,
        0,
        0,
        0,
        2,
        0x62,
        0x63,
        0,
        0,
      ]);
    });

    it("rejects non-string values without writing a length", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeString(1 as unknown as string)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("writeFixedArray", () => {
    it("writes elements in order without a length prefix", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedArray([0x12345678, -1], 2, (value) =>
        writer.writeInt32(value),
      );

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0x34,
        0x56,
        0x78,
        0xff,
        0xff,
        0xff,
        0xff,
      ]);
    });

    it("writes no bytes for an empty array", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedArray([], 0, (value: never) => writer.writeInt32(value));

      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("rejects a length mismatch before writing elements", () => {
      const writer = new XdrWriter(1024);
      const writeElement = (value: number) => writer.writeInt32(value);
      const writeElementSpy = vi.fn(writeElement);

      expect(() => writer.writeFixedArray([1], 2, writeElementSpy)).toThrow(
        RangeError,
      );
      expect(writeElementSpy).not.toHaveBeenCalled();
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("writeArray", () => {
    it("writes the element count followed by elements in order", () => {
      const writer = new XdrWriter(1024);
      writer.writeArray([0x12345678, -1], (value) => writer.writeInt32(value));

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        2,
        0x12,
        0x34,
        0x56,
        0x78,
        0xff,
        0xff,
        0xff,
        0xff,
      ]);
    });

    it("writes a zero count for an empty array", () => {
      const writer = new XdrWriter(1024);
      writer.writeArray([], (value: never) => writer.writeInt32(value));

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("appends independently length-prefixed arrays", () => {
      const writer = new XdrWriter(1024);
      const writeElement = (value: number) => writer.writeInt32(value);
      writer.writeArray([1], writeElement);
      writer.writeArray([2, 3], writeElement);

      expect(Array.from(writer.bytes())).toEqual([
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        1,
        0,
        0,
        0,
        2,
        0,
        0,
        0,
        2,
        0,
        0,
        0,
        3,
      ]);
    });
  });

  describe("writeFloat", () => {
    it("writes positive values in big-endian IEEE 754 format", () => {
      const writer = new XdrWriter(1024);
      writer.writeFloat(1.5);

      expect(Array.from(writer.bytes())).toEqual([0x3f, 0xc0, 0, 0]);
    });

    it("writes negative values and preserves signed zero", () => {
      const writer = new XdrWriter(1024);
      writer.writeFloat(-2.5);
      writer.writeFloat(-0);

      expect(Array.from(writer.bytes())).toEqual([
        0xc0,
        0x20,
        0,
        0,
        0x80,
        0,
        0,
        0,
      ]);
    });

    it("appends multiple values", () => {
      const writer = new XdrWriter(1024);
      writer.writeFloat(1);
      writer.writeFloat(-1);

      expect(Array.from(writer.bytes())).toEqual([
        0x3f,
        0x80,
        0,
        0,
        0xbf,
        0x80,
        0,
        0,
      ]);
    });

    it("rejects non-number values without writing bytes", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeFloat("1" as unknown as number)).toThrow(
        TypeError,
      );
      expect(() => writer.writeFloat(null as unknown as number)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("writeDouble", () => {
    it("writes positive values in big-endian IEEE 754 format", () => {
      const writer = new XdrWriter(1024);
      writer.writeDouble(1.5);

      expect(Array.from(writer.bytes())).toEqual([
        0x3f,
        0xf8,
        0,
        0,
        0,
        0,
        0,
        0,
      ]);
    });

    it("writes negative values and preserves signed zero", () => {
      const writer = new XdrWriter(1024);
      writer.writeDouble(-2.5);
      writer.writeDouble(-0);

      expect(Array.from(writer.bytes())).toEqual([
        0xc0,
        0x04,
        0,
        0,
        0,
        0,
        0,
        0,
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

    it("appends multiple values", () => {
      const writer = new XdrWriter(1024);
      writer.writeDouble(1);
      writer.writeDouble(-1);

      expect(Array.from(writer.bytes())).toEqual([
        0x3f,
        0xf0,
        0,
        0,
        0,
        0,
        0,
        0,
        0xbf,
        0xf0,
        0,
        0,
        0,
        0,
        0,
        0,
      ]);
    });

    it("rejects non-number values without writing bytes", () => {
      const writer = new XdrWriter(1024);

      expect(() => writer.writeDouble("1" as unknown as number)).toThrow(
        TypeError,
      );
      expect(() => writer.writeDouble(null as unknown as number)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("bytes", () => {
    it("returns an empty array when nothing has been written", () => {
      const writer = new XdrWriter(1024);

      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("returns only the written bytes", () => {
      const writer = new XdrWriter(1024);
      writer.writeUint32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });
  });
  describe("capacity", () => {
    it("uses the caller-provided capacity for writes within bounds", () => {
      const writer = new XdrWriter(12);
      writer.writeUint32(0x12345678);
      writer.writeFixedOpaque(Uint8Array.of(0x9a, 0xbc, 0xde));

      expect(Array.from(writer.bytes())).toEqual([
        0x12,
        0x34,
        0x56,
        0x78,
        0x9a,
        0xbc,
        0xde,
        0,
      ]);
    });

    it("allows writes that exactly fill the selected capacity", () => {
      const writer = new XdrWriter(8);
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

    it("rejects writes beyond the selected capacity", () => {
      const writer = new XdrWriter(4);
      writer.writeUint32(0x12345678);

      expect(() => writer.writeUint32(0x90abcdef)).toThrow(
        "XDR buffer not writable",
      );
      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });

    it("allows a full buffer and rejects a following fixed-width value", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(new Uint8Array(1024));

      expect(Array.from(writer.bytes())).toHaveLength(1024);
      expect(() => writer.writeUint32(1)).toThrow("XDR buffer not writable");
      expect(Array.from(writer.bytes())).toHaveLength(1024);
    });

    it("rejects padded opaque data before writing any of it", () => {
      const writer = new XdrWriter(1024);
      writer.writeFixedOpaque(new Uint8Array(1021));

      expect(() => writer.writeFixedOpaque(Uint8Array.of(1))).toThrow(
        "XDR buffer not writable",
      );
      expect(Array.from(writer.bytes())).toHaveLength(1024);
    });
  });

});
