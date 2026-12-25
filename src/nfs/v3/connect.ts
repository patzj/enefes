import { MOUNT_V3, mount } from "../../mount/v3.js";
import { connectExport, type ConnectOptions } from "../connect.js";
import { Nfs3Client } from "./client.js";

export type ConnectNfs3Options = ConnectOptions;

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
  const { rpc, handle } = await connectExport(options, MOUNT_V3, mount);
  return new Nfs3Client(rpc, handle);
}
