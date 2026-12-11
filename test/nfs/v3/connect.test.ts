import { describe, expect, it, vi } from "vitest";
import { MountStatus } from "../../../src/mount/v3.js";
import { connectNfs3 } from "../../../src/nfs/v3/connect.js";
import { Nfs3Status } from "../../../src/nfs/v3/types.js";
import { authSys } from "../../../src/rpc/auth.js";
import type { RpcSocket } from "../../../src/rpc/client.js";
import { writeFattr3, fattr } from "../../helpers/nfs.js";
import { fakeServer } from "../../helpers/server.js";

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
  const addresses: string[] = [];
  const byPort: Record<string, RpcSocket> = { 111: portmap, 20048: mountd, 2049: nfsd, 3049: nfsd };
  const connect = (address: string) => {
    addresses.push(address);
    return byPort[address.slice(address.lastIndexOf(":") + 1)]!;
  };
  return { portmap, mountd, nfsd, addresses, connect };
}

describe("connectNfs3", () => {
  it("finds mountd through the portmapper, mounts, and connects to nfsd", async () => {
    const { portmap, mountd, nfsd, addresses, connect } = servers();
    const credential = authSys({ uid: 1000, gid: 1000 });

    const nfs = await connectNfs3({ host: "10.0.0.2", connect, path: "/srv/media", credential });

    expect(addresses).toEqual(["10.0.0.2:111", "10.0.0.2:20048", "10.0.0.2:2049"]);
    expect(nfs.root).toEqual(Uint8Array.of(7));
    expect(mountd.calls[0]!.args.readString()).toBe("/srv/media");
    expect(portmap.closed).toBe(true);
    expect(mountd.closed).toBe(true);
    expect(nfsd.closed).toBe(false);

    await nfs.getattr(nfs.root);
    expect(nfsd.calls[0]?.credential).toEqual(credential);
  });

  it("uses the given ports without asking the portmapper", async () => {
    const { addresses, connect } = servers();

    await connectNfs3({ host: "10.0.0.2", connect, path: "/srv", mountPort: 20048, nfsPort: 3049 });

    expect(addresses).toEqual(["10.0.0.2:20048", "10.0.0.2:3049"]);
  });

  it("brackets IPv6 hosts", async () => {
    const { addresses, connect } = servers();

    await connectNfs3({ host: "fd00::2", connect, path: "/srv", mountPort: 20048 });

    expect(addresses).toEqual(["[fd00::2]:20048", "[fd00::2]:2049"]);
  });

  it("closes the mount connection when mounting fails", async () => {
    const mountd = fakeServer((call, results) => results.writeEnum(MountStatus.Access));

    await expect(connectNfs3({ host: "10.0.0.2", connect: () => mountd, path: "/srv", mountPort: 1 }))
      .rejects.toThrow("MOUNT failed: Access");
    expect(mountd.closed).toBe(true);
  });

  it("applies the timeout to its calls", async () => {
    const silent = {
      readable: new ReadableStream<Uint8Array>(),
      writable: new WritableStream<Uint8Array>(),
      close: () => {},
    };

    await expect(connectNfs3({ host: "10.0.0.2", connect: () => silent, path: "/srv", timeout: 10 }))
      .rejects.toThrow("RPC call timed out");
  });

  it("applies the timeout to opening connections", async () => {
    const connect = () => new Promise<RpcSocket>(() => {});

    await expect(connectNfs3({ host: "10.0.0.2", connect, path: "/srv", timeout: 10 }))
      .rejects.toThrow("Connect timed out");
  });

  it("closes a connection that opens after the timeout", async () => {
    const { portmap } = servers();
    let open: ((socket: RpcSocket) => void) | undefined;
    const connect = () => new Promise<RpcSocket>((resolve) => { open = resolve; });

    await expect(connectNfs3({ host: "10.0.0.2", connect, path: "/srv", timeout: 10 }))
      .rejects.toThrow("Connect timed out");
    open!(portmap);

    await vi.waitFor(() => expect(portmap.closed).toBe(true));
  });

  it("passes connection errors through", async () => {
    const connect = () => Promise.reject(new Error("ECONNREFUSED"));

    await expect(connectNfs3({ host: "10.0.0.2", connect, path: "/srv", timeout: 10 }))
      .rejects.toThrow("ECONNREFUSED");
  });

  it("rejects an invalid maximum record size instead of using the default", async () => {
    const { connect } = servers();

    await expect(connectNfs3({ host: "10.0.0.2", connect, path: "/srv", maxRecordSize: 0 }))
      .rejects.toThrow("RPC max record size invalid");
  });
});
