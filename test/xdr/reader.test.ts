import { describe, expect, it, vi } from "vitest";
import { XdrReader } from "../../src/xdr/reader";

describe("XdrReader", () => {
  describe("readUint32", () => {
    it("reads values in big-endian order", () => {
      const reader = new XdrReader(
        Uint8Array.of(0x12, 0x34, 0x56, 0x78, 0xff, 0xff, 0xff, 0xff),
      );

      expect(reader.readUint32()).toBe(0x12345678);
      expect(reader.readUint32()).toBe(0xffffffff);
    });

    it("respects the offset and bounds of the supplied view", () => {
      const input = Uint8Array.of(
        0xff,
        0x12,
        0x34,
        0x56,
        0x78,
        0xff,
        0xff,
        0xff,
        0xff,
      );
      const reader = new XdrReader(input.subarray(1, 5));

      expect(reader.readUint32()).toBe(0x12345678);
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readUint32()).toThrow("XDR data not readable");
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });
  });

  describe("readUint64", () => {
    it("reads boundary values in big-endian order", () => {
      const reader = new XdrReader(
        Uint8Array.of(
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
        ),
      );

      expect(reader.readUint64()).toBe(0n);
      expect(reader.readUint64()).toBe(0xffffffffffffffffn);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 0));

      expect(() => reader.readUint64()).toThrow("XDR data not readable");
      expect(() => reader.readUint64()).toThrow("XDR data not readable");
    });
  });

  describe("readInt64", () => {
    it("reads signed boundary values", () => {
      const reader = new XdrReader(
        Uint8Array.of(
          0x80,
          0,
          0,
          0,
          0,
          0,
          0,
          0,
          0x7f,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
          0xff,
        ),
      );

      expect(reader.readInt64()).toBe(-0x8000000000000000n);
      expect(reader.readInt64()).toBe(0x7fffffffffffffffn);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 0));

      expect(() => reader.readInt64()).toThrow("XDR data not readable");
      expect(() => reader.readInt64()).toThrow("XDR data not readable");
    });
  });

  describe("readInt32", () => {
    it("reads signed boundary values", () => {
      const reader = new XdrReader(
        Uint8Array.of(0x80, 0, 0, 0, 0x7f, 0xff, 0xff, 0xff),
      );

      expect(reader.readInt32()).toBe(-0x80000000);
      expect(reader.readInt32()).toBe(0x7fffffff);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readInt32()).toThrow("XDR data not readable");
      expect(() => reader.readInt32()).toThrow("XDR data not readable");
    });
  });

  describe("readBool", () => {
    it("reads canonical false and true values", () => {
      const reader = new XdrReader(
        Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 1),
      );

      expect(reader.readBool()).toBe(false);
      expect(reader.readBool()).toBe(true);
    });

    it("rejects non-canonical values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 2));

      expect(() => reader.readBool()).toThrow("XDR bool must be zero or one");
      expect(() => reader.readBool()).toThrow("XDR bool must be zero or one");
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readBool()).toThrow("XDR data not readable");
      expect(() => reader.readBool()).toThrow("XDR data not readable");
    });
  });

  describe("readFixedOpaque", () => {
    it("reads padded bytes as an independent copy", () => {
      const input = Uint8Array.of(0x12, 0x34, 0x56, 0);
      const value = new XdrReader(input).readFixedOpaque(3);
      value[0] = 0xff;

      expect(Array.from(value)).toEqual([0xff, 0x34, 0x56]);
      expect(input[0]).toBe(0x12);
    });

    it("reads from the offset of the supplied view", () => {
      const input = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0, 0xff);
      const reader = new XdrReader(input.subarray(1, 5));

      expect(Array.from(reader.readFixedOpaque(3))).toEqual([
        0x12,
        0x34,
        0x56,
      ]);
    });

    it("reads empty and sequential values", () => {
      const reader = new XdrReader(
        Uint8Array.of(0x12, 0, 0, 0, 0x34, 0x56, 0, 0),
      );

      expect(Array.from(reader.readFixedOpaque(0))).toEqual([]);
      expect(Array.from(reader.readFixedOpaque(1))).toEqual([0x12]);
      expect(Array.from(reader.readFixedOpaque(2))).toEqual([0x34, 0x56]);
    });

    it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
      "rejects invalid length %s",
      (length) => {
        const reader = new XdrReader(new Uint8Array());

        expect(() => reader.readFixedOpaque(length)).toThrow(
          "XDR length out of range",
        );
      },
    );

    it("rejects truncated data", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 0x34));

      expect(() => reader.readFixedOpaque(3)).toThrow("XDR data not readable");
    });

    it("does not read payload or padding outside the supplied view", () => {
      const input = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0, 0xff);

      expect(() =>
        new XdrReader(input.subarray(1, 3)).readFixedOpaque(3),
      ).toThrow("XDR data not readable");
      expect(() =>
        new XdrReader(input.subarray(1, 2)).readFixedOpaque(1),
      ).toThrow("XDR data not readable");
    });

    it("rejects non-zero padding", () => {
      const reader = new XdrReader(Uint8Array.of(0x12, 1, 0, 0));

      expect(() => reader.readFixedOpaque(1)).toThrow(
        "XDR padding must be zero",
      );
    });
  });

  describe("readOpaque", () => {
    it("reads independently length-prefixed values", () => {
      const reader = new XdrReader(
        Uint8Array.of(
          0,
          0,
          0,
          0,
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
        ),
      );

      expect(Array.from(reader.readOpaque())).toEqual([]);
      expect(Array.from(reader.readOpaque())).toEqual([0x12]);
      expect(Array.from(reader.readOpaque())).toEqual([0x34, 0x56]);
    });

    it("preserves a consumed length when the payload is malformed", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 3, 0x12));

      expect(() => reader.readOpaque()).toThrow("XDR data not readable");
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });

    it("does not read a payload outside the supplied view", () => {
      const input = Uint8Array.of(0xff, 0, 0, 0, 1, 0x12, 0, 0, 0);
      const reader = new XdrReader(input.subarray(1, 5));

      expect(() => reader.readOpaque()).toThrow("XDR data not readable");
    });
  });

  describe("readString", () => {
    it("reads UTF-8 strings using byte lengths", () => {
      const reader = new XdrReader(
        Uint8Array.of(
          0,
          0,
          0,
          2,
          0xc3,
          0xa9,
          0,
          0,
          0,
          0,
          0,
          0,
        ),
      );

      expect(reader.readString()).toBe("é");
      expect(reader.readString()).toBe("");
    });

    it("preserves a consumed value when UTF-8 is malformed", () => {
      const reader = new XdrReader(
        Uint8Array.of(0, 0, 0, 2, 0xc3, 0x28, 0, 0),
      );

      expect(() => reader.readString()).toThrow(TypeError);
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });
  });

  describe("readEnum", () => {
    it("reads values as int32", () => {
      const reader = new XdrReader(Uint8Array.of(0xff, 0xff, 0xff, 0xff));

      expect(reader.readEnum()).toBe(-1);
    });
  });

  describe("readFixedArray", () => {
    it("reads elements in order without a length prefix", () => {
      const reader = new XdrReader(
        Uint8Array.of(0x12, 0x34, 0x56, 0x78, 0xff, 0xff, 0xff, 0xff),
      );
      const readElement = vi.fn(() => reader.readInt32());

      expect(reader.readFixedArray(2, readElement)).toEqual([0x12345678, -1]);
      expect(readElement).toHaveBeenCalledTimes(2);
    });

    it("reads an empty array without calling the element reader", () => {
      const reader = new XdrReader(new Uint8Array());
      const readElement = vi.fn(() => reader.readInt32());

      expect(reader.readFixedArray(0, readElement)).toEqual([]);
      expect(readElement).not.toHaveBeenCalled();
    });

    it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
      "rejects invalid length %s before reading elements",
      (length) => {
        const reader = new XdrReader(Uint8Array.of(0, 0, 0, 1));
        const readElement = vi.fn(() => reader.readUint32());

        expect(() => reader.readFixedArray(length, readElement)).toThrow(
          "XDR length out of range",
        );
        expect(readElement).not.toHaveBeenCalled();
        expect(reader.readUint32()).toBe(1);
      },
    );
  });

  describe("readArray", () => {
    it("reads the element count followed by elements", () => {
      const reader = new XdrReader(
        Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2),
      );

      expect(reader.readArray(() => reader.readUint32())).toEqual([1, 2]);
    });

    it("reads an empty array without calling the element reader", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 0));
      const readElement = vi.fn(() => reader.readUint32());

      expect(reader.readArray(readElement)).toEqual([]);
      expect(readElement).not.toHaveBeenCalled();
    });

    it("preserves consumed elements when input is truncated", () => {
      const reader = new XdrReader(
        Uint8Array.of(0, 0, 0, 2, 0, 0, 0, 1),
      );

      expect(() => reader.readArray(() => reader.readUint32())).toThrow(
        "XDR data not readable",
      );
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });

    it("propagates element callback errors after consumption", () => {
      const reader = new XdrReader(
        Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 1),
      );
      const failure = new Error("element failed");

      expect(() =>
        reader.readArray(() => {
          reader.readUint32();
          throw failure;
        }),
      ).toThrow(failure);
      expect(() => reader.readUint32()).toThrow("XDR data not readable");
    });
  });

  describe("readFloat", () => {
    it("reads big-endian values and preserves signed zero", () => {
      const reader = new XdrReader(
        Uint8Array.of(0x3f, 0xc0, 0, 0, 0x80, 0, 0, 0),
      );

      expect(reader.readFloat()).toBe(1.5);
      expect(Object.is(reader.readFloat(), -0)).toBe(true);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0));

      expect(() => reader.readFloat()).toThrow("XDR data not readable");
      expect(() => reader.readFloat()).toThrow("XDR data not readable");
    });
  });

  describe("readDouble", () => {
    it("reads big-endian and special numeric values", () => {
      const reader = new XdrReader(
        Uint8Array.of(
          0xc0,
          0x04,
          0,
          0,
          0,
          0,
          0,
          0,
          0x7f,
          0xf0,
          0,
          0,
          0,
          0,
          0,
          0,
        ),
      );

      expect(reader.readDouble()).toBe(-2.5);
      expect(reader.readDouble()).toBe(Infinity);
    });

    it("rejects truncated values without consuming them", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 0));

      expect(() => reader.readDouble()).toThrow("XDR data not readable");
      expect(() => reader.readDouble()).toThrow("XDR data not readable");
    });
  });

  describe("readVoid", () => {
    it("does not consume bytes", () => {
      const reader = new XdrReader(Uint8Array.of(0, 0, 0, 1));

      reader.readVoid();

      expect(reader.readUint32()).toBe(1);
    });
  });
});
