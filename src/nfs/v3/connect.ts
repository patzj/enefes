import { MOUNT_PROGRAM, MOUNT_V3, mount } from "../../mount/v3.js";
import { getPort, PORTMAP_PORT } from "../../portmap.js";
import type { RpcOpaqueAuth } from "../../rpc/auth.js";
import { RpcClient, type RpcClientOptions, type RpcSocket, withTimeout } from "../../rpc/client.js";
import { Nfs3Client } from "./client.js";
import { NFS_PORT } from "./types.js";

export type ConnectNfs3Options = {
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
  /**
   * Milliseconds to wait for each connection to open and for each reply.
   * Waits indefinitely when omitted.
   */
  timeout?: number;
};

/**
 * Mounts an export and connects to its NFSv3 server. The portmapper and mount
 * connections are closed once the root handle is known.
 *
 * @param options - Server address, connection, export path, and credential settings.
 * @returns A client rooted at the exported directory.
 * @throws MountError if the server refuses the mount.
 * @throws RpcError if a server does not accept a call.
 */
export async function connectNfs3(options: ConnectNfs3Options): Promise<Nfs3Client> {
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

  // An unreachable host that drops packets would otherwise wait for the
  // runtime's own connect limit (75 s on macOS) instead of the timeout.
  const open = async (port: number): Promise<RpcSocket> => {
    const pending = Promise.resolve(options.connect(address(options.host, port)));

    try {
      return await withTimeout(pending, options.timeout, "Connect timed out");
    } catch (error) {
      // The connection may still open after the timeout; close it rather
      // than leak it. Nobody awaits this, so a failed connect or close is
      // ignored instead of becoming an unhandled rejection.
      pending.then((socket) => socket.close?.()).catch(() => {});
      throw error;
    }
  };

  const withClient = async <T>(port: number, use: (rpc: RpcClient) => Promise<T>): Promise<T> => {
    const rpc = new RpcClient(await open(port), rpcOptions);

    try {
      return await use(rpc);
    } finally {
      await rpc.close();
    }
  };

  const mountPort = options.mountPort ??
    (await withClient(PORTMAP_PORT, (rpc) => getPort(rpc, MOUNT_PROGRAM, MOUNT_V3)));
  const { handle } = await withClient(mountPort, (rpc) => mount(rpc, options.path));
  const socket = await open(options.nfsPort ?? NFS_PORT);

  return new Nfs3Client(new RpcClient(socket, rpcOptions), handle);
}

// IPv6 literals need brackets so the port separator is unambiguous.
function address(host: string, port: number): string {
  return host.includes(":") ? `[${host}]:${port}` : `${host}:${port}`;
}
