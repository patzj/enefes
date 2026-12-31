import { describe, expect, it } from "vitest";
import { RpcAuthFlavor } from "../../../src/rpc/auth.js";
import {
  type RpcCallBody,
  type RpcCallMessage,
  writeRpcCallBody,
  writeRpcCallMessage,
} from "../../../src/rpc/call.js";
import { XdrWriter } from "../../../src/xdr/writer.js";

const body: RpcCallBody = {
  program: 0x90abcdef,
  version: 0x01020304,
  procedure: 0x05060708,
  credential: {
    flavor: RpcAuthFlavor.None,
    body: Uint8Array.of(0x12),
  },
  verifier: {
    flavor: RpcAuthFlavor.None,
    body: Uint8Array.of(0x34, 0x56),
  },
};

const message: RpcCallMessage = {
  xid: 0x12345678,
  body,
};

const expectedBodyBytes = [
  0, 0, 0, 2,
  0x90, 0xab, 0xcd, 0xef,
  0x01, 0x02, 0x03, 0x04,
  0x05, 0x06, 0x07, 0x08,
  0, 0, 0, 0,
  0, 0, 0, 1,
  0x12, 0, 0, 0,
  0, 0, 0, 0,
  0, 0, 0, 2,
  0x34, 0x56, 0, 0,
];

describe("writeRpcCallBody", () => {
  it("writes the RPC version, call fields, credential, and verifier in order", () => {
    const writer = new XdrWriter(40);

    writeRpcCallBody(writer, body);

    expect(Array.from(writer.bytes())).toEqual(expectedBodyBytes);
  });
});

describe("writeRpcCallMessage", () => {
  it("writes the XID and CALL discriminator before the body", () => {
    const writer = new XdrWriter(48);

    writeRpcCallMessage(writer, message);

    expect(Array.from(writer.bytes())).toEqual([
      0x12, 0x34, 0x56, 0x78,
      0, 0, 0, 0,
      ...expectedBodyBytes,
    ]);
  });
});
