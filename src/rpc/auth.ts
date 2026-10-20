import { XdrReader } from "../xdr/reader";
import XdrWriter from "../xdr/writer";

export const MAX_AUTH_BODY_LENGTH = 400;

export enum RpcAuthFlavor {
  None = 0,
}

export enum RpcAuthStatus {
  Ok = 0,
  BadCredential = 1,
  RejectedCredential = 2,
  BadVerifier = 3,
  RejectedVerifier = 4,
  TooWeak = 5,
  InvalidResponse = 6,
  Failed = 7,
}

export type RpcOpaqueAuth = {
  flavor: RpcAuthFlavor;
  body: Uint8Array;
};

export function readRpcOpaqueAuth(reader: XdrReader): RpcOpaqueAuth {
  const flavor = reader.readEnum();

  if (flavor !== RpcAuthFlavor.None) {
    throw new RangeError("RPC auth flavor unsupported");
  }

  const length = reader.readUint32();

  if (length > MAX_AUTH_BODY_LENGTH) {
    throw new RangeError("RPC auth body too large");
  }

  return { flavor, body: reader.readFixedOpaque(length) };
}

export function writeRpcOpaqueAuth(
  writer: XdrWriter,
  auth: RpcOpaqueAuth,
): void {
  if (auth.flavor !== RpcAuthFlavor.None) {
    throw new RangeError("RPC auth flavor unsupported");
  }

  if (auth.body.length > MAX_AUTH_BODY_LENGTH) {
    throw new RangeError("RPC auth body too large");
  }

  writer.writeEnum(auth.flavor);
  writer.writeOpaque(auth.body);
}
