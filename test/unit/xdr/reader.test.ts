import { describe, expect, it, vi } from "vitest";
import { XdrReader } from "../../../src/xdr/reader.js";

describe("XdrReader", () => {
  describe("readUint32", () => {
    it("reads sequential values and boundaries in big-endian order", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 0,
        0x12, 0x34, 0x56, 0x78,
        0xff, 0xff, 0xff, 0xff,
      ));

      expect(reader.readUint32()).toBe(0);
      expect(reader.readUint32()).toBe(0x12345678);
      expect(reader.readUint32()).toBe(0xffffffff);
    });

    it("respects the offset and bounds of the supplied view", () => {
      const input = Uint8Array.of(
        0xff,
        0x12, 0x34, 0x56, 0x78,
        0xff, 0xff, 0xff, 0xff,
      );
      const reader = new XdrReader(input.subarray(1, 5));

      expect(reader.readUint32()).toBe(0x12345678);
      expect(() => reader.readUint32()).toThrow(RangeError);
    });

    it("rejects truncated values", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readUint32()).toThrow(RangeError);
    });
  });

  describe("readUint64", () => {
    it("reads sequential values and boundaries in big-endian order", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 0, 0, 0, 0, 0,
        0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      ));

      expect(reader.readUint64()).toBe(0n);
      expect(reader.readUint64()).toBe(0x123456789abcdef0n);
      expect(reader.readUint64()).toBe(0xffffffffffffffffn);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78, 0, 0, 0));

      expect(() => reader.readUint64()).toThrow(RangeError);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readInt64", () => {
    it("reads sequential signed values and boundaries in big-endian order", () => {
      const reader = new XdrReader(Uint8Array.of(
        0x80, 0, 0, 0, 0, 0, 0, 0,
        0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0,
        0x7f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
      ));

      expect(reader.readInt64()).toBe(-0x8000000000000000n);
      expect(reader.readInt64()).toBe(-1n);
      expect(reader.readInt64()).toBe(0x123456789abcdef0n);
      expect(reader.readInt64()).toBe(0x7fffffffffffffffn);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78, 0, 0, 0));

      expect(() => reader.readInt64()).toThrow(RangeError);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readInt32", () => {
    it("reads sequential signed values and boundaries in big-endian order", () => {
      const reader = new XdrReader(Uint8Array.of(
        0x80, 0, 0, 0,
        0xff, 0xff, 0xff, 0xff,
        0x12, 0x34, 0x56, 0x78,
        0x7f, 0xff, 0xff, 0xff,
      ));

      expect(reader.readInt32()).toBe(-0x80000000);
      expect(reader.readInt32()).toBe(-1);
      expect(reader.readInt32()).toBe(0x12345678);
      expect(reader.readInt32()).toBe(0x7fffffff);
    });

    it("rejects truncated values", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readInt32()).toThrow(RangeError);
    });
  });

  describe("readBool", () => {
    it("reads canonical false and true values", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 1));

      expect(reader.readBool()).toBe(false);
      expect(reader.readBool()).toBe(true);
    });

    it("rejects non-canonical values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 2));

      expect(() => reader.readBool()).toThrow(RangeError);
      expect(reader.readUint32()).toBe(2);
    });

    it("rejects truncated values", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readBool()).toThrow(RangeError);
    });
  });

  describe("readFixedOpaque", () => {
    it("reads padded bytes as an independent copy", () => {
      const input = Uint8Array.of(0x12, 0x34, 0x56, 0);
      const reader = new XdrReader(input);

      const value = reader.readFixedOpaque(3);

      expect(Array.from(value)).toEqual([0x12, 0x34, 0x56]);
      value[0] = 0xff;
      expect(input[0]).toBe(0x12);
    });

    it("reads from the offset of the supplied view", () => {
      const input = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0, 0xff);
      const reader = new XdrReader(input.subarray(1, 5));

      expect(Array.from(reader.readFixedOpaque(3))).toEqual([0x12, 0x34, 0x56]);
    });

    it("reads empty, padded, and aligned values sequentially", () => {
      const reader = new XdrReader(Uint8Array.of(
        0x12, 0, 0, 0,
        0x34, 0x56, 0, 0,
        0x78, 0x9a, 0xbc, 0xde,
      ));

      expect(Array.from(reader.readFixedOpaque(0))).toEqual([]);
      expect(Array.from(reader.readFixedOpaque(1))).toEqual([0x12]);
      expect(Array.from(reader.readFixedOpaque(2))).toEqual([0x34, 0x56]);
      expect(Array.from(reader.readFixedOpaque(4))).toEqual([0x78, 0x9a, 0xbc, 0xde]);
    });

    it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
      "rejects invalid length %s without consuming bytes",
      (length) => {
        const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78));

        expect(() => reader.readFixedOpaque(length)).toThrow(RangeError);
        expect(reader.readUint32()).toBe(0x12345678);
      },
    );

    it.each([
      { missing: "payload", end: 3 },
      { missing: "padding", end: 4 },
    ])("rejects $missing outside the supplied view", ({ end }) => {
      const input = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0, 0xff);
      const reader = new XdrReader(input.subarray(1, end));

      expect(() => reader.readFixedOpaque(3)).toThrow(RangeError);
    });

    it.each([
      { position: "first", bytes: [0x12, 1, 0, 0], word: 0x12010000 },
      { position: "middle", bytes: [0x12, 0, 1, 0], word: 0x12000100 },
      { position: "last", bytes: [0x12, 0, 0, 1], word: 0x12000001 },
    ])("rejects non-zero $position padding without consuming bytes", ({ bytes, word }) => {
      const reader = new XdrReader(Uint8Array.from(bytes));

      expect(() => reader.readFixedOpaque(1)).toThrow(RangeError);
      expect(reader.readUint32()).toBe(word);
    });
  });

  describe("readOpaque", () => {
    it("reads independently length-prefixed values", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 0,
        0, 0, 0, 3,
        0x12, 0x34, 0x56, 0,
      ));

      expect(Array.from(reader.readOpaque())).toEqual([]);
      expect(Array.from(reader.readOpaque())).toEqual([0x12, 0x34, 0x56]);
    });

    it("consumes only the length when the payload is truncated", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 5,
        0x12, 0x34, 0x56, 0x78,
      ));

      expect(() => reader.readOpaque()).toThrow(RangeError);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readString", () => {
    it("reads UTF-8 strings using byte lengths", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 0,
        0, 0, 0, 2,
        0xc3, 0xa9, 0, 0,
      ));

      expect(reader.readString()).toBe("");
      expect(reader.readString()).toBe("é");
    });

    it("consumes the malformed UTF-8 value before rejecting it", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 2,
        0xc3, 0x28, 0, 0,
        0x12, 0x34, 0x56, 0x78,
      ));

      expect(() => reader.readString()).toThrow(TypeError);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readEnum", () => {
    it("reads values as int32", () => {
      const reader = new XdrReader(Uint8Array.of(0xff, 0xff, 0xff, 0xff));

      expect(reader.readEnum()).toBe(-1);
    });
  });

  describe("readFixedArray", () => {
    it("collects callback results in order without reading a length prefix", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78));
      const readElement = vi.fn<() => string>()
        .mockReturnValueOnce("first")
        .mockReturnValueOnce("second");

      const values = reader.readFixedArray(2, readElement);

      expect(values).toEqual(["first", "second"]);
      expect(readElement.mock.calls).toEqual([[], []]);
      expect(reader.readUint32()).toBe(0x12345678);
    });

    it("reads an empty array without calling the callback", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78));
      const readElement = vi.fn<() => unknown>();

      const values = reader.readFixedArray(0, readElement);

      expect(values).toEqual([]);
      expect(readElement).not.toHaveBeenCalled();
      expect(reader.readUint32()).toBe(0x12345678);
    });

    it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
      "rejects invalid length %s before reading elements",
      (length) => {
        const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78));
        const readElement = vi.fn<() => unknown>();

        expect(() => reader.readFixedArray(length, readElement)).toThrow(RangeError);
        expect(readElement).not.toHaveBeenCalled();
        expect(reader.readUint32()).toBe(0x12345678);
      },
    );

    it("propagates callback errors without reading later elements", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 1,
        0x12, 0x34, 0x56, 0x78,
      ));
      const failure = new Error("element failed");
      const readElement = vi.fn(() => {
        reader.readUint32();
        throw failure;
      });

      expect(() => reader.readFixedArray(2, readElement)).toThrow(failure);
      expect(readElement).toHaveBeenCalledTimes(1);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readArray", () => {
    it("reads the element count before reading elements in order", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 2,
        0, 0, 0, 1,
        0, 0, 0, 2,
        0x12, 0x34, 0x56, 0x78,
      ));
      const readElement = vi.fn(() => reader.readUint32());

      const values = reader.readArray(readElement);

      expect(values).toEqual([1, 2]);
      expect(readElement.mock.calls).toEqual([[], []]);
      expect(reader.readUint32()).toBe(0x12345678);
    });

    it("reads an empty array without calling the callback", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 0,
        0x12, 0x34, 0x56, 0x78,
      ));
      const readElement = vi.fn<() => unknown>();

      const values = reader.readArray(readElement);

      expect(values).toEqual([]);
      expect(readElement).not.toHaveBeenCalled();
      expect(reader.readUint32()).toBe(0x12345678);
    });

    it("keeps the consumed count and elements when the callback fails", () => {
      const reader = new XdrReader(Uint8Array.of(
        0, 0, 0, 2,
        0, 0, 0, 1,
        0x12, 0x34, 0x56, 0x78,
      ));
      const failure = new Error("element failed");
      const readElement = vi.fn(() => {
        reader.readUint32();
        throw failure;
      });

      expect(() => reader.readArray(readElement)).toThrow(failure);
      expect(readElement).toHaveBeenCalledTimes(1);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readFloat", () => {
    it("reads sequential IEEE 754 values and preserves signed zero", () => {
      const reader = new XdrReader(Uint8Array.of(
        0x3f, 0xc0, 0, 0,
        0xc0, 0x20, 0, 0,
        0x80, 0, 0, 0,
      ));

      expect(reader.readFloat()).toBe(1.5);
      expect(reader.readFloat()).toBe(-2.5);
      expect(Object.is(reader.readFloat(), -0)).toBe(true);
    });

    it("rejects truncated values", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readFloat()).toThrow(RangeError);
    });
  });

  describe("readDouble", () => {
    it("reads sequential IEEE 754 values and preserves signed zero", () => {
      const reader = new XdrReader(Uint8Array.of(
        0x3f, 0xf8, 0, 0, 0, 0, 0, 0,
        0xc0, 0x04, 0, 0, 0, 0, 0, 0,
        0x80, 0, 0, 0, 0, 0, 0, 0,
        0x7f, 0xf0, 0, 0, 0, 0, 0, 0,
      ));

      expect(reader.readDouble()).toBe(1.5);
      expect(reader.readDouble()).toBe(-2.5);
      expect(Object.is(reader.readDouble(), -0)).toBe(true);
      expect(reader.readDouble()).toBe(Infinity);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78, 0, 0, 0));

      expect(() => reader.readDouble()).toThrow(RangeError);
      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("readVoid", () => {
    it("does not consume bytes", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34, 0x56, 0x78));

      reader.readVoid();

      expect(reader.readUint32()).toBe(0x12345678);
    });
  });

  describe("remaining", () => {
    it("counts unread bytes within the supplied bounds", () => {
      const reader = new XdrReader(new Uint8Array(16).subarray(4, 12));

      expect(reader.remaining).toBe(8);
      reader.readUint32();
      expect(reader.remaining).toBe(4);
      reader.readUint32();
      expect(reader.remaining).toBe(0);
    });
  });
});
