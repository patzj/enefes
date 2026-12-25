import { describe, expect, expectTypeOf, it } from "vitest";
import { RpcAuthFlavor, RpcAuthStatus, type RpcOpaqueAuth } from "../../../src/rpc/auth.js";
import {
  type RpcAcceptedReply,
  RpcAcceptStatus,
  type RpcRejectedReply,
  RpcRejectStatus,
  RpcReplyStatus,
  type RpcVersionRange,
  readRpcReplyBody,
  readRpcReplyMessage,
} from "../../../src/rpc/reply.js";
import { XdrReader } from "../../../src/xdr/reader.js";

const emptyVerifier = { flavor: RpcAuthFlavor.None, body: new Uint8Array() };

const messageHeader = [
  0x90, 0xab, 0xcd, 0xef,
  0, 0, 0, 1,
];

const acceptedPrefix = [
  0, 0, 0, 0,
  0, 0, 0, 0,
  0, 0, 0, 0,
];

const successBody = [
  ...acceptedPrefix,
  0, 0, 0, 0,
];

const paddedSuccessBody = [
  0, 0, 0, 0,
  0, 0, 0, 0,
  0, 0, 0, 3,
  0x12, 0x34, 0x56, 0,
  0, 0, 0, 0,
];

const programMismatchBody = [
  ...acceptedPrefix,
  0, 0, 0, 2,
  0, 0, 0, 2,
  0, 0, 0, 4,
];

const rpcMismatchBody = [
  0, 0, 0, 1,
  0, 0, 0, 0,
  0, 0, 0, 2,
  0, 0, 0, 3,
];

const authErrorBody = [
  0, 0, 0, 1,
  0, 0, 0, 1,
  0, 0, 0, 1,
];

describe("RPC reply types", () => {
  it("narrows verifier and payload fields by reply and result status", () => {
    for (const bytes of [successBody, programMismatchBody, rpcMismatchBody, authErrorBody]) {
      const reply = readRpcReplyBody(new XdrReader(Uint8Array.from(bytes)));

      if (reply.status === RpcReplyStatus.Accepted) {
        expectTypeOf(reply.verifier).toEqualTypeOf<RpcOpaqueAuth>();
        expectTypeOf(reply).not.toHaveProperty("rejectStatus");
        expectTypeOf(reply).not.toHaveProperty("authStatus");

        if (reply.acceptStatus === RpcAcceptStatus.ProgramMismatch) {
          expectTypeOf(reply.mismatch).toEqualTypeOf<RpcVersionRange>();
        } else {
          expectTypeOf(reply).not.toHaveProperty("mismatch");
        }
      } else {
        expectTypeOf(reply).not.toHaveProperty("verifier");
        expectTypeOf(reply).not.toHaveProperty("acceptStatus");

        if (reply.rejectStatus === RpcRejectStatus.RpcMismatch) {
          expectTypeOf(reply.mismatch).toEqualTypeOf<RpcVersionRange>();
          expectTypeOf(reply).not.toHaveProperty("authStatus");
        } else {
          expectTypeOf(reply.authStatus).toEqualTypeOf<number>();
          expectTypeOf(reply).not.toHaveProperty("mismatch");
        }
      }
    }
  });

  it("requires the payload for each mismatch or authentication error", () => {
    expectTypeOf<{
      status: RpcReplyStatus.Accepted;
      verifier: RpcOpaqueAuth;
      acceptStatus: RpcAcceptStatus.ProgramMismatch;
    }>().not.toExtend<RpcAcceptedReply>();

    expectTypeOf<{
      status: RpcReplyStatus.Denied;
      rejectStatus: RpcRejectStatus.RpcMismatch;
    }>().not.toExtend<RpcRejectedReply>();

    expectTypeOf<{
      status: RpcReplyStatus.Denied;
      rejectStatus: RpcRejectStatus.AuthError;
    }>().not.toExtend<RpcRejectedReply>();
  });

  it("rejects payloads on incompatible statuses in object literals", () => {
    expectTypeOf({
      status: RpcReplyStatus.Accepted,
      verifier: emptyVerifier,
      acceptStatus: RpcAcceptStatus.Success,
      // @ts-expect-error SUCCESS has no version mismatch payload.
      mismatch: { low: 2, high: 4 },
    } satisfies RpcAcceptedReply);

    expectTypeOf({
      status: RpcReplyStatus.Denied,
      rejectStatus: RpcRejectStatus.RpcMismatch,
      mismatch: { low: 2, high: 3 },
      // @ts-expect-error RPC_MISMATCH has no authentication status.
      authStatus: RpcAuthStatus.BadCredential,
    } satisfies RpcRejectedReply);

    expectTypeOf({
      status: RpcReplyStatus.Denied,
      rejectStatus: RpcRejectStatus.AuthError,
      authStatus: RpcAuthStatus.BadCredential,
      // @ts-expect-error AUTH_ERROR has no version mismatch payload.
      mismatch: { low: 2, high: 3 },
    } satisfies RpcRejectedReply);
  });
});

