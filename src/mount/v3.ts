import type { RpcClient } from "../rpc/client.js";
import type XdrWriter from "../xdr/writer.js";

// MOUNT version 3 (RFC 1813, appendix I) hands out the root file handle
// of an exported directory for use with NFSv3.
export const MOUNT_PROGRAM = 100005;
export const MOUNT_V3 = 3;

const MOUNTPROC3_MNT = 1;
const MOUNTPROC3_UMNT = 3;
const MAX_PATH_LENGTH = 1024;
const MAX_FHSIZE3 = 64;

export enum MountStatus {
  Ok = 0,
  Perm = 1,
  NoEnt = 2,
  Io = 5,
  Access = 13,
  NotDir = 20,
  Invalid = 22,
  NameTooLong = 63,
  NotSupported = 10004,
  ServerFault = 10006,
}

export type MountResult = {
  handle: Uint8Array;
  authFlavors: number[];
};

export class MountError extends Error {
  override name = "MountError";

  /** @param status - Status returned by the server. */
  constructor(readonly status: MountStatus) {
    super(`MOUNT failed: ${MountStatus[status] ?? status}`);
  }
}

/**
 * Mounts an exported directory.
 *
 * @param rpc - Client connected to the mount daemon.
 * @param path - Exported directory path on the server.
 * @returns The root file handle and the auth flavors the export accepts.
 * @throws MountError if the server refuses the mount.
 * @throws RangeError if the path or handle is too long.
 */
export async function mount(rpc: RpcClient, path: string): Promise<MountResult> {
  const reader = await rpc.call(MOUNT_PROGRAM, MOUNT_V3, MOUNTPROC3_MNT, (writer) =>
    writePath(writer, path),
  );
  const status = reader.readEnum();

  if (status !== MountStatus.Ok) {
    throw new MountError(status);
  }

  const handle = reader.readOpaque();

  if (handle.length > MAX_FHSIZE3) {
    throw new RangeError("NFS file handle too long");
  }

  return { handle, authFlavors: reader.readArray(() => reader.readEnum()) };
}

/**
 * Tells the server a mount is no longer in use. Servers treat this as advisory.
 *
 * @param rpc - Client connected to the mount daemon.
 * @param path - Exported directory path on the server.
 * @throws RangeError if the path is too long.
 */
export async function unmount(rpc: RpcClient, path: string): Promise<void> {
  await rpc.call(MOUNT_PROGRAM, MOUNT_V3, MOUNTPROC3_UMNT, (writer) =>
    writePath(writer, path),
  );
}

function writePath(writer: XdrWriter, path: string): void {
  const bytes = new TextEncoder().encode(path);

  if (bytes.length > MAX_PATH_LENGTH) {
    throw new RangeError("MOUNT path too long");
  }

  writer.writeOpaque(bytes);
}
