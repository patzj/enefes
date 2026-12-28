import { describe, expect, it } from "vitest";
import { authSys } from "../../src/index.ts";
import { MOUNT_PORT, NFS_PORT, openRpc, versions } from "./helpers.mjs";

const credential = authSys({ uid: 1101, gid: 2101 });

describe.each(versions)("$name mounting", (version) => {
  async function expectUsable(handle) {
    const client = new version.Client(await openRpc(NFS_PORT, credential), handle);
    expect((await client.getattr(handle)).type).toBe(version.types.Directory);
    await client.close();
  }

  it("mounts again after unmounting", async () => {
    const rpc = await openRpc(MOUNT_PORT, credential);
    await expectUsable((await version.mount(rpc, "/identity")).handle);
    // UMNT is advisory, so the first handle may stay valid.
    await version.unmount(rpc, "/identity");
    await expectUsable((await version.mount(rpc, "/identity")).handle);
  });
});
