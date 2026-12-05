import { MOUNT_PROGRAM, MOUNT_V3, mount } from "../../mount/v3";
import { getPort, PORTMAP_PORT } from "../../portmap";
import type { RpcOpaqueAuth } from "../../rpc/auth";
import { RpcClient, type RpcClientOptions, type RpcSocket } from "../../rpc/client";
import { Nfs3Client } from "./client";
import { NFS_PORT } from "./types";

export type ConnectNfs3Options = {
  /** Opens a TCP connection to the server on the given port. */
  connect: (port: number) => RpcSocket | Promise<RpcSocket>;
  /** Exported directory path on the server. */
  path: string;
  /** Credential for every call; most servers require AUTH_SYS. */
  credential?: RpcOpaqueAuth;
  /** Defaults to 2049. */
  nfsPort?: number;
  /** Looked up through the portmapper when omitted. */
  mountPort?: number;
  maxRecordSize?: number;
};

/**
 * Mounts an export and connects to its NFSv3 server. The portmapper and mount
 * connections are closed once the root handle is known.
 *
 * @param options - Connection, export path, and credential settings.
 * @returns A client rooted at the exported directory.
 * @throws MountError if the server refuses the mount.
 * @throws RpcError if a server does not accept a call.
 */
export async function connectNfs3(options: ConnectNfs3Options): Promise<Nfs3Client> {
  const rpcOptions: RpcClientOptions = {};

  if (options.credential) {
    rpcOptions.credential = options.credential;
  }

  if (options.maxRecordSize) {
    rpcOptions.maxRecordSize = options.maxRecordSize;
  }

  const withClient = async <T>(port: number, use: (rpc: RpcClient) => Promise<T>): Promise<T> => {
    const rpc = new RpcClient(await options.connect(port), rpcOptions);

    try {
      return await use(rpc);
    } finally {
      await rpc.close();
    }
  };

  const mountPort = options.mountPort ??
    (await withClient(PORTMAP_PORT, (rpc) => getPort(rpc, MOUNT_PROGRAM, MOUNT_V3)));
  const { handle } = await withClient(mountPort, (rpc) => mount(rpc, options.path));
  const socket = await options.connect(options.nfsPort ?? NFS_PORT);

  return new Nfs3Client(new RpcClient(socket, rpcOptions), handle);
}
