import { MOUNT_V1, mountV1 } from "../../mount/v1.js";
import { connectExport, type ConnectOptions } from "../connect.js";
import { Nfs2Client } from "./client.js";

/** @experimental */
export type ConnectNfs2Options = ConnectOptions;

/**
 * Mounts an export and connects to its NFSv2 server. The portmapper and mount
 * connections are closed once the root handle is known.
 *
 * @param options - Server address, connection, export path, and credential settings.
 * @returns A client rooted at the exported directory.
 * @throws MountError if the server refuses the mount.
 * @throws RpcError if a server does not accept a call.
 * @experimental
 */
export async function connectNfs2(options: ConnectNfs2Options): Promise<Nfs2Client> {
  const { rpc, handle } = await connectExport(options, MOUNT_V1, mountV1);
  return new Nfs2Client(rpc, handle);
}
