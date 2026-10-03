import XdrWriter from "../xdr/writer";

export const MAX_AUTH_BODY_LENGTH = 400;

export enum RpcAuthFlavor {
  None = 0,
}

export type RpcOpaqueAuth = {
  flavor: RpcAuthFlavor;
  body: Uint8Array;
}

export function writeRpcOpaqueAuth(
  writer: XdrWriter,
  auth: RpcOpaqueAuth,
): void {
  if (auth.body.length > MAX_AUTH_BODY_LENGTH) {
    throw new RangeError("RPC auth body too large");
  }

  writer.writeEnum(auth.flavor);
  writer.writeOpaque(auth.body);
}
