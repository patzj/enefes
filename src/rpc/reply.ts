import type { XdrReader } from "../xdr/reader.js";
import { type RpcOpaqueAuth, readRpcOpaqueAuth } from "./auth.js";
import { RpcMessageType } from "./common.js";

export enum RpcReplyStatus {
  Accepted = 0,
  Denied = 1,
}

export enum RpcAcceptStatus {
  Success = 0,
  ProgramUnavailable = 1,
  ProgramMismatch = 2,
  ProcedureUnavailable = 3,
  GarbageArguments = 4,
  SystemError = 5,
}

export enum RpcRejectStatus {
  RpcMismatch = 0,
  AuthError = 1,
}

export type RpcVersionRange = {
  low: number;
  high: number;
};

type RpcAcceptedResult = {
  acceptStatus: Exclude<RpcAcceptStatus, RpcAcceptStatus.ProgramMismatch>;
};

type RpcAcceptedMismatch = {
  acceptStatus: RpcAcceptStatus.ProgramMismatch;
  mismatch: RpcVersionRange;
};

export type RpcAcceptedReply = {
  status: RpcReplyStatus.Accepted;
  verifier: RpcOpaqueAuth;
} & (RpcAcceptedResult | RpcAcceptedMismatch);

type RpcRejectedMismatch = {
  rejectStatus: RpcRejectStatus.RpcMismatch;
  mismatch: RpcVersionRange;
};

type RpcRejectedAuthError = {
  rejectStatus: RpcRejectStatus.AuthError;
  authStatus: number;
};

export type RpcRejectedReply = {
  status: RpcReplyStatus.Denied;
} & (RpcRejectedMismatch | RpcRejectedAuthError);

export type RpcReplyBody = RpcAcceptedReply | RpcRejectedReply;

export type RpcReplyMessage = {
  xid: number;
  body: RpcReplyBody;
};

/**
 * Reads RPC reply fields, leaving procedure results for the caller on success.
 *
 * @param reader - Reader positioned at the reply body.
 * @returns The reply status and its associated fields.
 * @throws RangeError if a status or authentication flavor is unsupported,
 * the verifier exceeds 400 bytes, padding is nonzero, or data is incomplete.
 */
export function readRpcReplyBody(reader: XdrReader): RpcReplyBody {
  const status = reader.readEnum();

  switch (status) {
    case RpcReplyStatus.Accepted: {
      const verifier = readRpcOpaqueAuth(reader);
      const acceptStatus = reader.readEnum();

      switch (acceptStatus) {
        case RpcAcceptStatus.Success:
        case RpcAcceptStatus.ProgramUnavailable:
        case RpcAcceptStatus.ProcedureUnavailable:
        case RpcAcceptStatus.GarbageArguments:
        case RpcAcceptStatus.SystemError:
          return { status, verifier, acceptStatus };
        case RpcAcceptStatus.ProgramMismatch:
          return {
            status,
            verifier,
            acceptStatus,
            mismatch: { low: reader.readUint32(), high: reader.readUint32() },
          };
        default:
          throw new RangeError("RPC accept status unsupported");
      }
    }
    case RpcReplyStatus.Denied: {
      const rejectStatus = reader.readEnum();

      switch (rejectStatus) {
        case RpcRejectStatus.RpcMismatch:
          return {
            status,
            rejectStatus,
            mismatch: { low: reader.readUint32(), high: reader.readUint32() },
          };
        case RpcRejectStatus.AuthError:
          return { status, rejectStatus, authStatus: reader.readEnum() };
        default:
          throw new RangeError("RPC reject status unsupported");
      }
    }
    default:
      throw new RangeError("RPC reply status unsupported");
  }
}

/**
 * Reads an RPC reply header and body, leaving procedure results for the caller on success.
 *
 * @param reader - Reader positioned at the reply message.
 * @returns The transaction ID and reply body.
 * @throws RangeError if the message is not a reply, a status or authentication
 * flavor is unsupported, the verifier exceeds 400 bytes, padding is nonzero,
 * or data is incomplete.
 */
export function readRpcReplyMessage(reader: XdrReader): RpcReplyMessage {
  const xid = reader.readUint32();

  if (reader.readEnum() !== RpcMessageType.Reply) {
    throw new RangeError("RPC message type must be REPLY");
  }

  return { xid, body: readRpcReplyBody(reader) };
}
