import { describe, expect, it } from "vitest";
import {
  authSys,
  RpcAuthFlavor,
  readRpcOpaqueAuth,
  writeRpcOpaqueAuth,
} from "../../../src/rpc/auth.js";
import { XdrReader } from "../../../src/xdr/reader.js";
import XdrWriter from "../../../src/xdr/writer.js";

describe("readRpcOpaqueAuth", () => {
  it("reads an empty body", () => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, 0,
      0, 0, 0, 0,
    ));

    expect(readRpcOpaqueAuth(reader)).toEqual({
      flavor: RpcAuthFlavor.None,
      body: new Uint8Array(),
    });
  });

  it.each([
    { length: 1, bytes: [0x12, 0, 0, 0], body: [0x12] },
    { length: 2, bytes: [0x12, 0x34, 0, 0], body: [0x12, 0x34] },
    { length: 3, bytes: [0x12, 0x34, 0x56, 0], body: [0x12, 0x34, 0x56] },
    { length: 4, bytes: [0x12, 0x34, 0x56, 0x78], body: [0x12, 0x34, 0x56, 0x78] },
  ])("reads a $length-byte body and its padding", ({ length, bytes, body }) => {
    const reader = new XdrReader(Uint8Array.from([
      0, 0, 0, 0,
      0, 0, 0, length,
      ...bytes,
      0x90, 0xab, 0xcd, 0xef,
    ]));

    expect(readRpcOpaqueAuth(reader)).toEqual({
      flavor: RpcAuthFlavor.None,
      body: Uint8Array.from(body),
    });
    expect(reader.readUint32()).toBe(0x90abcdef);
  });

  it.each([
    { bytes: [0, 0, 0, 3], flavor: 3 },
    { bytes: [0, 0, 0, 6], flavor: 6 },
    { bytes: [0, 0, 0x12, 0x34], flavor: 0x1234 },
    { bytes: [0xff, 0xff, 0xff, 0xff], flavor: -1 },
  ])("rejects unsupported flavor $flavor before reading the length", ({ bytes }) => {
    const reader = new XdrReader(Uint8Array.from([
      ...bytes,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(() => readRpcOpaqueAuth(reader)).toThrow("RPC auth flavor unsupported");
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it("accepts a 400-byte body", () => {
    const body = new Uint8Array(400).fill(0xab);
    const reader = new XdrReader(Uint8Array.from([
      0, 0, 0, 0,
      0, 0, 1, 0x90,
      ...body,
    ]));

    expect(readRpcOpaqueAuth(reader)).toEqual({ flavor: 0, body });
  });

  it.each([
    [0, 0, 1, 0x91],
    [0xff, 0xff, 0xff, 0xff],
  ])("rejects an oversized length before reading the body: %j", (...length) => {
    const reader = new XdrReader(Uint8Array.from([
      0, 0, 0, 0,
      ...length,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(() => readRpcOpaqueAuth(reader)).toThrow("RPC auth body too large");
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it("rejects every truncated prefix of a padded auth value", () => {
    const bytes = Uint8Array.of(
      0, 0, 0, 0,
      0, 0, 0, 3,
      0x12, 0x34, 0x56, 0,
    );

    for (let end = 0; end < bytes.length; end += 1) {
      const reader = new XdrReader(bytes.subarray(0, end));

      expect(() => readRpcOpaqueAuth(reader)).toThrow(RangeError);
    }
  });

  it.each([
    [0x12, 1, 0, 0],
    [0x12, 0, 1, 0],
    [0x12, 0, 0, 1],
  ])("rejects nonzero padding: %j", (...bytes) => {
    const reader = new XdrReader(Uint8Array.from([
      0, 0, 0, 0,
      0, 0, 0, 1,
      ...bytes,
    ]));

    expect(() => readRpcOpaqueAuth(reader)).toThrow(RangeError);
  });
});

describe("readRpcOpaqueAuth flavors", () => {
  it.each([RpcAuthFlavor.Sys, RpcAuthFlavor.Short])("reads flavor %i", (flavor) => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, flavor,
      0, 0, 0, 0,
    ));

    expect(readRpcOpaqueAuth(reader)).toEqual({ flavor, body: new Uint8Array() });
  });
});

describe("writeRpcOpaqueAuth", () => {
  it.each([3, 6, 0x1234, -1])("rejects unsupported flavor %i before writing any auth bytes", (flavor) => {
    const writer = new XdrWriter(12);
    writer.writeUint32(0x12345678);

    expect(() => writeRpcOpaqueAuth(writer, {
      flavor: flavor as RpcAuthFlavor,
      body: new Uint8Array(),
    })).toThrow("RPC auth flavor unsupported");
    expect(Array.from(writer.bytes())).toEqual([0x12, 0x34, 0x56, 0x78]);
  });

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

describe("authSys", () => {
  it("encodes stamp, machine name, uid, gid, and gids", () => {
    const auth = authSys({
      uid: 1000,
      gid: 100,
      gids: [4, 27],
      machineName: "edge",
      stamp: 0x12345678,
    });

    expect(auth.flavor).toBe(RpcAuthFlavor.Sys);
    expect(Array.from(auth.body)).toEqual([
      0x12, 0x34, 0x56, 0x78,
      0, 0, 0, 4,
      0x65, 0x64, 0x67, 0x65,
      0, 0, 0x03, 0xe8,
      0, 0, 0, 100,
      0, 0, 0, 2,
      0, 0, 0, 4,
      0, 0, 0, 27,
    ]);
  });

  it("defaults to an empty machine name, no gids, and a zero stamp", () => {
    expect(Array.from(authSys({ uid: 0, gid: 0 }).body)).toEqual(new Array(20).fill(0));
  });

  it("rejects more than 16 gids", () => {
    expect(() => authSys({ uid: 0, gid: 0, gids: new Array(17).fill(0) }))
      .toThrow("AUTH_SYS gids too many");
  });

  it("rejects a machine name over 255 bytes", () => {
    expect(() => authSys({ uid: 0, gid: 0, machineName: "a".repeat(256) }))
      .toThrow("AUTH_SYS machine name too long");
  });
});
