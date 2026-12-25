import { describe, expect, it } from "vitest";
import { authSys, RpcAuthFlavor } from "../../../src/rpc/auth.js";
import { RpcClient, RpcError } from "../../../src/rpc/client.js";
import { RpcAcceptStatus, RpcReplyStatus } from "../../../src/rpc/reply.js";
import { fakeServer } from "../helpers/server.js";

describe("RpcClient", () => {
  it("sends the call and returns a reader positioned at the results", async () => {
    const server = fakeServer((call, results) => {
      results.writeUint32(call.args.readUint32() + 1);
    });
    const client = new RpcClient(server);

    const reader = await client.call(100003, 3, 7, (writer) => writer.writeUint32(41));

    expect(reader.readUint32()).toBe(42);
    expect(server.calls[0]).toMatchObject({ program: 100003, version: 3, procedure: 7 });
    expect(server.calls[0]?.credential.flavor).toBe(RpcAuthFlavor.None);
  });

  it("sends the configured credential", async () => {
    const server = fakeServer(() => {});
    const credential = authSys({ uid: 1000, gid: 1000 });
    const client = new RpcClient(server, { credential });

    await client.call(1, 1, 0);

    expect(server.calls[0]?.credential).toEqual(credential);
  });

  it("runs concurrent calls in order", async () => {
    const server = fakeServer((call, results) => {
      results.writeUint32(call.procedure);
    });
    const client = new RpcClient(server);

    const replies = await Promise.all([1, 2, 3].map((procedure) => client.call(1, 1, procedure)));

    expect(replies.map((reply) => reply.readUint32())).toEqual([1, 2, 3]);
  });

  it("keeps serving calls after a failed one", async () => {
    const server = fakeServer((call) => (call.procedure === 1 ? [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] : undefined));
    const client = new RpcClient(server);

    await expect(client.call(1, 1, 1)).rejects.toThrow(RpcError);
    await expect(client.call(1, 1, 2)).resolves.toBeDefined();
  });

  it.each([
    [RpcAcceptStatus.ProgramUnavailable, "RPC program unavailable", []],
    [RpcAcceptStatus.ProgramMismatch, "RPC program version mismatch", [0, 0, 0, 2, 0, 0, 0, 3]],
    [RpcAcceptStatus.ProcedureUnavailable, "RPC procedure unavailable", []],
    [RpcAcceptStatus.GarbageArguments, "RPC garbage arguments", []],
    [RpcAcceptStatus.SystemError, "RPC system error", []],
  ])("rejects accept status %i", async (status, message, extra) => {
    const client = new RpcClient(fakeServer(() => [
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, 0,
      0, 0, 0, status,
      ...extra,
    ]));

    const error = await client.call(1, 1, 0).catch((error: unknown) => error);

    expect(error).toBeInstanceOf(RpcError);
    expect(error).toHaveProperty("message", message);
    expect(error).toHaveProperty("reply.acceptStatus", status);
  });

  it("rejects a denied reply", async () => {
    const client = new RpcClient(fakeServer(() => [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 5]));

    const error = await client.call(1, 1, 0).catch((error: unknown) => error);

    expect(error).toHaveProperty("message", "RPC call denied");
    expect(error).toHaveProperty("reply.status", RpcReplyStatus.Denied);
    expect(error).toHaveProperty("reply.authStatus", 5);
  });

  it("rejects a reply with another XID", async () => {
    const server = fakeServer(() => {});
    const write = server.writable;
    // Corrupt the XID the server echoes back.
    server.writable = new WritableStream<Uint8Array>({
      async write(record) {
        const copy = record.slice();
        copy[7] = (copy[7]! + 1) & 0xff;
        const writer = write.getWriter();
        await writer.write(copy);
        writer.releaseLock();
      },
    });
    const client = new RpcClient(server);

    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC xid mismatch");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection unusable");
  });

  it("refuses further calls after a record it could not read", async () => {
    const server = fakeServer((call, results) => {
      results.writeFixedOpaque(new Uint8Array(64));
    });
    const client = new RpcClient(server, { maxRecordSize: 32 });

    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC record too large");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection unusable");
    expect(server.calls).toHaveLength(1);
  });

  it("returns replies that arrive within the timeout", async () => {
    const server = fakeServer((call, results) => results.writeUint32(7));
    const client = new RpcClient(server, { timeout: 1000 });

    expect((await client.call(1, 1, 0)).readUint32()).toBe(7);
  });

  it("times out and refuses further calls when the server does not reply", async () => {
    const silent = { readable: new ReadableStream<Uint8Array>(), writable: new WritableStream<Uint8Array>() };
    const client = new RpcClient(silent, { timeout: 10 });

    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC call timed out");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection unusable");
  });

  it("closes the socket", async () => {
    const server = fakeServer(() => {});

    await new RpcClient(server).close();

    expect(server.closed).toBe(true);
  });
});
