import { text } from "node:stream/consumers";
import { TextDecoder } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  authSys, connectNfs2, connectNfs3, FileType, Nfs2FileType,
  Nfs2Error, NfsError, Nfs2Status, Nfs3Status,
} from "../../src/index.ts";
import { connect } from "./connect.mjs";

describe.each([
  ["NFSv2", connectNfs2, Nfs2FileType, Nfs2Error, Nfs2Status],
  ["NFSv3", connectNfs3, FileType, NfsError, Nfs3Status],
])("%s", (_, connectNfs, types, ErrorType, status) => {
  async function mount(options = {}) {
    const client = await connectNfs({
      host: "127.0.0.1",
      path: "/exports",
      connect,
      nfsPort: 12049,
      mountPort: 20048,
      credential: authSys({ uid: 1000, gid: 1000 }),
      timeout: 5000,
      ...options,
    });
    onTestFinished(() => client.close());
    return client;
  }

  it("mounts with explicit ports", async () => {
    const client = await mount();
    expect(client.root.length).toBeGreaterThan(0);
  });

  it("discovers the mount port", async () => {
    const client = await mount({ mountPort: undefined });
    expect(client.root.length).toBeGreaterThan(0);
  });

  it("gets root attributes", async () => {
    const client = await mount();
    expect((await client.getattr(client.root)).type).toBe(types.Directory);
  });

  it("looks up a file relative to the root", async () => {
    const client = await mount();
    const { handle } = await client.lookup(client.root, "hello.txt");
    expect(await client.getattr(handle)).toMatchObject({ type: types.Regular, size: 13n });
  });

  it("resolves a nested path", async () => {
    const client = await mount();
    const { handle } = await client.lookupPath("/nested/message.txt");
    const { data } = await client.read(handle, 0n, 64);
    expect(new TextDecoder().decode(data)).toBe("Hello from a nested directory!");
  });

  it("reads a complete file", async () => {
    const client = await mount();
    const { handle } = await client.lookupPath("/hello.txt");
    const { data, eof } = await client.read(handle, 0n, 64);
    expect(new TextDecoder().decode(data)).toBe("Hello, world!");
    expect(eof).toBe(true);
  });

  it("stops before the exclusive end of a range", async () => {
    const client = await mount();
    const { handle } = await client.lookupPath("/hello.txt");
    const stream = client.readStream(handle, { start: 7n, end: 12n });
    expect(await text(stream)).toBe("world");
  });

  it("streams across multiple reads", async () => {
    const client = await mount();
    const { handle } = await client.lookupPath("/hello.txt");
    const stream = client.readStream(handle, { chunkSize: 4 });
    expect(await text(stream)).toBe("Hello, world!");
  });

  it("reads an empty file", async () => {
    const client = await mount();
    const { handle } = await client.lookupPath("/empty.txt");
    expect(await text(client.readStream(handle))).toBe("");
  });

  it("lists the export", async () => {
    const client = await mount();
    const entries = await client.readdir(client.root);
    expect(entries.map(entry => entry.name)).toEqual(
      expect.arrayContaining(["hello.txt", "empty.txt", "nested"]),
    );
  });

  it("reports a missing file", async () => {
    const client = await mount();
    await expect(client.lookupPath("/missing.txt")).rejects.toThrow(new ErrorType(status.NoEnt));
  });
});
