import { MOUNT_PROGRAM } from "../mount/common.js";
import { getPort, PORTMAP_PORT } from "../portmap.js";
import type { RpcOpaqueAuth } from "../rpc/auth.js";
import { RpcClient, type RpcClientOptions, type RpcSocket } from "../rpc/client.js";
import { withTimeout } from "../timeout.js";

const NFS_PORT = 2049;

export type ConnectOptions = {
  /** Server IP or hostname. */
  host: string;
  /**
   * Opens a TCP connection to a `host:port` address, such as `connect()` on a
   * Workers VPC Network binding or from `cloudflare:sockets`.
   */
  connect: (address: string) => RpcSocket | Promise<RpcSocket>;
  /** Exported directory path on the server. */
  path: string;
  /** Credential for every call; most servers require AUTH_SYS. */
  credential?: RpcOpaqueAuth;
  /** Defaults to 2049. */
  nfsPort?: number;
  /** Looked up through the portmapper when omitted. */
  mountPort?: number;
  /** Largest accepted reply in bytes. Defaults to 2 MiB. */
  maxRecordSize?: number;
  /** Milliseconds per connection attempt or RPC call. No limit by default. */
  timeout?: number;
};

export async function connectExport(
  options: ConnectOptions,
  mountVersion: number,
  mount: (rpc: RpcClient, path: string) => Promise<{ handle: Uint8Array }>,
): Promise<{ rpc: RpcClient; handle: Uint8Array }> {
  const rpcOptions: RpcClientOptions = {};

  if (options.credential) {
    rpcOptions.credential = options.credential;
  }

  // Reject 0 or NaN rather than silently using the default.
  if (options.maxRecordSize !== undefined) {
    rpcOptions.maxRecordSize = options.maxRecordSize;
  }

  if (options.timeout !== undefined) {
    rpcOptions.timeout = options.timeout;
  }

  const openClient = async (port: number): Promise<RpcClient> => {
    const pending = Promise.resolve(options.connect(address(options.host, port)));
    const ready = pending.then(async (socket) => {
      await socket.opened;
      return socket;
    });

    try {
      const socket = await (options.timeout === undefined
        ? ready
        : withTimeout(ready, options.timeout, "Connection timed out"));
      return new RpcClient(socket, rpcOptions);
    } catch (error) {
      // The adapter may still return a socket after the timeout.
      pending.then((socket) => socket.close?.()).catch(() => {});
      throw error;
    }
  };

  const withClient = async <T>(port: number, use: (rpc: RpcClient) => Promise<T>): Promise<T> => {
    const rpc = await openClient(port);

    try {
      return await use(rpc);
    } finally {
      await rpc.close();
    }
  };

  const mountPort = options.mountPort ??
    (await withClient(PORTMAP_PORT, (rpc) => getPort(rpc, MOUNT_PROGRAM, mountVersion)));
  const { handle } = await withClient(mountPort, (rpc) => mount(rpc, options.path));
  const rpc = await openClient(options.nfsPort ?? NFS_PORT);

  return { rpc, handle };
}

// IPv6 literals need brackets so the port separator is unambiguous.
function address(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}
