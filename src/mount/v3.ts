import { readHandle } from "../nfs/v3/types.js";
import type { RpcClient } from "../rpc/client.js";
import { MOUNT_PROGRAM, MountError, MountStatus, writePath } from "./common.js";

export { MOUNT_PROGRAM, MountError, MountStatus } from "./common.js";

// MOUNT version 3 (RFC 1813, appendix I) hands out the root file handle
// of an exported directory for use with NFSv3.
export const MOUNT_V3 = 3;

const MOUNTPROC3_MNT = 1;
const MOUNTPROC3_UMNT = 3;

export type MountResult = {
  handle: Uint8Array;
  authFlavors: number[];
};

/**
 * Mounts an exported directory.
 *
 * @param rpc - Client connected to the mount daemon.
 * @param path - Exported directory path on the server.
 * @returns The root file handle and the auth flavors the export accepts.
 * @throws MountError if the server refuses the mount.
 * @throws RangeError if the path contains NUL, or the path or handle is too long.
 */
export async function mount(rpc: RpcClient, path: string): Promise<MountResult> {
  const reader = await rpc.call(MOUNT_PROGRAM, MOUNT_V3, MOUNTPROC3_MNT, (writer) =>
    writePath(writer, path),
  );
  const status = reader.readEnum();

  if (status !== MountStatus.Ok) {
    throw new MountError(status);
  }

  return { handle: readHandle(reader), authFlavors: reader.readArray(() => reader.readEnum()) };
}

/**
 * Tells the server a mount is no longer in use. Servers treat this as advisory.
 *
 * @param rpc - Client connected to the mount daemon.
 * @param path - Exported directory path on the server.
 * @throws RangeError if the path contains NUL or is too long.
 */
export async function unmount(rpc: RpcClient, path: string): Promise<void> {
  await rpc.call(MOUNT_PROGRAM, MOUNT_V3, MOUNTPROC3_UMNT, (writer) =>
    writePath(writer, path),
  );
}
