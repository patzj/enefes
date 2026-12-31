import type { XdrReader } from "../../xdr/reader.js";
import type { XdrWriter } from "../../xdr/writer.js";

// NFS version 2 (RFC 1094).
export const NFS_V2 = 2;
export const NFS2_MAXDATA = 8192;
export const NFS2_MAXNAMLEN = 255;
const NFS2_FHSIZE = 32;

export enum Nfs2Procedure {
  GetAttr = 1,
  Lookup = 4,
  Read = 6,
  ReadDir = 16,
}

/** @experimental */
export enum Nfs2Status {
  Ok = 0,
  Perm = 1,
  NoEnt = 2,
  Io = 5,
  NxIo = 6,
  Access = 13,
  Exist = 17,
  NoDev = 19,
  NotDir = 20,
  IsDir = 21,
  FileTooBig = 27,
  NoSpace = 28,
  ReadOnlyFs = 30,
  NameTooLong = 63,
  NotEmpty = 66,
  DQuot = 69,
  Stale = 70,
  WriteFlush = 99,
}

/** @experimental */
export enum Nfs2FileType {
  None = 0,
  Regular = 1,
  Directory = 2,
  Block = 3,
  Character = 4,
  Link = 5,
  Socket = 6,
  Bad = 7,
  Fifo = 8,
}

/** @experimental */
export type Nfs2Time = {
  seconds: number;
  useconds: number;
};

/** @experimental */
export type Fattr2 = {
  type: Nfs2FileType;
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  size: bigint;
  blocksize: number;
  rdev: number;
  blocks: number;
  fsid: bigint;
  fileid: bigint;
  atime: Nfs2Time;
  mtime: Nfs2Time;
  ctime: Nfs2Time;
};

/** @experimental */
export class Nfs2Error extends Error {
  override name = "Nfs2Error";

  constructor(readonly status: Nfs2Status) {
    super(`NFS failed: ${Nfs2Status[status] ?? status}`);
  }
}

export function readStatus(reader: XdrReader): void {
  const status = reader.readEnum();

  if (status !== Nfs2Status.Ok) {
    throw new Nfs2Error(status);
  }
}

export function writeHandle(writer: XdrWriter, handle: Uint8Array): void {
  if (handle.length !== NFS2_FHSIZE) {
    throw new RangeError("NFS file handle must be 32 bytes");
  }

  writer.writeFixedOpaque(handle);
}

export function readHandle(reader: XdrReader): Uint8Array {
  return reader.readFixedOpaque(NFS2_FHSIZE);
}

export function readFattr2(reader: XdrReader): Fattr2 {
  return {
    type: reader.readEnum(),
    mode: reader.readUint32(),
    nlink: reader.readUint32(),
    uid: reader.readUint32(),
    gid: reader.readUint32(),
    size: BigInt(reader.readUint32()),
    blocksize: reader.readUint32(),
    rdev: reader.readUint32(),
    blocks: reader.readUint32(),
    fsid: BigInt(reader.readUint32()),
    fileid: BigInt(reader.readUint32()),
    atime: readTime(reader),
    mtime: readTime(reader),
    ctime: readTime(reader),
  };
}

function readTime(reader: XdrReader): Nfs2Time {
  return { seconds: reader.readUint32(), useconds: reader.readUint32() };
}
