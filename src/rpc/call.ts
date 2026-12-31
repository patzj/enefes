import type { XdrWriter } from "../xdr/writer.js";
import { type RpcOpaqueAuth, writeRpcOpaqueAuth } from "./auth.js";
import { RPC_VERSION, RpcMessageType } from "./common.js";

export type RpcCallBody = {
  program: number;
  version: number;
  procedure: number;
  credential: RpcOpaqueAuth;
  verifier: RpcOpaqueAuth;
};

export type RpcCallMessage = {
  xid: number;
  body: RpcCallBody;
};

/**
 * Writes RPC call fields, leaving procedure arguments for the caller to append.
 *
 * @param writer - Writer receiving the call fields.
 * @param body - Program, procedure, and authentication fields to encode.
 * @throws RangeError if a numeric field is out of range, authentication is
 * unsupported or oversized, or the buffer lacks space.
 * @throws TypeError if an authentication body is not a Uint8Array.
 */
export function writeRpcCallBody(
  writer: XdrWriter,
  body: RpcCallBody,
): void {
  writer.writeUint32(RPC_VERSION);
  writer.writeUint32(body.program);
  writer.writeUint32(body.version);
  writer.writeUint32(body.procedure);
  writeRpcOpaqueAuth(writer, body.credential);
  writeRpcOpaqueAuth(writer, body.verifier);
}

/**
 * Writes an RPC call header and body, leaving procedure arguments for the caller to append.
 *
 * @param writer - Writer receiving the call message.
 * @param message - Transaction ID and call body to encode.
 * @throws RangeError if a numeric field is out of range, authentication is
 * unsupported or oversized, or the buffer lacks space.
 * @throws TypeError if an authentication body is not a Uint8Array.
 */
export function writeRpcCallMessage(
  writer: XdrWriter,
  message: RpcCallMessage,
): void {
  writer.writeUint32(message.xid);
  writer.writeEnum(RpcMessageType.Call);
  writeRpcCallBody(writer, message.body);
}
