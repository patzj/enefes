import type { RpcClient } from "./rpc/client.js";

// Portmapper version 2 (RFC 1833), the lookup service on port 111.
export const PORTMAP_PORT = 111;
export const PORTMAP_PROGRAM = 100000;
export const PORTMAP_VERSION = 2;

const PMAPPROC_GETPORT = 3;
const IPPROTO_TCP = 6;
const MAX_PORT = 0xffff;

/**
 * Looks up the TCP port of a registered RPC program.
 *
 * @param rpc - Client connected to the portmapper.
 * @param program - RPC program number.
 * @param version - Program version.
 * @returns The port number.
 * @throws Error if the program is not registered.
 * @throws RangeError if the port is not a valid TCP port.
 */
export async function getPort(
  rpc: RpcClient,
  program: number,
  version: number,
): Promise<number> {
  const reader = await rpc.call(
    PORTMAP_PROGRAM,
    PORTMAP_VERSION,
    PMAPPROC_GETPORT,
    (writer) => {
      writer.writeUint32(program);
      writer.writeUint32(version);
      writer.writeUint32(IPPROTO_TCP);
      writer.writeUint32(0);
    },
  );
  const port = reader.readUint32();

  if (port === 0) {
    throw new Error("RPC program not registered");
  }

  if (port > MAX_PORT) {
    throw new RangeError("RPC port out of range");
  }

  return port;
}
