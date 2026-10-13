import { describe, expect, it } from "vitest";
import { RpcAuthFlavor, writeRpcOpaqueAuth } from "../../src/rpc/auth";
import XdrWriter from "../../src/xdr/writer";

describe("writeRpcOpaqueAuth", () => {
  it("writes the flavor followed by the opaque body", () => {
    const writer = new XdrWriter(12);

    writeRpcOpaqueAuth(writer, {
      flavor: RpcAuthFlavor.None,
      body: Uint8Array.of(0x12, 0x34, 0x56),
    });

    expect(Array.from(writer.bytes())).toEqual([
      0, 0, 0, 0,
      0, 0, 0, 3,
      0x12, 0x34, 0x56, 0,
    ]);
  });

  it("accepts a 400-byte body", () => {
    const writer = new XdrWriter(408);
    const body = new Uint8Array(400).fill(0xab);

    writeRpcOpaqueAuth(writer, { flavor: RpcAuthFlavor.None, body });

    expect(writer.bytes()).toHaveLength(408);
  });

  it("rejects a 401-byte body before writing any auth bytes", () => {
    const writer = new XdrWriter(416);
    writer.writeUint32(0x12345678);

    expect(() =>
      writeRpcOpaqueAuth(writer, {
        flavor: RpcAuthFlavor.None,
        body: new Uint8Array(401),
      }),
    ).toThrow(RangeError);
    expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
  });
});
