import { describe, expect, it } from "vitest";
import { MountError, mountV1, RpcClient, unmountV1 } from "../../../src/index.js";
import { fakeServer } from "../helpers/server.js";

describe("MOUNT v1", () => {
  it("mounts and unmounts using a fixed handle and no auth flavor list", async () => {
    const handle = new Uint8Array(32).fill(7);
    const server = fakeServer((call, results) => {
      if (call.procedure === 1) {
        results.writeUint32(0);
        results.writeFixedOpaque(handle);
      }
    });
    const rpc = new RpcClient(server);
    const path = "é".repeat(512);
    expect(await mountV1(rpc, path)).toEqual({ handle });
    await unmountV1(rpc, path);

    expect(server.calls).toMatchObject([
      { program: 100005, version: 1, procedure: 1 },
      { program: 100005, version: 1, procedure: 3 },
    ]);
    for (const call of server.calls) {
      expect(call.args.readString()).toBe(path);
    }
  });

  it("rejects oversized paths and NUL before sending", async () => {
    const server = fakeServer(() => {});
    const rpc = new RpcClient(server);
    await expect(mountV1(rpc, "é".repeat(513))).rejects.toThrow(RangeError);
    await expect(unmountV1(rpc, "x".repeat(1025))).rejects.toThrow(RangeError);
    await expect(mountV1(rpc, "/srv\0x")).rejects.toThrow(RangeError);
    await expect(unmountV1(rpc, "/srv\0x")).rejects.toThrow(RangeError);
    expect(server.calls).toHaveLength(0);
  });

  it("preserves unknown unsigned statuses", async () => {
    const server = fakeServer((_, results) => results.writeUint32(0xffffffff));
    const result = mountV1(new RpcClient(server), "/");
    await expect(result).rejects.toBeInstanceOf(MountError);
    await expect(result).rejects.toMatchObject({ status: 0xffffffff });
  });

  it("rejects a truncated handle", async () => {
    const server = fakeServer((_, results) => results.writeUint32(0));
    await expect(mountV1(new RpcClient(server), "/")).rejects.toThrow(RangeError);
  });
});
