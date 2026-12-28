import { describe, expect, it, vi } from "vitest";
import { authSys, RpcAuthFlavor } from "../../../src/rpc/auth.js";
import { RpcClient, RpcError } from "../../../src/rpc/client.js";
import { RpcAcceptStatus, RpcReplyStatus } from "../../../src/rpc/reply.js";
import { fakeServer, signal } from "../helpers/server.js";

describe("RpcClient", () => {
  it("validates options before taking either lock", () => {
    const server = fakeServer(() => {});
    for (const timeout of [0, -1, 1.5, 0x80000000, NaN, Infinity]) {
      expect(() => new RpcClient(server, { timeout })).toThrow("RPC timeout invalid");
    }
    for (const maxRecordSize of [0, -1, 1.5, NaN, Infinity]) {
      expect(() => new RpcClient(server, { maxRecordSize })).toThrow("RPC max record size invalid");
    }
    const credential = { flavor: RpcAuthFlavor.Sys, body: new Uint8Array(401) };
    expect(() => new RpcClient(server, { credential })).toThrow("RPC auth body too large");
    expect(server.readable.locked || server.writable.locked).toBe(false);
  });

  it("releases the reader when the writer is already locked", () => {
    const server = fakeServer(() => {});
    const writer = server.writable.getWriter();
    expect(() => new RpcClient(server)).toThrow(TypeError);
    expect(server.readable.locked).toBe(false);
    expect(server.writable.locked).toBe(true);
    writer.releaseLock();
  });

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
    await expect(client.call(1, 1, -1)).rejects.toThrow(RangeError);
    await expect(client.call(1, 1, 2)).resolves.toBeDefined();
    expect(server.closed).toBe(false);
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
    expect(server.closed).toBe(true);
    expect(server.readable.locked || server.writable.locked).toBe(false);
  });

  it("refuses further calls after a record it could not read", async () => {
    const server = fakeServer((call, results) => {
      results.writeFixedOpaque(new Uint8Array(64));
    });
    const client = new RpcClient(server, { maxRecordSize: 32 });

    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC record too large");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection unusable");
    expect(server.calls).toHaveLength(1);
    expect(server.closed).toBe(true);
    expect(server.readable.locked || server.writable.locked).toBe(false);
  });

  it("returns replies that arrive within the timeout", async () => {
    const server = fakeServer((call, results) => results.writeUint32(7));
    const client = new RpcClient(server, { timeout: 1000 });

    expect((await client.call(1, 1, 0)).readUint32()).toBe(7);
  });

  it("times out and refuses further calls without waiting for a stalled close", async () => {
    const closed = signal();
    const cancel = vi.fn(() => closed.promise);
    const abort = vi.fn();
    const silent = {
      readable: new ReadableStream<Uint8Array>({ cancel }),
      writable: new WritableStream<Uint8Array>({ abort }),
    };
    const client = new RpcClient(silent, { timeout: 10 });

    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC call timed out");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection unusable");
    closed.resolve();
    await client.close();
    expect(cancel).toHaveBeenCalledOnce();
    expect(abort).toHaveBeenCalledOnce();
    expect(silent.readable.locked || silent.writable.locked).toBe(false);
  });

  it("closes once, rejects queued and future calls, and releases both locks", async () => {
    const server = fakeServer(() => {});
    const close = vi.spyOn(server, "close");
    const client = new RpcClient(server, { timeout: 0x7fffffff });
    const queued = client.call(1, 1, 0);
    const first = client.close();
    const second = client.close();
    await expect(queued).rejects.toThrow("RPC connection closed");
    await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection closed");
    await Promise.all([first, second, client.close()]);
    expect(close).toHaveBeenCalledOnce();
    expect(server.calls).toHaveLength(0);
    expect(server.readable.locked || server.writable.locked).toBe(false);
  });

  it("rejects without sending when writeArgs closes the client", async () => {
    const closed = signal();
    const server = fakeServer(() => {});
    const client = new RpcClient({
      readable: server.readable,
      writable: server.writable,
      close: () => closed.promise,
    });

    const call = client.call(1, 1, 0, () => { void client.close(); });

    await expect(call).rejects.toThrow("RPC connection closed");
    expect(server.calls).toHaveLength(0);
    closed.resolve();
    await client.close();
  });

  it("rejects when closed after the reply arrives but before the call resumes", async () => {
    const client = new RpcClient(fakeServer(() => {}), { timeout: 1000 });
    // The timer is cleared exactly in that window.
    const clear = globalThis.clearTimeout;
    const spy = vi.spyOn(globalThis, "clearTimeout").mockImplementationOnce((timer) => {
      clear(timer);
      void client.close();
    });

    try {
      await expect(client.call(1, 1, 0)).rejects.toThrow("RPC connection closed");
      expect(spy).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });

  it("closes once when the adapter closes the client again", async () => {
    const server = fakeServer(() => {});
    // Not awaited: the inner close shares the promise this one settles.
    const close = vi.fn(() => { void client.close(); });
    const client: RpcClient = new RpcClient({
      readable: server.readable,
      writable: server.writable,
      close,
    });

    await client.close();

    expect(close).toHaveBeenCalledOnce();
    expect(server.readable.locked || server.writable.locked).toBe(false);
  });

  it("unblocks calls during a stalled write even when cleanup is pending", async () => {
    const started = signal();
    const written = signal();
    const closed = signal();
    const write = vi.fn(() => {
      started.resolve();
      return written.promise;
    });
    const close = vi.fn(() => closed.promise);
    const socket = {
      readable: new ReadableStream<Uint8Array>(),
      writable: new WritableStream<Uint8Array>({ write }),
      close,
    };
    const client = new RpcClient(socket);
    const active = client.call(1, 1, 1);
    const queued = client.call(1, 1, 2);
    await started.promise;
    const closing = client.close();
    await expect(active).rejects.toThrow("RPC connection closed");
    await expect(queued).rejects.toThrow("RPC connection closed");
    await expect(client.call(1, 1, 3)).rejects.toThrow("RPC connection closed");
    // Workers cannot release a reader while a read is pending, so locks outlast the close.
    expect(socket.readable.locked && socket.writable.locked).toBe(true);
    written.resolve();
    closed.resolve();
    await closing;
    expect(socket.readable.locked || socket.writable.locked).toBe(false);
    expect(write).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("preserves a write error and shares the failed cleanup across later closes", async () => {
    const failure = new Error("Write failed");
    const closeError = new Error("Close failed");
    const close = vi.fn(async () => { throw closeError; });
    const socket = {
      readable: new ReadableStream<Uint8Array>(),
      writable: new WritableStream<Uint8Array>({ write() { throw failure; } }),
      close,
    };
    const client = new RpcClient(socket);
    const active = client.call(1, 1, 1);
    const queued = client.call(1, 1, 2);
    await expect(active).rejects.toBe(failure);
    await expect(queued).rejects.toThrow("RPC connection unusable");
    await expect(client.close()).rejects.toBe(closeError);
    await expect(client.close()).rejects.toBe(closeError);
    expect(close).toHaveBeenCalledOnce();
    expect(socket.readable.locked || socket.writable.locked).toBe(false);
  });
});
