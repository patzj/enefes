import { readHandle } from "../nfs/v2/types.js";
import type { RpcClient } from "../rpc/client.js";
import { MOUNT_PROGRAM, MountError, MountStatus, writePath } from "./common.js";

export const MOUNT_V1 = 1;
const MOUNTPROC_MNT = 1;
const MOUNTPROC_UMNT = 3;

/** @experimental */
export type MountV1Result = {
  handle: Uint8Array;
};

/**
 * Mounts an export and returns its fixed-size NFSv2 root handle.
 *
 * @experimental
 */
export async function mountV1(rpc: RpcClient, path: string): Promise<MountV1Result> {
  const reader = await rpc.call(MOUNT_PROGRAM, MOUNT_V1, MOUNTPROC_MNT, (writer) =>
    writePath(writer, path),
  );
  // Unlike MOUNT v3, the v1 status is unsigned (RFC 1094, appendix A).
  const status = reader.readUint32();

  if (status !== MountStatus.Ok) {
    throw new MountError(status);
  }

  return { handle: readHandle(reader) };
}

/**
 * Tells the mount daemon an NFSv2 export is no longer in use.
 *
 * @experimental
 */
export async function unmountV1(rpc: RpcClient, path: string): Promise<void> {
  await rpc.call(MOUNT_PROGRAM, MOUNT_V1, MOUNTPROC_UMNT, (writer) =>
    writePath(writer, path),
  );
}
