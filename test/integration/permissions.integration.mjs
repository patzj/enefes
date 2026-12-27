import { text } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { authSys } from "../../src/index.ts";
import { expectAccessDenied, NFS_PORT, openExport, openRpc, versions } from "./helpers.mjs";

const owner = { uid: 1101, gid: 2101 };
const unrelated = { uid: 1103, gid: 2103, gids: [2104] };
const primaryGroup = { uid: 1103, gid: 2102 };
const supplementaryGroup = { uid: 1103, gid: 2103, gids: [2104, 2102] };
const root = { uid: 0, gid: 0 };

describe.each(versions)("$name permissions", (version) => {
  const openAs = (identity) =>
    openExport(version, { path: "/identity", credential: authSys(identity) });

  it.each([
    ["the owner", owner, "owner.txt"],
    ["the owner", owner, "private/message.txt"],
    ["an unrelated user", unrelated, "public.txt"],
    ["the primary group", primaryGroup, "group.txt"],
    ["a supplementary group", supplementaryGroup, "group.txt"],
    ["squashed root", root, "anonymous.txt"],
  ])("lets %s read %3$s", async (_, identity, path) => {
    const client = await openAs(identity);
    const { handle } = await client.lookupPath(path);
    expect(await text(client.readStream(handle))).toBe(path);
  });

  it.each([
    ["an unrelated user", unrelated, "owner.txt"],
    ["an unrelated user", unrelated, "group.txt"],
    ["an unrelated user", unrelated, "anonymous.txt"],
    ["squashed root", root, "root.txt"],
  ])("denies %s reading %3$s", async (_, identity, path) => {
    const client = await openAs(identity);
    // LOOKUP must succeed so that READ is what gets denied.
    const { handle } = await client.lookupPath(path);
    await expectAccessDenied(version, client.read(handle, 0n, 64));
  });

  it("denies an unrelated user traversing a private directory", async () => {
    const client = await openAs(unrelated);
    const { handle } = await client.lookup(client.root, "private");
    await expectAccessDenied(version, client.lookup(handle, "message.txt"));
  });

  it("limits AUTH_NONE to root attributes", async () => {
    const client = await openAs(owner);
    const anonymous = new version.Client(await openRpc(NFS_PORT), client.root);
    expect((await anonymous.getattr(client.root)).type).toBe(version.types.Directory);

    // The export only accepts sec=sys, so even world-readable files are denied.
    for (const path of ["public.txt", "anonymous.txt", "owner.txt"]) {
      const { handle } = await client.lookupPath(path);
      await expectAccessDenied(version, anonymous.read(handle, 0n, 64));
    }
  });
});
