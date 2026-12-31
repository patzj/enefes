import { describe, expect, it, vi } from "vitest";
import { XdrWriter } from "../../../src/xdr/writer.js";

describe("XdrWriter", () => {
  describe("writeUint32", () => {
    it("writes sequential values and boundaries in big-endian order", () => {
      const writer = new XdrWriter(12);

      writer.writeUint32(0);
      writer.writeUint32(0x12345678);
      writer.writeUint32(0xffffffff);

      expect(Array.from(writer.bytes())).toEqual([
        0, 0, 0, 0,
        0x12, 0x34, 0x56, 0x78,
        0xff, 0xff, 0xff, 0xff,
      ]);
    });

    it.each([-1, 0x100000000, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "rejects invalid value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(4);

        expect(() => writer.writeUint32(value)).toThrow(RangeError);
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeUint64", () => {
    it("writes sequential values and boundaries in big-endian order", () => {
      const writer = new XdrWriter(24);

      writer.writeUint64(0n);
      writer.writeUint64(0x123456789abcdef0n);
      writer.writeUint64(0xffffffffffffffffn);

      expect(Array.from(writer.bytes())).toEqual([
        0, 0, 0, 0, 0, 0, 0, 0,
        0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      ]);
    });

    it.each([-1n, 0x10000000000000000n, 1, Number.NaN])(
      "rejects invalid value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(8);

        expect(() => writer.writeUint64(value as unknown as bigint)).toThrow(
          RangeError,
        );
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeInt64", () => {
    it("writes sequential signed values and boundaries in big-endian order", () => {
      const writer = new XdrWriter(32);

      writer.writeInt64(-0x8000000000000000n);
      writer.writeInt64(-1n);
      writer.writeInt64(0x123456789abcdef0n);
      writer.writeInt64(0x7fffffffffffffffn);

      expect(Array.from(writer.bytes())).toEqual([
        0x80, 0, 0, 0, 0, 0, 0, 0,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0,
        0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      ]);
    });

    it.each([-0x8000000000000001n, 0x8000000000000000n, 1, Number.NaN])(
      "rejects invalid value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(8);

        expect(() => writer.writeInt64(value as unknown as bigint)).toThrow(
          RangeError,
        );
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeInt32", () => {
    it("writes sequential signed values and boundaries in big-endian order", () => {
      const writer = new XdrWriter(16);

      writer.writeInt32(-0x80000000);
      writer.writeInt32(-1);
      writer.writeInt32(0x12345678);
      writer.writeInt32(0x7fffffff);

      expect(Array.from(writer.bytes())).toEqual([
        0x80, 0, 0, 0,
        0xff, 0xff, 0xff, 0xff,
        0x12, 0x34, 0x56, 0x78,
        0x7f, 0xff, 0xff, 0xff,
      ]);
    });

    it.each([-0x80000001, 0x80000000, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "rejects invalid value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(4);

        expect(() => writer.writeInt32(value)).toThrow(RangeError);
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeBool", () => {
    it("writes false and true as zero and one", () => {
      const writer = new XdrWriter(8);

      writer.writeBool(false);
      writer.writeBool(true);

      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    });

    it.each([1, null])(
      "rejects non-boolean value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(4);

        expect(() => writer.writeBool(value as unknown as boolean)).toThrow(TypeError);
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeFixedOpaque", () => {
    it("writes selected bytes with padding and appends an aligned value", () => {
      const writer = new XdrWriter(8);
      const value = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0xff).subarray(1, 4);

      writer.writeFixedOpaque(new Uint8Array());
      writer.writeFixedOpaque(value);
      writer.writeFixedOpaque(Uint8Array.of(0x78, 0x9a, 0xbc, 0xde));

      expect(Array.from(writer.bytes())).toEqual([
        0x12, 0x34, 0x56, 0,
        0x78, 0x9a, 0xbc, 0xde,
      ]);
    });

    it("rejects non-Uint8Array values without writing bytes", () => {
      const writer = new XdrWriter(4);

      expect(() => writer.writeFixedOpaque([0x12] as unknown as Uint8Array)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("rejects a payload that fits without its padding before writing any of it", () => {
      const writer = new XdrWriter(3);

      expect(() => writer.writeFixedOpaque(Uint8Array.of(0x12, 0x34, 0x56))).toThrow(
        RangeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("writeOpaque", () => {
    it("writes independently length-prefixed values", () => {
      const writer = new XdrWriter(12);

      writer.writeOpaque(new Uint8Array());
      writer.writeOpaque(Uint8Array.of(0x12, 0x34, 0x56));

      expect(Array.from(writer.bytes())).toEqual([
        0, 0, 0, 0,
        0, 0, 0, 3,
        0x12, 0x34, 0x56, 0,
      ]);
    });

    it("rejects non-Uint8Array values without writing a length", () => {
      const writer = new XdrWriter(4);

      expect(() => writer.writeOpaque([0x12] as unknown as Uint8Array)).toThrow(
        TypeError,
      );
      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("keeps the written length when the payload cannot be written", () => {
      const writer = new XdrWriter(7);

      expect(() => writer.writeOpaque(Uint8Array.of(0x12, 0x34, 0x56))).toThrow(
        RangeError,
      );
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 3]);
    });
  });

  describe("writeString", () => {
    it("writes UTF-8 strings using byte lengths", () => {
      const writer = new XdrWriter(12);

      writer.writeString("");
      writer.writeString("é");

      expect(Array.from(writer.bytes())).toEqual([
        0, 0, 0, 0,
        0, 0, 0, 2,
        0xc3, 0xa9, 0, 0,
      ]);
    });

    it("rejects non-string values without writing a length", () => {
      const writer = new XdrWriter(4);

      expect(() => writer.writeString(1 as unknown as string)).toThrow(TypeError);
      expect(Array.from(writer.bytes())).toEqual([]);
    });
  });

  describe("writeEnum", () => {
    it("writes values as int32", () => {
      const writer = new XdrWriter(4);

      writer.writeEnum(-1);

      expect(Array.from(writer.bytes())).toEqual([0xff, 0xff, 0xff, 0xff]);
    });
  });

  describe("writeFixedArray", () => {
    it("passes elements to the callback in order without a length prefix", () => {
      const writer = new XdrWriter(4);
      const writeElement = vi.fn<(value: string) => void>();

      writer.writeFixedArray(["first", "second"], 2, writeElement);

      expect(writeElement.mock.calls).toEqual([["first"], ["second"]]);
      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("writes no bytes for an empty array without calling the callback", () => {
      const writer = new XdrWriter(4);
      const writeElement = vi.fn<(value: unknown) => void>();

      writer.writeFixedArray([], 0, writeElement);

      expect(writeElement).not.toHaveBeenCalled();
      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("rejects a length mismatch before writing elements", () => {
      const writer = new XdrWriter(4);
      const writeElement = vi.fn<(value: number) => void>();

      expect(() => writer.writeFixedArray([1], 2, writeElement)).toThrow(RangeError);
      expect(writeElement).not.toHaveBeenCalled();
      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("propagates callback errors without writing later elements", () => {
      const writer = new XdrWriter(8);
      const failure = new Error("element failed");
      const writeElement = vi.fn((value: number) => {
        writer.writeUint32(value);
        throw failure;
      });

      expect(() => writer.writeFixedArray([1, 2], 2, writeElement)).toThrow(failure);
      expect(writeElement.mock.calls).toEqual([[1]]);
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 1]);
    });
  });

  describe("writeArray", () => {
    it("writes the element count before calling the callback in order", () => {
      const writer = new XdrWriter(4);
      const writeElement = vi.fn(() => {
        expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 2]);
      });

      writer.writeArray(["first", "second"], writeElement);

      expect(writeElement.mock.calls).toEqual([["first"], ["second"]]);
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 2]);
    });

    it("writes a zero count for an empty array without calling the callback", () => {
      const writer = new XdrWriter(4);
      const writeElement = vi.fn<(value: unknown) => void>();

      writer.writeArray([], writeElement);

      expect(writeElement).not.toHaveBeenCalled();
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0]);
    });

    it("keeps the count and written elements when the callback fails", () => {
      const writer = new XdrWriter(12);
      const failure = new Error("element failed");
      const writeElement = vi.fn((value: number) => {
        writer.writeUint32(value);
        throw failure;
      });

      expect(() => writer.writeArray([1, 2], writeElement)).toThrow(failure);
      expect(writeElement.mock.calls).toEqual([[1]]);
      expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 2, 0, 0, 0, 1]);
    });
  });

  describe("writeFloat", () => {
    it("writes sequential IEEE 754 values and preserves signed zero", () => {
      const writer = new XdrWriter(12);

      writer.writeFloat(1.5);
      writer.writeFloat(-2.5);
      writer.writeFloat(-0);

      expect(Array.from(writer.bytes())).toEqual([
        0x3f, 0xc0, 0, 0,
        0xc0, 0x20, 0, 0,
        0x80, 0, 0, 0,
      ]);
    });

    it.each(["1", null])(
      "rejects non-number value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(4);

        expect(() => writer.writeFloat(value as unknown as number)).toThrow(TypeError);
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeDouble", () => {
    it("writes sequential IEEE 754 values and preserves signed zero", () => {
      const writer = new XdrWriter(24);

      writer.writeDouble(1.5);
      writer.writeDouble(-2.5);
      writer.writeDouble(-0);

      expect(Array.from(writer.bytes())).toEqual([
        0x3f, 0xf8, 0, 0, 0, 0, 0, 0,
        0xc0, 0x04, 0, 0, 0, 0, 0, 0,
        0x80, 0, 0, 0, 0, 0, 0, 0,
      ]);
    });

    it.each(["1", null])(
      "rejects non-number value %s without writing bytes",
      (value) => {
        const writer = new XdrWriter(8);

        expect(() => writer.writeDouble(value as unknown as number)).toThrow(TypeError);
        expect(Array.from(writer.bytes())).toEqual([]);
      },
    );
  });

  describe("writeVoid", () => {
    it("does not write bytes or advance the offset", () => {
      const writer = new XdrWriter(8);
      writer.writeUint32(0x12345678);

      writer.writeVoid();
      writer.writeUint32(0x90abcdef);

      expect(Array.from(writer.bytes())).toEqual([
        0x12, 0x34, 0x56, 0x78,
        0x90, 0xab, 0xcd, 0xef,
      ]);
    });
  });

  describe("bytes", () => {
    it("returns an empty array when nothing has been written", () => {
      const writer = new XdrWriter(8);

      expect(Array.from(writer.bytes())).toEqual([]);
    });

    it("returns only the written bytes", () => {
      const writer = new XdrWriter(8);

      writer.writeUint32(0x12345678);

      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });
  });

  describe("capacity", () => {
    it.each([
      { method: "writeUint32", width: 4, write: (writer: XdrWriter) => writer.writeUint32(1) },
      { method: "writeInt32", width: 4, write: (writer: XdrWriter) => writer.writeInt32(-1) },
      { method: "writeUint64", width: 8, write: (writer: XdrWriter) => writer.writeUint64(1n) },
      { method: "writeInt64", width: 8, write: (writer: XdrWriter) => writer.writeInt64(-1n) },
      { method: "writeFloat", width: 4, write: (writer: XdrWriter) => writer.writeFloat(1.5) },
      { method: "writeDouble", width: 8, write: (writer: XdrWriter) => writer.writeDouble(1.5) },
    ])(
      "rejects $method when fewer than $width bytes remain without changing output",
      ({ width, write }) => {
        const writer = new XdrWriter(4 + width - 1);
        writer.writeUint32(0x12345678);

        expect(() => write(writer)).toThrow(RangeError);
        expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
      },
    );

    it("rejects writes after the buffer is exactly full", () => {
      const writer = new XdrWriter(4);
      writer.writeUint32(0x12345678);

      expect(() => writer.writeUint32(0x90abcdef)).toThrow(RangeError);
      expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
    });
  });
});
