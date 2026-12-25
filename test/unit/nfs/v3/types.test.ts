import { describe, expect, it } from "vitest";
import {
  NfsError,
  Nfs3Status,
  readFattr3,
  readHandle,
  readPostOpAttr,
  readStatus,
  writeHandle,
} from "../../../../src/nfs/v3/types.js";
import { XdrReader } from "../../../../src/xdr/reader.js";
import XdrWriter from "../../../../src/xdr/writer.js";
import { fattr, writeFattr3 } from "../../helpers/nfs.js";

describe("readStatus", () => {
  it("accepts NFS3_OK", () => {
    expect(() => readStatus(new XdrReader(Uint8Array.of(0, 0, 0, 0)))).not.toThrow();
  });

  it("throws NfsError with the status", () => {
    const error = (() => {
      try {
        readStatus(new XdrReader(Uint8Array.of(0, 0, 0, 2)));
      } catch (error) {
        return error;
      }
    })();

    expect(error).toBeInstanceOf(NfsError);
    expect(error).toHaveProperty("status", Nfs3Status.NoEnt);
    expect(error).toHaveProperty("message", "NFS failed: NoEnt");
  });

  it("names unknown statuses by number", () => {
    expect(() => readStatus(new XdrReader(Uint8Array.of(0, 0, 0, 99)))).toThrow("NFS failed: 99");
  });
});

describe("file handles", () => {
  it("round-trips a handle", () => {
    const writer = new XdrWriter(16);
    writeHandle(writer, Uint8Array.of(1, 2, 3));

    expect(readHandle(new XdrReader(writer.bytes()))).toEqual(Uint8Array.of(1, 2, 3));
  });

  it("rejects writing a handle over 64 bytes", () => {
    expect(() => writeHandle(new XdrWriter(128), new Uint8Array(65))).toThrow("NFS file handle too long");
  });

  it("rejects reading a handle over 64 bytes", () => {
    const writer = new XdrWriter(128);
    writer.writeOpaque(new Uint8Array(65));

    expect(() => readHandle(new XdrReader(writer.bytes()))).toThrow("NFS file handle too long");
  });
});

describe("readFattr3", () => {
  it("reads every attribute field in order", () => {
    const attributes = fattr({ size: 0x1_0000_0000n, fileid: 42n, rdev: { major: 8, minor: 1 } });
    const writer = new XdrWriter(84);
    writeFattr3(writer, attributes);

    expect(writer.bytes()).toHaveLength(84);
    expect(readFattr3(new XdrReader(writer.bytes()))).toEqual(attributes);
  });
});

describe("readPostOpAttr", () => {
  it("returns undefined when attributes are omitted", () => {
    expect(readPostOpAttr(new XdrReader(Uint8Array.of(0, 0, 0, 0)))).toBeUndefined();
  });

  it("reads attributes when present", () => {
    const writer = new XdrWriter(88);
    writer.writeBool(true);
    writeFattr3(writer, fattr());

    expect(readPostOpAttr(new XdrReader(writer.bytes()))).toEqual(fattr());
  });
});
