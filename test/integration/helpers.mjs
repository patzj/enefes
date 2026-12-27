import { expect, onTestFinished } from "vitest";
import {
  authSys, connectNfs2, connectNfs3, FileType, mount, mountV1, Nfs2Client, Nfs2Error,
  Nfs2FileType, Nfs2Status, Nfs3Client, Nfs3Status, NfsError, RpcClient, unmount, unmountV1,
} from "../../src/index.ts";
import { connect } from "./connect.mjs";

export const NFS_PORT = 12049;
export const MOUNT_PORT = 20048;
const HOST = "127.0.0.1";
const TIMEOUT = 5000;

export const versions = [
  {
    name: "NFSv2",
    connectNfs: connectNfs2,
    Client: Nfs2Client,
    types: Nfs2FileType,
    ErrorType: Nfs2Error,
    status: Nfs2Status,
    mount: mountV1,
    unmount: unmountV1,
  },
  {
    name: "NFSv3",
    connectNfs: connectNfs3,
    Client: Nfs3Client,
    types: FileType,
    ErrorType: NfsError,
    status: Nfs3Status,
    mount,
    unmount,
  },
];

/** Connects to an export and closes the client when the test ends. */
export async function openExport(version, options = {}) {
  const client = await version.connectNfs({
    host: HOST,
    path: "/exports",
    connect,
    nfsPort: NFS_PORT,
    mountPort: MOUNT_PORT,
    credential: authSys({ uid: 1000, gid: 1000 }),
    timeout: TIMEOUT,
    ...options,
  });
  onTestFinished(() => client.close());
  return client;
}

/** Opens a bare RPC connection, using AUTH_NONE without a credential. */
export async function openRpc(port, credential) {
  const socket = connect(`${HOST}:${port}`);
  await socket.opened;
  const rpc = new RpcClient(socket, { timeout: TIMEOUT, ...(credential && { credential }) });
  onTestFinished(() => rpc.close());
  return rpc;
}

/** Records every socket opened through `connect` and how often it is closed. */
export function trackConnect() {
  const sockets = [];
  return {
    sockets,
    connect(address) {
      const socket = connect(address);
      const tracked = {
        ...socket,
        closes: 0,
        close() {
          tracked.closes++;
          socket.close();
        },
      };
      sockets.push(tracked);
      return tracked;
    },
  };
}

/** Checks the error class too, since both versions share messages. */
export async function expectAccessDenied(version, promise) {
  const error = await promise.then(() => undefined, (reason) => reason);
  expect(error).toBeInstanceOf(version.ErrorType);
  expect(error.status).toBe(version.status.Access);
}
