import { checkTimeout, withTimeout } from "../timeout.js";
import { XdrReader } from "../xdr/reader.js";
import XdrWriter from "../xdr/writer.js";
import { checkRpcOpaqueAuth, RpcAuthFlavor, type RpcOpaqueAuth } from "./auth.js";
import { writeRpcCallMessage } from "./call.js";
import { checkMaxRecordSize, frameRecord, RecordReader } from "./record.js";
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
  /** Resolves when the connection opens. */
  opened?: Promise<unknown>;
  close?: () => unknown;
};

/** Close an adapter after releasing any locks owned by the client. */
export async function closeSocket(socket: RpcSocket): Promise<void> {
  if (socket.close) {
    await socket.close();
  } else {
    await Promise.all([socket.readable.cancel(), socket.writable.abort()]);
  }
}

export type RpcClientOptions = {
  credential?: RpcOpaqueAuth;
  /** Largest accepted reply in bytes. Defaults to 2 MiB. */
  maxRecordSize?: number;
  /** Whole milliseconds per call, 1 through 2,147,483,647. No limit by default. */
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
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private readonly records: RecordReader;
  private readonly writer: WritableStreamDefaultWriter<Uint8Array>;
  private readonly credential: RpcOpaqueAuth;
  private readonly timeout: number | undefined;
  private xid: number;
  private queue: Promise<unknown> = Promise.resolve();
  private shutdown: { error: Error; done: Promise<void> } | undefined;
  private interrupt: ((error: Error) => void) | undefined;

  /**
   * Creates a client that sends calls over a connected socket.
   *
   * @param socket - Connected stream; the client takes its reader and writer.
   * @param options - Credential for every call, maximum reply size, and timeout.
   * @throws RangeError if the record size, timeout, or credential is invalid.
   * @throws TypeError if the credential body is not a Uint8Array.
   */
  constructor(
    private readonly socket: RpcSocket,
    options: RpcClientOptions = {},
  ) {
    const { maxRecordSize } = options;
    if (maxRecordSize !== undefined) {
      checkMaxRecordSize(maxRecordSize);
    }
    this.credential = options.credential ?? AUTH_NONE;
    checkRpcOpaqueAuth(this.credential);
    this.timeout = options.timeout;
    if (this.timeout !== undefined) {
      checkTimeout(this.timeout);
    }
    // A random start avoids matching stale replies across reconnects.
    this.xid = crypto.getRandomValues(new Uint32Array(1))[0]!;

    this.reader = socket.readable.getReader();
    try {
      this.records = new RecordReader(this.reader, maxRecordSize);
      this.writer = socket.writable.getWriter();
    } catch (error) {
      this.reader.releaseLock();
      throw error;
    }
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
    if (this.shutdown) {
      return Promise.reject(this.shutdown.error);
    }
    const result = this.queue.then(() =>
      this.send(program, version, procedure, writeArgs),
    );
    this.queue = result.catch(() => {});
    return result;
  }

  /** Permanently stops calls and closes the underlying socket once. */
  close(): Promise<void> {
    return this.stop("RPC connection closed");
  }

  private stop(message: string): Promise<void> {
    if (!this.shutdown) {
      const error = new Error(message);
      const done = Promise.resolve().then(() => {
        this.reader.releaseLock();
        this.writer.releaseLock();
        return closeSocket(this.socket);
      });
      this.shutdown = { error, done };
      this.interrupt?.(error);
    }
    return this.shutdown.done;
  }

  private checkOpen(): void {
    if (this.shutdown) {
      throw this.shutdown.error;
    }
  }

  private async send(
    program: number,
    version: number,
    procedure: number,
    writeArgs: (writer: XdrWriter) => void,
  ): Promise<XdrReader> {
    this.checkOpen();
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
    this.checkOpen();

    // A failed write or record read can leave the stream mid-record, and a
    // mismatched XID means replies are out of step. Later calls would then
    // parse unrelated bytes, possibly file data, as replies. A late reply
    // after a timeout would do the same.
    let record: Uint8Array;
    try {
      // Releasing a writer does not interrupt an outstanding write. Let close
      // unblock the queue even when the adapter never settles that write.
      const interrupted = new Promise<never>((_, reject) => {
        this.interrupt = reject;
      });
      const exchange = Promise.race([
        interrupted,
        this.writer.write(frameRecord(writer.bytes())).then(() => {
          this.checkOpen();
          return this.records.read();
        }),
      ]);
      record = await (this.timeout === undefined
        ? exchange
        : withTimeout(exchange, this.timeout, "RPC call timed out"));
    } catch (error) {
      this.stop("RPC connection unusable").catch(() => {});
      throw error;
    } finally {
      this.interrupt = undefined;
    }

    this.checkOpen();
    const reader = new XdrReader(record);
    const reply = readRpcReplyMessage(reader);

    if (reply.xid !== xid) {
      this.stop("RPC connection unusable").catch(() => {});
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
