import { describe, expect, it } from "vitest";
import { writeRpcCallHeader } from "../../src/rpc/call";
import XdrWriter from "../../src/xdr/writer";

describe("writeRpcCallHeader", () => {
  it("writes only the caller-provided XID as the first big-endian uint32", () => {
    const writer = new XdrWriter(4);

    writeRpcCallHeader(writer, {
      xid: 0x12345678,
      program: 100003,
      version: 3,
      procedure: 1,
    });

    expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
  });
});
