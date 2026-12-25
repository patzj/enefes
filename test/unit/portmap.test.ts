import { describe, expect, it } from "vitest";
import { getPort, PORTMAP_PROGRAM, PORTMAP_VERSION } from "../../src/portmap.js";
import { RpcClient } from "../../src/rpc/client.js";
import { fakeServer } from "./helpers/server.js";

describe("getPort", () => {
  it("asks for the TCP port of a program version", async () => {
    const server = fakeServer((call, results) => {
      results.writeUint32(20048);
    });

    const port = await getPort(new RpcClient(server), 100005, 3);

    expect(port).toBe(20048);
    expect(server.calls[0]).toMatchObject({
      program: PORTMAP_PROGRAM,
      version: PORTMAP_VERSION,
      procedure: 3,
    });
    const args = server.calls[0]!.args;
    expect([args.readUint32(), args.readUint32(), args.readUint32(), args.readUint32()])
      .toEqual([100005, 3, 6, 0]);
  });

  it("rejects an unregistered program", async () => {
    const server = fakeServer((call, results) => {
      results.writeUint32(0);
    });

    await expect(getPort(new RpcClient(server), 100005, 3)).rejects.toThrow("RPC program not registered");
  });

  it("rejects a port outside the TCP range", async () => {
    const server = fakeServer((call, results) => {
      results.writeUint32(0x10000);
    });

    await expect(getPort(new RpcClient(server), 100005, 3)).rejects.toThrow("RPC port out of range");
  });
});
