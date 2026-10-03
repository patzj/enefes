import XdrWriter from "../xdr/writer";
import { RPC_VERSION, RpcMessageType } from "./common";

export type RpcCallHeader = {
  xid: number;
  program: number;
  version: number;
  procedure: number;
};

export function writeRpcCallHeader(
  writer: XdrWriter,
  header: RpcCallHeader,
): void {
  writer.writeUint32(header.xid);
  writer.writeEnum(RpcMessageType.Call);
  writer.writeUint32(RPC_VERSION);
  writer.writeUint32(header.program);
  writer.writeUint32(header.version);
  writer.writeUint32(header.procedure);
}
