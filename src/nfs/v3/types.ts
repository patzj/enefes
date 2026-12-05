import type { XdrReader } from "../../xdr/reader.js";
import type XdrWriter from "../../xdr/writer.js";

// Types from NFS version 3 (RFC 1813, section 2).
export const NFS_PROGRAM = 100003;
export const NFS_V3 = 3;
export const NFS_PORT = 2049;

const NFS3_FHSIZE = 64;
export const NFS3_COOKIEVERFSIZE = 8;

export enum Nfs3Procedure {
  Null = 0,
  GetAttr = 1,
  Lookup = 3,
  Read = 6,
  ReadDir = 16,
}

export enum Nfs3Status {
  Ok = 0,
  Perm = 1,
  NoEnt = 2,
  Io = 5,
  NxIo = 6,
  Access = 13,
  Exist = 17,
  XDev = 18,
  NoDev = 19,
  NotDir = 20,
  IsDir = 21,
  Invalid = 22,
  FileTooBig = 27,
  NoSpace = 28,
  ReadOnlyFs = 30,
  MLink = 31,
  NameTooLong = 63,
  NotEmpty = 66,
  DQuot = 69,
  Stale = 70,
  Remote = 71,
  BadHandle = 10001,
  NotSync = 10002,
  BadCookie = 10003,
  NotSupported = 10004,
  TooSmall = 10005,
  ServerFault = 10006,
  BadType = 10007,
  Jukebox = 10008,
}

export enum FileType {
  Regular = 1,
  Directory = 2,
  Block = 3,
  Character = 4,
  Link = 5,
  Socket = 6,
  Fifo = 7,
}

export type NfsTime = {
  seconds: number;
  nseconds: number;
};

export type Fattr3 = {
  type: FileType;
  mode: number;
  nlink: number;
  uid: number;
  gid: number;
  size: bigint;
  used: bigint;
  rdev: { major: number; minor: number };
  fsid: bigint;
  fileid: bigint;
  atime: NfsTime;
  mtime: NfsTime;
  ctime: NfsTime;
};

export class NfsError extends Error {
  override name = "NfsError";

  /** @param status - Status returned by the server. */
  constructor(readonly status: Nfs3Status) {
    super(`NFS failed: ${Nfs3Status[status] ?? status}`);
  }
}

/**
 * Reads an NFSv3 status and throws unless it is NFS3_OK. Failure bodies are
 * left unread since each reply is a separate record.
 *
 * @param reader - Reader positioned at the status.
 * @throws NfsError if the status is not NFS3_OK.
 */
export function readStatus(reader: XdrReader): void {
  const status = reader.readEnum();

  if (status !== Nfs3Status.Ok) {
    throw new NfsError(status);
  }
}

/**
 * Writes an NFSv3 file handle.
 *
 * @param writer - Writer receiving the handle.
 * @param handle - Opaque handle from the server.
 * @throws RangeError if the handle exceeds 64 bytes or the buffer lacks space.
 */
export function writeHandle(writer: XdrWriter, handle: Uint8Array): void {
  if (handle.length > NFS3_FHSIZE) {
    throw new RangeError("NFS file handle too long");
  }

  writer.writeOpaque(handle);
}

/**
 * Reads an NFSv3 file handle.
 *
 * @param reader - Reader positioned at the handle.
 * @returns A copy of the handle bytes.
 * @throws RangeError if the handle exceeds 64 bytes or data is incomplete.
 */
export function readHandle(reader: XdrReader): Uint8Array {
  const handle = reader.readOpaque();

  if (handle.length > NFS3_FHSIZE) {
    throw new RangeError("NFS file handle too long");
  }

  return handle;
}

/**
 * Reads NFSv3 file attributes.
 *
 * @param reader - Reader positioned at the attributes.
 * @returns The decoded attributes.
 * @throws RangeError if data is incomplete.
 */
export function readFattr3(reader: XdrReader): Fattr3 {
  return {
    type: reader.readEnum(),
    mode: reader.readUint32(),
    nlink: reader.readUint32(),
    uid: reader.readUint32(),
    gid: reader.readUint32(),
    size: reader.readUint64(),
    used: reader.readUint64(),
    rdev: { major: reader.readUint32(), minor: reader.readUint32() },
    fsid: reader.readUint64(),
    fileid: reader.readUint64(),
    atime: readTime(reader),
    mtime: readTime(reader),
    ctime: readTime(reader),
  };
}

/**
 * Reads optional attributes that servers may omit from a result.
 *
 * @param reader - Reader positioned at the post_op_attr value.
 * @returns The attributes, or undefined when the server omitted them.
 * @throws RangeError if data is incomplete.
 */
export function readPostOpAttr(reader: XdrReader): Fattr3 | undefined {
  return reader.readBool() ? readFattr3(reader) : undefined;
}

function readTime(reader: XdrReader): NfsTime {
  return { seconds: reader.readUint32(), nseconds: reader.readUint32() };
}
