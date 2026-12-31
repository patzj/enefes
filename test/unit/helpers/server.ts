import { RpcAuthFlavor, readRpcOpaqueAuth, type RpcOpaqueAuth } from "../../../src/rpc/auth.js";
import type { RpcSocket } from "../../../src/rpc/client.js";
import { XdrReader } from "../../../src/xdr/reader.js";
import { XdrWriter } from "../../../src/xdr/writer.js";

export type FakeCall = {
  program: number;
  version: number;
  procedure: number;
  credential: RpcOpaqueAuth;
  args: XdrReader;
};

/** Writes successful results to the reply, or returns raw reply body bytes. */
export type FakeHandler = (call: FakeCall, results: XdrWriter) => number[] | void;

/** Coordinates a pending stream operation without relying on timer delays. */
export function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

/**
 * Creates an in-memory socket answering each framed call with the handler.
 * Replies carry the call's XID and an AUTH_NONE verifier.
 */
export function fakeServer(handle: FakeHandler): RpcSocket & { calls: FakeCall[]; closed: boolean } {
  let output!: ReadableStreamDefaultController<Uint8Array>;
  const calls: FakeCall[] = [];

  const socket = {
    calls,
    closed: false,
    readable: new ReadableStream<Uint8Array>({
      start(controller) {
        output = controller;
      },
    }),
    writable: new WritableStream<Uint8Array>({
      write(record) {
        // The client always writes one single-fragment record per call.
        const reader = new XdrReader(record.subarray(4));
        const xid = reader.readUint32();
        reader.readEnum();
        reader.readUint32();
        const program = reader.readUint32();
        const version = reader.readUint32();
        const procedure = reader.readUint32();
        const credential = readRpcOpaqueAuth(reader);
        readRpcOpaqueAuth(reader);
        const call: FakeCall = { program, version, procedure, credential, args: reader };
        calls.push(call);

        const results = new XdrWriter(1 << 20);
        const rawBody = handle(call, results);
        const body = rawBody ?? [
          0, 0, 0, 0,
          0, 0, 0, RpcAuthFlavor.None,
          0, 0, 0, 0,
          0, 0, 0, 0,
          ...results.bytes(),
        ];

        const reply = new XdrWriter(12 + body.length);
        reply.writeUint32(0x80000000 + 8 + body.length);
        reply.writeUint32(xid);
        reply.writeUint32(1);
        reply.writeFixedOpaque(Uint8Array.from(body));
        output.enqueue(reply.bytes().slice());
      },
    }),
    close() {
      socket.closed = true;
    },
  };

  return socket;
}
