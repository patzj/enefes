import { XdrReader } from "../xdr/reader";
import XdrWriter from "../xdr/writer";

export const MAX_AUTH_BODY_LENGTH = 400;

// Authentication is intentionally limited to AUTH_NONE for now.
// TODO: Add support for other RPC authentication flavors.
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

/**
 * Reads an RPC authentication flavor and opaque body.
 *
 * @param reader - Reader positioned at the authentication fields.
 * @returns The authentication flavor and a copy of its body.
 * @throws RangeError if the flavor is unsupported, the body exceeds 400 bytes,
 * padding is nonzero, or data is incomplete.
 */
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

/**
 * Writes an RPC authentication flavor and opaque body.
 *
 * @param writer - Writer receiving the authentication fields.
 * @param auth - Authentication flavor and body to encode.
 * @throws RangeError if the flavor is unsupported, the body exceeds 400 bytes,
 * or the buffer lacks space.
 * @throws TypeError if the body is not a Uint8Array.
 */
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
