import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MountStatus } from "../../../../src/mount/v3.js";
import { connectNfs3 } from "../../../../src/nfs/v3/connect.js";
import { Nfs3Status } from "../../../../src/nfs/v3/types.js";
import { authSys } from "../../../../src/rpc/auth.js";
import type { RpcSocket } from "../../../../src/rpc/client.js";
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

  it("preserves the mount failure when close rejects", async () => {
    const mountd = fakeServer((_, results) => results.writeEnum(MountStatus.Access));
    const close = vi.fn(async () => { throw new Error("Close failed"); });
    const connect = () => ({ ...mountd, close });
    await expect(connectNfs3({ host: "nas", connect, path: "/srv", mountPort: 1 }))
      .rejects.toMatchObject({ name: "MountError", status: MountStatus.Access });
    expect(close).toHaveBeenCalledOnce();
    expect(mountd.readable.locked || mountd.writable.locked).toBe(false);
  });

  it("preserves portmapper errors when close throws", async () => {
    const portmap = fakeServer((_, results) => results.writeUint32(0));
    const close = vi.fn(() => { throw new Error("Close failed"); });
    const connect = () => ({ ...portmap, close });
    await expect(connectNfs3({ host: "nas", connect, path: "/srv" }))
      .rejects.toThrow("RPC program not registered");
    expect(close).toHaveBeenCalledOnce();
  });

  it("reports a close failure after successful discovery", async () => {
    const { portmap } = servers();
    const failure = new Error("Close failed");
    const connect = vi.fn(() => ({ ...portmap, close: async () => { throw failure; } }));
    await expect(connectNfs3({ host: "nas", connect, path: "/srv" })).rejects.toBe(failure);
    expect(connect).toHaveBeenCalledOnce();
  });

  it("rejects an invalid timeout before connecting", async () => {
    const { connect, addresses } = servers();
    await expect(connectNfs3({ host: "nas", connect, path: "/srv", timeout: 0 }))
      .rejects.toThrow("RPC timeout invalid");
    expect(addresses).toEqual([]);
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

  it("rejects an invalid maximum record size instead of using the default", async () => {
    const { connect } = servers();

    await expect(connectNfs3({ host: "10.0.0.2", connect, path: "/srv", maxRecordSize: 0 }))
      .rejects.toThrow("RPC max record size invalid");
  });
});

describe("connectNfs3 connection readiness", () => {
  const options = { host: "10.0.0.2", path: "/srv", timeout: 10 };

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("times out while waiting for the adapter", async () => {
    const connect = () => new Promise<RpcSocket>(() => {});
    const result = connectNfs3({ ...options, connect });

    const failure = expect(result).rejects.toThrow("Connection timed out");
    await vi.advanceTimersByTimeAsync(10);
    await failure;
  });

  it("closes a socket returned after the timeout", async () => {
    const { portmap } = servers();
    const close = vi.spyOn(portmap, "close");
    const connect = () => new Promise<RpcSocket>((resolve) => setTimeout(resolve, 20, portmap));
    const result = connectNfs3({ ...options, connect });

    const failure = expect(result).rejects.toThrow("Connection timed out");
    await vi.advanceTimersByTimeAsync(10);
    await failure;
    await vi.advanceTimersByTimeAsync(10);
    expect(close).toHaveBeenCalledOnce();
    expect(portmap.calls).toHaveLength(0);
  });

  it("cancels and aborts late sockets without an adapter close method", async () => {
    const cancel = vi.fn();
    const abort = vi.fn();
    const socket = {
      readable: new ReadableStream<Uint8Array>({ cancel }),
      writable: new WritableStream<Uint8Array>({ abort }),
    };
    const connect = () => new Promise<RpcSocket>((resolve) => setTimeout(resolve, 20, socket));
    const failure = expect(connectNfs3({ ...options, connect })).rejects.toThrow("Connection timed out");
    await vi.advanceTimersByTimeAsync(20);
    await failure;
    expect(cancel).toHaveBeenCalledOnce();
    expect(abort).toHaveBeenCalledOnce();
  });

  it("shares one deadline between the adapter and socket readiness", async () => {
    const { mountd } = servers();
    const socket = { ...mountd, opened: new Promise(() => {}) };
    const connect = () => new Promise<RpcSocket>((resolve) => setTimeout(resolve, 6, socket));
    const result = connectNfs3({ ...options, connect, mountPort: 20048 });

    const failure = expect(result).rejects.toThrow("Connection timed out");
    await vi.advanceTimersByTimeAsync(10);
    await failure;
    expect(mountd.closed).toBe(true);
    expect(mountd.calls).toHaveLength(0);
  });

  it("gives each connection its own deadline, including the final NFS socket", async () => {
    const { connect, nfsd } = servers();
    const result = connectNfs3({
      ...options,
      connect(address) {
        const socket = connect(address);
        const delay = socket === nfsd ? 20 : 8;
        return { ...socket, opened: new Promise<void>((resolve) => setTimeout(resolve, delay)) };
      },
    });

    const failure = expect(result).rejects.toThrow("Connection timed out");
    await vi.advanceTimersByTimeAsync(25);
    expect(nfsd.closed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await failure;
    expect(nfsd.closed).toBe(true);
  });

  it("waits for the final socket to open even without a timeout", async () => {
    const { connect, nfsd } = servers();
    const opened = new Promise<void>((resolve) => setTimeout(resolve, 100));
    const result = connectNfs3({
      host: options.host,
      path: options.path,
      connect(address) {
        const socket = connect(address);
        return socket === nfsd ? { ...socket, opened } : socket;
      },
    });

    await vi.advanceTimersByTimeAsync(99);
    expect(nfsd.readable.locked).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const client = await result;
    expect(nfsd.readable.locked).toBe(true);
    await client.close();
  });

  it("preserves adapter errors", async () => {
    const error = new Error("Connection refused");
    const connect = () => { throw error; };

    await expect(connectNfs3({ ...options, connect })).rejects.toBe(error);
    await expect(connectNfs3({ ...options, connect: () => Promise.reject(error) })).rejects.toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("preserves the readiness error when closing also fails", async () => {
    const { portmap } = servers();
    const error = new Error("Connection refused");
    const close = vi.fn(() => Promise.reject(new Error("Close failed")));
    const connect = () => ({ ...portmap, opened: Promise.reject(error), close });

    await expect(connectNfs3({ ...options, connect })).rejects.toBe(error);
    expect(close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