describe("readRpcReplyBody", () => {
  it("reads an accepted SUCCESS reply with void procedure results", () => {
    const reader = new XdrReader(Uint8Array.from(successBody));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Accepted,
      verifier: emptyVerifier,
      acceptStatus: RpcAcceptStatus.Success,
    });
    expect(() => reader.readUint32()).toThrow(RangeError);
  });

  it("reads a padded verifier before the accept status and procedure results", () => {
    const reader = new XdrReader(Uint8Array.from([
      ...paddedSuccessBody,
      0x90, 0xab, 0xcd, 0xef,
    ]));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Accepted,
      verifier: { flavor: RpcAuthFlavor.None, body: Uint8Array.of(0x12, 0x34, 0x56) },
      acceptStatus: RpcAcceptStatus.Success,
    });
    expect(reader.readUint32()).toBe(0x90abcdef);
  });

  it.each([
    { wireStatus: 1, acceptStatus: RpcAcceptStatus.ProgramUnavailable },
    { wireStatus: 3, acceptStatus: RpcAcceptStatus.ProcedureUnavailable },
    { wireStatus: 4, acceptStatus: RpcAcceptStatus.GarbageArguments },
    { wireStatus: 5, acceptStatus: RpcAcceptStatus.SystemError },
  ])("reads accepted failure status $acceptStatus with no extra fields", ({ wireStatus, acceptStatus }) => {
    const reader = new XdrReader(Uint8Array.from([
      ...acceptedPrefix,
      0, 0, 0, wireStatus,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Accepted,
      verifier: emptyVerifier,
      acceptStatus,
    });
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it("reads a program version mismatch range", () => {
    const reader = new XdrReader(Uint8Array.from([
      ...programMismatchBody,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Accepted,
      verifier: emptyVerifier,
      acceptStatus: RpcAcceptStatus.ProgramMismatch,
      mismatch: { low: 2, high: 4 },
    });
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it("reads an RPC version mismatch range without a verifier", () => {
    const reader = new XdrReader(Uint8Array.from([
      ...rpcMismatchBody,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Denied,
      rejectStatus: RpcRejectStatus.RpcMismatch,
      mismatch: { low: 2, high: 3 },
    });
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it.each([
    { name: "program", prefix: [...acceptedPrefix, 0, 0, 0, 2] },
    { name: "RPC", prefix: [0, 0, 0, 1, 0, 0, 0, 0] },
  ])("reads unsigned $name mismatch boundaries", ({ prefix }) => {
    const reader = new XdrReader(Uint8Array.from([
      ...prefix,
      0, 0, 0, 0,
      0xff, 0xff, 0xff, 0xff,
    ]));
    const body = readRpcReplyBody(reader);

    expect("mismatch" in body && body.mismatch).toEqual({ low: 0, high: 0xffffffff });
  });

  it.each([
    { wireStatus: 0, authStatus: RpcAuthStatus.Ok },
    { wireStatus: 1, authStatus: RpcAuthStatus.BadCredential },
    { wireStatus: 2, authStatus: RpcAuthStatus.RejectedCredential },
    { wireStatus: 3, authStatus: RpcAuthStatus.BadVerifier },
    { wireStatus: 4, authStatus: RpcAuthStatus.RejectedVerifier },
    { wireStatus: 5, authStatus: RpcAuthStatus.TooWeak },
    { wireStatus: 6, authStatus: RpcAuthStatus.InvalidResponse },
    { wireStatus: 7, authStatus: RpcAuthStatus.Failed },
  ])("reads authentication rejection status $authStatus", ({ wireStatus, authStatus }) => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, 1,
      0, 0, 0, 1,
      0, 0, 0, wireStatus,
      0x12, 0x34, 0x56, 0x78,
    ));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Denied,
      rejectStatus: RpcRejectStatus.AuthError,
      authStatus,
    });
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it.each([
    { bytes: [0, 0, 0, 8], authStatus: 8 },
    { bytes: [0, 0, 0, 9], authStatus: 9 },
    { bytes: [0, 0, 0, 10], authStatus: 10 },
    { bytes: [0, 0, 0, 11], authStatus: 11 },
    { bytes: [0, 0, 0, 12], authStatus: 12 },
    { bytes: [0, 0, 0, 13], authStatus: 13 },
    { bytes: [0, 0, 0, 14], authStatus: 14 },
    { bytes: [0, 0, 0, 99], authStatus: 99 },
    { bytes: [0xff, 0xff, 0xff, 0xff], authStatus: -1 },
  ])("preserves unknown authentication status $authStatus", ({ bytes, authStatus }) => {
    const reader = new XdrReader(Uint8Array.from([
      0, 0, 0, 1,
      0, 0, 0, 1,
      ...bytes,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(readRpcReplyBody(reader)).toEqual({
      status: RpcReplyStatus.Denied,
      rejectStatus: RpcRejectStatus.AuthError,
      authStatus,
    });
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it.each([
    { name: "reply", bytes: [0, 0, 0, 2] },
    { name: "negative reply", bytes: [0xff, 0xff, 0xff, 0xff] },
    { name: "accept", bytes: [...acceptedPrefix, 0, 0, 0, 6] },
    { name: "negative accept", bytes: [...acceptedPrefix, 0xff, 0xff, 0xff, 0xff] },
    { name: "reject", bytes: [0, 0, 0, 1, 0, 0, 0, 2] },
    { name: "negative reject", bytes: [0, 0, 0, 1, 0xff, 0xff, 0xff, 0xff] },
  ])("rejects an unsupported $name discriminator", ({ bytes }) => {
    const reader = new XdrReader(Uint8Array.from(bytes));

    expect(() => readRpcReplyBody(reader)).toThrow(RangeError);
  });

  it("rejects an unsupported verifier flavor", () => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, 0,
      0, 0, 0, 6,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ));

    expect(() => readRpcReplyBody(reader)).toThrow("RPC auth flavor unsupported");
  });

  it("rejects an oversized verifier before reading its body", () => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 1, 0x91,
    ));

    expect(() => readRpcReplyBody(reader)).toThrow("RPC auth body too large");
  });

  it("rejects nonzero verifier padding", () => {
    const reader = new XdrReader(Uint8Array.of(
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 3,
      0x12, 0x34, 0x56, 1,
      0, 0, 0, 0,
    ));

    expect(() => readRpcReplyBody(reader)).toThrow(RangeError);
  });
});

describe("readRpcReplyMessage", () => {
  it("preserves XID and leaves procedure status and results for the caller", () => {
    const reader = new XdrReader(Uint8Array.from([
      ...messageHeader,
      ...successBody,
      0, 0, 0, 13,
      0x12, 0x34, 0x56, 0x78,
    ]));

    expect(readRpcReplyMessage(reader)).toEqual({
      xid: 0x90abcdef,
      body: {
        status: RpcReplyStatus.Accepted,
        verifier: emptyVerifier,
        acceptStatus: RpcAcceptStatus.Success,
      },
    });
    // An RPC SUCCESS may still carry a procedure-level failure status.
    expect(reader.readUint32()).toBe(13);
    expect(reader.readUint32()).toBe(0x12345678);
  });

  it.each([
    { bytes: [0, 0, 0, 0], xid: 0 },
    { bytes: [0xff, 0xff, 0xff, 0xff], xid: 0xffffffff },
  ])("preserves unsigned XID $xid on a denied reply", ({ bytes, xid }) => {
    const reader = new XdrReader(Uint8Array.from([
      ...bytes,
      0, 0, 0, 1,
      ...authErrorBody,
    ]));

    expect(readRpcReplyMessage(reader)).toEqual({
      xid,
      body: {
        status: RpcReplyStatus.Denied,
        rejectStatus: RpcRejectStatus.AuthError,
        authStatus: RpcAuthStatus.BadCredential,
      },
    });
  });

  it.each([
    [0, 0, 0, 0],
    [0, 0, 0, 2],
    [0xff, 0xff, 0xff, 0xff],
  ])("rejects a CALL or unknown message discriminator: %j", (...bytes) => {
    const reader = new XdrReader(Uint8Array.from([
      0x12, 0x34, 0x56, 0x78,
      ...bytes,
    ]));

    expect(() => readRpcReplyMessage(reader)).toThrow("RPC message type must be REPLY");
  });

  it.each([
    { name: "empty verifier SUCCESS", body: successBody },
    { name: "padded verifier SUCCESS", body: paddedSuccessBody },
    { name: "program mismatch", body: programMismatchBody },
    { name: "RPC mismatch", body: rpcMismatchBody },
    { name: "authentication error", body: authErrorBody },
  ])("rejects every truncated prefix of a $name message", ({ body }) => {
    const bytes = Uint8Array.from([...messageHeader, ...body]);

    for (let end = 0; end < bytes.length; end += 1) {
      const reader = new XdrReader(bytes.subarray(0, end));

      expect(() => readRpcReplyMessage(reader)).toThrow(RangeError);
    }
  });
});
