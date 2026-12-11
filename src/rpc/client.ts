import { XdrReader } from "../xdr/reader.js";
import XdrWriter from "../xdr/writer.js";
import { RpcAuthFlavor, type RpcOpaqueAuth } from "./auth.js";
import { writeRpcCallMessage } from "./call.js";
import { frameRecord, RecordReader } from "./record.js";
import {
  RpcAcceptStatus,
  type RpcReplyBody,
  RpcReplyStatus,
  readRpcReplyMessage,
} from "./reply.js";

/**
 * A connected byte stream, such as the socket returned by `connect()` on a
 * Workers VPC Network binding or from `cloudflare:sockets`. Runtime-specific
 * sockets can be adapted to this shape.
 */
export type RpcSocket = {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close?: () => unknown;
};

export type RpcClientOptions = {
  credential?: RpcOpaqueAuth;
  /** Largest accepted reply in bytes. Defaults to 2 MiB. */
  maxRecordSize?: number;
  /** Milliseconds to wait for each reply. Waits indefinitely when omitted. */
  timeout?: number;
};

// Call arguments are small (file handles, names, paths); bulk data only flows
// in replies, so a fixed buffer keeps encoding simple.
const CALL_BUFFER_SIZE = 4096;

const AUTH_NONE: RpcOpaqueAuth = {
  flavor: RpcAuthFlavor.None,
  body: new Uint8Array(),
};

export class RpcError extends Error {
  override name = "RpcError";

  /**
   * @param message - Short description of the failure.
   * @param reply - The unsuccessful reply body.
   */
  constructor(message: string, readonly reply: RpcReplyBody) {
    super(message);
  }
}

export class RpcClient {
  private readonly records: RecordReader;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
  private readonly credential: RpcOpaqueAuth;
  private readonly timeout: number | undefined;
  private xid: number;
  private queue: Promise<unknown> = Promise.resolve();
  private broken = false;

  /**
   * Creates a client that sends calls over a connected socket.
   *
   * @param socket - Connected stream; the client takes its reader and writer.
   * @param options - Credential for every call, maximum reply size, and timeout.
   * @throws RangeError if maxRecordSize is not a positive safe integer.
   */
  constructor(
    private readonly socket: RpcSocket,
    options: RpcClientOptions = {},
  ) {
    this.records = new RecordReader(
      socket.readable.getReader(),
      options.maxRecordSize,
    );
    this.writer = socket.writable.getWriter();
    this.credential = options.credential ?? AUTH_NONE;
    this.timeout = options.timeout;
    // A random start avoids matching stale replies across reconnects.
    this.xid = crypto.getRandomValues(new Uint32Array(1))[0]!;
  }

  /**
   * Sends a call and waits for its reply. Calls run one at a time, in order.
   *
   * @param program - RPC program number.
   * @param version - Program version.
   * @param procedure - Procedure number.
   * @param writeArgs - Appends procedure arguments to the call.
   * @returns A reader positioned at the procedure results.
   * @throws RpcError if the server does not accept the call.
   * @throws RangeError if the reply is malformed or its XID does not match.
   * @throws Error if the reply times out, or an earlier failure left the
   * connection unusable.
   */
  call(
    program: number,
    version: number,
    procedure: number,
    writeArgs: (writer: XdrWriter) => void = () => {},
  ): Promise<XdrReader> {
    const result = this.queue.then(() =>
      this.send(program, version, procedure, writeArgs),
    );
    this.queue = result.catch(() => {});
    return result;
  }

  /** Closes the underlying socket. */
  async close(): Promise<void> {
    await this.socket.close?.();
  }

  private async send(
    program: number,
    version: number,
    procedure: number,
    writeArgs: (writer: XdrWriter) => void,
  ): Promise<XdrReader> {
    if (this.broken) {
      throw new Error("RPC connection unusable");
    }

    const xid = this.nextXid();
    const writer = new XdrWriter(CALL_BUFFER_SIZE);

    writeRpcCallMessage(writer, {
      xid,
      body: {
        program,
        version,
        procedure,
        credential: this.credential,
        verifier: AUTH_NONE,
      },
    });
    writeArgs(writer);

    // A failed write or record read can leave the stream mid-record, and a
    // mismatched XID means replies are out of step. Later calls would then
    // parse unrelated bytes, possibly file data, as replies. A late reply
    // after a timeout would do the same.
    let record: Uint8Array;
    try {
      const exchange = this.writer
        .write(frameRecord(writer.bytes()))
        .then(() => this.records.read());
      record = await withTimeout(exchange, this.timeout, "RPC call timed out");
    } catch (error) {
      this.broken = true;
      throw error;
    }

    const reader = new XdrReader(record);
    const reply = readRpcReplyMessage(reader);

    if (reply.xid !== xid) {
      this.broken = true;
      throw new RangeError("RPC xid mismatch");
    }

    assertSuccess(reply.body);
    return reader;
  }

  private nextXid(): number {
    this.xid = (this.xid + 1) >>> 0;
    return this.xid;
  }
}

/**
 * Waits for a promise, failing if it does not settle in time.
 *
 * @param promise - Work to wait for.
 * @param ms - Milliseconds to wait, or undefined to wait indefinitely.
 * @param message - Error message when the time runs out.
 * @returns The promise's value.
 * @throws Error if the time runs out first.
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  ms: number | undefined,
  message: string,
): Promise<T> {
  if (ms === undefined) {
    return promise;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });

  try {
    return await Promise.race([promise, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Throws unless the reply carries procedure results.
 *
 * @param body - Decoded reply body.
 * @throws RpcError describing why the call was not executed.
 */
function assertSuccess(body: RpcReplyBody): void {
  if (body.status === RpcReplyStatus.Denied) {
    throw new RpcError("RPC call denied", body);
  }

  switch (body.acceptStatus) {
    case RpcAcceptStatus.Success:
      return;
    case RpcAcceptStatus.ProgramUnavailable:
      throw new RpcError("RPC program unavailable", body);
    case RpcAcceptStatus.ProgramMismatch:
      throw new RpcError("RPC program version mismatch", body);
    case RpcAcceptStatus.ProcedureUnavailable:
      throw new RpcError("RPC procedure unavailable", body);
    case RpcAcceptStatus.GarbageArguments:
      throw new RpcError("RPC garbage arguments", body);
    case RpcAcceptStatus.SystemError:
      throw new RpcError("RPC system error", body);
  }
}
