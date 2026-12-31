import { describe, expect, it } from "vitest";
import { authSys, connectNfs2, Nfs2Client, type RpcSocket } from "../../../../src/index.js";
import { fakeServer } from "../../helpers/server.js";

const root = new Uint8Array(32).fill(19);

function servers() {
  const portmap = fakeServer((_, results) => results.writeUint32(20048));
  const mountd = fakeServer((_, results) => {
    results.writeUint32(0);
    results.writeFixedOpaque(root);
  });
  const nfsd = fakeServer((_, results) => {
    results.writeEnum(0);
    results.writeBool(false);
    results.writeBool(true);
  });
  const ports: Record<string, RpcSocket> = { 111: portmap, 20048: mountd, 2049: nfsd, 3050: nfsd };
  const addresses: string[] = [];
  const connect = (address: string) => {
    addresses.push(address);
    return ports[address.slice(address.lastIndexOf(":") + 1)]!;
  };
  return { connect, addresses, portmap, mountd, nfsd };
}

describe("connectNfs2", () => {
  it("discovers MOUNT v1 over TCP and hands off to NFSv2", async () => {
    const { connect, addresses, portmap, mountd, nfsd } = servers();
    const credential = authSys({ uid: 123, gid: 456 });
    const client = await connectNfs2({ host: "nas", path: "/media", connect, credential });
    expect(client).toBeInstanceOf(Nfs2Client);
    expect(client.root).toEqual(root);
    expect(addresses).toEqual(["nas:111", "nas:20048", "nas:2049"]);
    const args = portmap.calls[0]!.args;
    expect(args.readFixedArray(4, () => args.readUint32())).toEqual([100005, 1, 6, 0]);
    expect(mountd.calls[0]).toMatchObject({ version: 1, credential });
    expect(mountd.calls[0]!.args.readString()).toBe("/media");
    expect(portmap.closed && mountd.closed).toBe(true);
    expect(nfsd.closed).toBe(false);
    expect(await client.readdir(root)).toEqual([]);
    expect(nfsd.calls[0]).toMatchObject({ program: 100003, version: 2, credential });
    await client.close();
    expect(nfsd.closed).toBe(true);
  });

  it("honors explicit ports and IPv6 addresses", async () => {
    const { connect, addresses } = servers();
    const client = await connectNfs2({
      host: "::1", path: "/", connect, mountPort: 20048, nfsPort: 3050,
    });
    expect(addresses).toEqual(["[::1]:20048", "[::1]:3050"]);
    await client.close();
  });

  it("closes mountd on failure", async () => {
    const server = fakeServer((_, results) => results.writeUint32(13));
    await expect(connectNfs2({ host: "nas", path: "/", connect: () => server, mountPort: 1 }))
      .rejects.toThrow("MOUNT failed: Access");
    expect(server.closed).toBe(true);
  });

  it("closes the socket if RPC setup fails", async () => {
    const { connect, portmap } = servers();
    await expect(connectNfs2({ host: "nas", path: "/", connect, maxRecordSize: 0 }))
      .rejects.toThrow("RPC max record size invalid");
    expect(portmap.closed).toBe(true);
  });

  it("closes a socket that times out while opening", async () => {
    const server = fakeServer(() => {});
    server.opened = new Promise(() => {});
    await expect(connectNfs2({ host: "nas", path: "/", connect: () => server, timeout: 10 }))
      .rejects.toThrow("Connection timed out");
    expect(server.closed).toBe(true);
  });
});
