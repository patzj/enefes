import type { XdrWriter } from "../xdr/writer.js";

export const MOUNT_PROGRAM = 100005;
const MAX_PATH_LENGTH = 1024;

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

export class MountError extends Error {
  override name = "MountError";

  /** @param status - Status returned by the server. */
  constructor(readonly status: MountStatus) {
    super(`MOUNT failed: ${MountStatus[status] ?? status}`);
  }
}

export function writePath(writer: XdrWriter, path: string): void {
  if (path.includes("\0")) {
    throw new RangeError("MOUNT path invalid");
  }

  const bytes = new TextEncoder().encode(path);

  if (bytes.length > MAX_PATH_LENGTH) {
    throw new RangeError("MOUNT path too long");
  }

  writer.writeOpaque(bytes);
}
