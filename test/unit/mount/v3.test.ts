import { describe, expect, it } from "vitest";
import { MOUNT_PROGRAM, MountError, MountStatus } from "../../../src/mount/common.js";
import { MOUNT_V3, mount, unmount } from "../../../src/mount/v3.js";
import { RpcClient } from "../../../src/rpc/client.js";
import { fakeServer } from "../helpers/server.js";

describe("mount", () => {
  it("sends the export path and returns the root handle and auth flavors", async () => {
    const server = fakeServer((_, results) => {
      results.writeEnum(MountStatus.Ok);
      results.writeOpaque(Uint8Array.of(1, 2, 3));
      results.writeArray([1, 0], (flavor) => results.writeEnum(flavor));
    });

    const result = await mount(new RpcClient(server), "/srv/media");

    expect(result).toEqual({ handle: Uint8Array.of(1, 2, 3), authFlavors: [1, 0] });
    expect(server.calls[0]).toMatchObject({ program: MOUNT_PROGRAM, version: MOUNT_V3, procedure: 1 });
    expect(server.calls[0]!.args.readString()).toBe("/srv/media");
  });

  it("throws the mount status on failure", async () => {
    const server = fakeServer((_, results) => {
      results.writeEnum(MountStatus.Access);
    });

    const error = await mount(new RpcClient(server), "/private").catch((error: unknown) => error);

    expect(error).toBeInstanceOf(MountError);
    expect(error).toHaveProperty("status", MountStatus.Access);
    expect(error).toHaveProperty("message", "MOUNT failed: Access");
  });

  it("accepts a 64-byte handle", async () => {
    const handle = new Uint8Array(64).fill(1);
    const server = fakeServer((_, results) => {
      results.writeEnum(MountStatus.Ok);
      results.writeOpaque(handle);
      results.writeArray([], () => {});
    });
    expect(await mount(new RpcClient(server), "/srv")).toEqual({ handle, authFlavors: [] });
  });

  it("rejects an oversized handle before reading its bytes", async () => {
    const server = fakeServer((_, results) => {
      results.writeEnum(MountStatus.Ok);
      results.writeUint32(65);
    });
    await expect(mount(new RpcClient(server), "/srv")).rejects.toThrow("NFS file handle too long");
  });

  it("rejects NUL in mount and unmount paths before sending", async () => {
    const server = fakeServer(() => {});
    const rpc = new RpcClient(server);
    await expect(mount(rpc, "/srv\0x")).rejects.toThrow(RangeError);
    await expect(unmount(rpc, "/srv\0x")).rejects.toThrow(RangeError);
    expect(server.calls).toHaveLength(0);
  });

  it("rejects a path over 1024 bytes before sending", async () => {
    const server = fakeServer(() => {});

    await expect(mount(new RpcClient(server), "a".repeat(1025))).rejects.toThrow("MOUNT path too long");
    expect(server.calls).toHaveLength(0);
  });
});

describe("unmount", () => {
  it("sends the export path", async () => {
    const server = fakeServer(() => {});

    await unmount(new RpcClient(server), "/srv/media");

    expect(server.calls[0]?.procedure).toBe(3);
    expect(server.calls[0]!.args.readString()).toBe("/srv/media");
  });
});
