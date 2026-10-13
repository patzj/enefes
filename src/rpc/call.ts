import XdrWriter from "../xdr/writer";
import { type RpcOpaqueAuth, writeRpcOpaqueAuth } from "./auth";
import { RPC_VERSION, RpcMessageType } from "./common";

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

export function writeRpcCallMessage(
  writer: XdrWriter,
  message: RpcCallMessage,
): void {
  writer.writeUint32(message.xid);
  writer.writeEnum(RpcMessageType.Call);
  writeRpcCallBody(writer, message.body);
}
