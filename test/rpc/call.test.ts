import { describe, expect, it } from "vitest";
import { writeRpcCallHeader } from "../../src/rpc/call";
import XdrWriter from "../../src/xdr/writer";

describe("writeRpcCallHeader", () => {
  const header = {
    xid: 0x12345678,
    program: 0x90abcdef,
    version: 0x01020304,
    procedure: 0x05060708,
  };

  const expectedBytes = [
    0x12, 0x34, 0x56, 0x78,
    0, 0, 0, 0,
    0, 0, 0, 2,
    0x90, 0xab, 0xcd, 0xef,
    0x01, 0x02, 0x03, 0x04,
    0x05, 0x06, 0x07, 0x08,
  ];

  it("writes all six fields in order in an exact 24-byte buffer", () => {
    const writer = new XdrWriter(24);

    writeRpcCallHeader(writer, header);

    expect(Array.from(writer.bytes())).toEqual(expectedBytes);
  });

  it("appends the header after existing bytes", () => {
    const writer = new XdrWriter(28);
    writer.writeUint32(0xdeadbeef);

    writeRpcCallHeader(writer, header);

    expect(Array.from(writer.bytes())).toEqual([
      0xde, 0xad, 0xbe, 0xef,
      ...expectedBytes,
    ]);
  });

  // Offsets include the fixed CALL and RPC-version fields after XID.
  describe.each([
    ["xid", 0],
    ["program", 12],
    ["version", 16],
    ["procedure", 20],
  ] as const)("%s", (field, offset) => {
    // Pair uint32 limits with literal big-endian bytes.
    it.each([
      [0, [0, 0, 0, 0]],
      [0xffffffff, [0xff, 0xff, 0xff, 0xff]],
    ] as const)("accepts the uint32 boundary %i", (value, bytes) => {
      const writer = new XdrWriter(24);
      const expected = expectedBytes.slice();
      expected.splice(offset, 4, ...bytes);

      writeRpcCallHeader(writer, { ...header, [field]: value });

      expect(Array.from(writer.bytes())).toEqual(expected);
    });

    it.each([-1, 0x100000000, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
      "rejects invalid uint32 value %s",
      (value) => {
        const writer = new XdrWriter(24);

        expect(() =>
          writeRpcCallHeader(writer, {
            ...header,
            [field]: value,
          }),
        ).toThrow(RangeError);
      },
    );
  });

  it("rejects a 23-byte buffer", () => {
    const writer = new XdrWriter(23);

    expect(() => writeRpcCallHeader(writer, header)).toThrow(
      new RangeError("XDR buffer not writable"),
    );
    expect(Array.from(writer.bytes())).toEqual(expectedBytes.slice(0, 20));
  });
});
