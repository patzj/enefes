import { describe, expect, it } from "vitest";
import { MountStatus } from "../../../src/mount/v3";
import { connectNfs3 } from "../../../src/nfs/v3/connect";
import { Nfs3Status } from "../../../src/nfs/v3/types";
import { authSys } from "../../../src/rpc/auth";
import type { RpcSocket } from "../../../src/rpc/client";
import { writeFattr3, fattr } from "../../helpers/nfs";
import { fakeServer } from "../../helpers/server";

function servers() {
  const portmap = fakeServer((call, results) => results.writeUint32(20048));
  const mountd = fakeServer((call, results) => {
    results.writeEnum(MountStatus.Ok);
    results.writeOpaque(Uint8Array.of(7));
    results.writeArray([1], (flavor) => results.writeEnum(flavor));
  });
  const nfsd = fakeServer((call, results) => {
    results.writeEnum(Nfs3Status.Ok);
    writeFattr3(results, fattr());
  });
  const ports: number[] = [];
  const byPort: Record<number, RpcSocket> = { 111: portmap, 20048: mountd, 2049: nfsd, 3049: nfsd };
  const connect = (port: number) => {
    ports.push(port);
    return byPort[port]!;
  };
  return { portmap, mountd, nfsd, ports, connect };
}

describe("connectNfs3", () => {
  it("finds mountd through the portmapper, mounts, and connects to nfsd", async () => {
    const { portmap, mountd, nfsd, ports, connect } = servers();
    const credential = authSys({ uid: 1000, gid: 1000 });

    const nfs = await connectNfs3({ connect, path: "/srv/media", credential });

    expect(ports).toEqual([111, 20048, 2049]);
    expect(nfs.root).toEqual(Uint8Array.of(7));
    expect(mountd.calls[0]!.args.readString()).toBe("/srv/media");
    expect(portmap.closed).toBe(true);
    expect(mountd.closed).toBe(true);
    expect(nfsd.closed).toBe(false);

    await nfs.getattr(nfs.root);
    expect(nfsd.calls[0]?.credential).toEqual(credential);
  });

  it("uses the given ports without asking the portmapper", async () => {
    const { ports, connect } = servers();

    await connectNfs3({ connect, path: "/srv", mountPort: 20048, nfsPort: 3049 });

    expect(ports).toEqual([20048, 3049]);
  });

  it("closes the mount connection when mounting fails", async () => {
    const mountd = fakeServer((call, results) => results.writeEnum(MountStatus.Access));

    await expect(connectNfs3({ connect: () => mountd, path: "/srv", mountPort: 1 }))
      .rejects.toThrow("MOUNT failed: Access");
    expect(mountd.closed).toBe(true);
  });
});
