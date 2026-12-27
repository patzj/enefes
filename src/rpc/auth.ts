import { XdrReader } from "../xdr/reader.js";
import XdrWriter from "../xdr/writer.js";

export const MAX_AUTH_BODY_LENGTH = 400;

// Only flavors that NFS servers commonly use without extra key exchange.
// AUTH_SHORT is accepted because servers may return it as an AUTH_SYS verifier.
export enum RpcAuthFlavor {
  None = 0,
  Sys = 1,
  Short = 2,
}

const MAX_MACHINE_NAME_LENGTH = 255;
const MAX_AUTH_SYS_GIDS = 16;

export type AuthSysOptions = {
  uid: number;
  gid: number;
  gids?: readonly number[];
  machineName?: string;
  stamp?: number;
};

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

  if (!isSupportedFlavor(flavor)) {
    throw new RangeError("RPC auth flavor unsupported");
  }

  const length = reader.readUint32();

  if (length > MAX_AUTH_BODY_LENGTH) {
    throw new RangeError("RPC auth body too large");
  }

  return { flavor, body: reader.readFixedOpaque(length) };
}

export function checkRpcOpaqueAuth(auth: RpcOpaqueAuth): void {
  if (!isSupportedFlavor(auth.flavor)) {
    throw new RangeError("RPC auth flavor unsupported");
  }

  if (!(auth.body instanceof Uint8Array)) {
    throw new TypeError("RPC auth body must be a Uint8Array");
  }
  if (auth.body.length > MAX_AUTH_BODY_LENGTH) {
    throw new RangeError("RPC auth body too large");
  }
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
  checkRpcOpaqueAuth(auth);
  writer.writeEnum(auth.flavor);
  writer.writeOpaque(auth.body);
}

/**
 * Creates an AUTH_SYS credential, which most NFS servers require.
 *
 * @param options - Caller identity; gids, machine name, and stamp are optional.
 * @returns The credential with its encoded body.
 * @throws RangeError if a field is out of range or the body exceeds 400 bytes.
 * @throws TypeError if the machine name is not a string.
 */
export function authSys(options: AuthSysOptions): RpcOpaqueAuth {
  const gids = options.gids ?? [];
  const machineName = new TextEncoder().encode(options.machineName ?? "");

  if (machineName.length > MAX_MACHINE_NAME_LENGTH) {
    throw new RangeError("AUTH_SYS machine name too long");
  }

  if (gids.length > MAX_AUTH_SYS_GIDS) {
    throw new RangeError("AUTH_SYS gids too many");
  }

  const writer = new XdrWriter(MAX_AUTH_BODY_LENGTH);
  writer.writeUint32(options.stamp ?? 0);
  writer.writeOpaque(machineName);
  writer.writeUint32(options.uid);
  writer.writeUint32(options.gid);
  writer.writeArray(gids, (gid) => writer.writeUint32(gid));

  return { flavor: RpcAuthFlavor.Sys, body: writer.bytes().slice() };
}

function isSupportedFlavor(flavor: number): flavor is RpcAuthFlavor {
  return (
    flavor === RpcAuthFlavor.None ||
    flavor === RpcAuthFlavor.Sys ||
    flavor === RpcAuthFlavor.Short
  );
}
