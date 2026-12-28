import { describe, expect, it, vi } from "vitest";
import { openExport, versions } from "./helpers.mjs";

const READDIR = 16;

// Keep in sync with server/user-data.
const linkTargets = {
  relative: "target.txt",
  absolute: "/exports/hello.txt",
  dangling: "missing.txt",
  parent: "../hello.txt",
  cycle: "cycle",
};

describe.each(versions)("$name directories", (version) => {
  it("lists a directory across multiple pages", async () => {
    const client = await openExport(version);
    const { handle } = await client.lookupPath("/many");
    const call = vi.spyOn(client.rpc, "call");
    const entries = await client.readdir(handle);

    const pages = call.mock.calls.filter(([, , procedure]) => procedure === READDIR);
    expect(pages.length).toBeGreaterThan(1);

    const files = Array.from({ length: 2048 }, (_, i) => `file-${String(i + 1).padStart(4, "0")}.txt`);
    expect(entries.map((entry) => entry.name).sort()).toEqual([".", "..", ...files]);
  });

  it.each(Object.entries(linkTargets))("reports %s as a symlink", async (name, target) => {
    const client = await openExport(version);
    const { attributes } = await client.lookupPath(`/links/${name}`);
    expect(attributes.type).toBe(version.types.Link);
    expect(attributes.size).toBe(BigInt(target.length));
  });
});
