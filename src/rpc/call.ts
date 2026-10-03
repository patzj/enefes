import XdrWriter from "../xdr/writer";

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
}
