import { type Fattr3, FileType } from "../../../src/nfs/v3/types.js";
import type { XdrWriter } from "../../../src/xdr/writer.js";

export function fattr(overrides: Partial<Fattr3> = {}): Fattr3 {
  return {
    type: FileType.Regular,
    mode: 0o644,
    nlink: 1,
    uid: 1000,
    gid: 1000,
    size: 0n,
    used: 0n,
    rdev: { major: 0, minor: 0 },
    fsid: 1n,
    fileid: 2n,
    atime: { seconds: 1, nseconds: 2 },
    mtime: { seconds: 3, nseconds: 4 },
    ctime: { seconds: 5, nseconds: 6 },
    ...overrides,
  };
}

export function writeFattr3(writer: XdrWriter, attributes: Fattr3): void {
  writer.writeEnum(attributes.type);
  writer.writeUint32(attributes.mode);
  writer.writeUint32(attributes.nlink);
  writer.writeUint32(attributes.uid);
  writer.writeUint32(attributes.gid);
  writer.writeUint64(attributes.size);
  writer.writeUint64(attributes.used);
  writer.writeUint32(attributes.rdev.major);
  writer.writeUint32(attributes.rdev.minor);
  writer.writeUint64(attributes.fsid);
  writer.writeUint64(attributes.fileid);
  for (const time of [attributes.atime, attributes.mtime, attributes.ctime]) {
    writer.writeUint32(time.seconds);
    writer.writeUint32(time.nseconds);
  }
}

export function writePostOpAttr(writer: XdrWriter, attributes?: Fattr3): void {
  writer.writeBool(attributes !== undefined);
  if (attributes) {
    writeFattr3(writer, attributes);
  }
}
