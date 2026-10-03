import { describe, expect, it } from "vitest";
import { RpcAuthFlavor, writeRpcOpaqueAuth } from "../../src/rpc/auth";
import XdrWriter from "../../src/xdr/writer";

describe("writeRpcOpaqueAuth", () => {
  it("writes the none flavor and a zero length for an empty body", () => {
    const writer = new XdrWriter(8);

    writeRpcOpaqueAuth(writer, {
      flavor: RpcAuthFlavor.None,
      body: new Uint8Array(),
    });

    expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  // Pair lengths with padded bytes to cover all four alignment cases.
  it.each([
    [1, [0x12, 0, 0, 0]],
    [2, [0x12, 0x34, 0, 0]],
    [3, [0x12, 0x34, 0x56, 0]],
    [4, [0x12, 0x34, 0x56, 0x78]],
  ] as const)(
    "writes the flavor, length, and padded body for %i bytes",
    (length, paddedBody) => {
      const writer = new XdrWriter(12);
      const body = Uint8Array.of(0x12, 0x34, 0x56, 0x78).subarray(0, length);

      writeRpcOpaqueAuth(writer, { flavor: RpcAuthFlavor.None, body });

      expect(Array.from(writer.bytes())).toEqual([
        0, 0, 0, 0,
        0, 0, 0, length,
        ...paddedBody,
      ]);
    },
  );

  it("writes only the selected bytes of a body subarray", () => {
    const writer = new XdrWriter(12);
    const body = Uint8Array.of(0xff, 0x12, 0x34, 0x56, 0xff).subarray(1, 4);

    writeRpcOpaqueAuth(writer, { flavor: RpcAuthFlavor.None, body });

    expect(Array.from(writer.bytes())).toEqual([
      0, 0, 0, 0,
      0, 0, 0, 3,
      0x12, 0x34, 0x56, 0,
    ]);
  });

  it("appends consecutive auth values", () => {
    const writer = new XdrWriter(24);

    writeRpcOpaqueAuth(writer, {
      flavor: RpcAuthFlavor.None,
      body: Uint8Array.of(0x12),
    });
    writeRpcOpaqueAuth(writer, {
      flavor: RpcAuthFlavor.None,
      body: Uint8Array.of(0x34, 0x56),
    });

    expect(Array.from(writer.bytes())).toEqual([
      0, 0, 0, 0,
      0, 0, 0, 1,
      0x12, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 2,
      0x34, 0x56, 0, 0,
    ]);
  });

  it("accepts a 400-byte body", () => {
    const writer = new XdrWriter(408);
    const body = new Uint8Array(400).fill(0xab);

    writeRpcOpaqueAuth(writer, { flavor: RpcAuthFlavor.None, body });

    expect(Array.from(writer.bytes())).toEqual([
      0, 0, 0, 0,
      0, 0, 1, 0x90,
      ...Array<number>(400).fill(0xab),
    ]);
  });

  it("rejects a 401-byte body before writing any auth bytes", () => {
    const writer = new XdrWriter(1024);
    writer.writeUint32(0x12345678);

    expect(() =>
      writeRpcOpaqueAuth(writer, {
        flavor: RpcAuthFlavor.None,
        body: new Uint8Array(401),
      }),
    ).toThrow(new RangeError("RPC auth body too large"));
    expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
  });

  it("propagates insufficient writer capacity errors", () => {
    const writer = new XdrWriter(11);

    expect(() =>
      writeRpcOpaqueAuth(writer, {
        flavor: RpcAuthFlavor.None,
        body: Uint8Array.of(0x12),
      }),
    ).toThrow(new RangeError("XDR buffer not writable"));
    expect(Array.from(writer.bytes())).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
  });
});
