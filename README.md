# enefes

<p align="center">
  <img src="assets/logo.svg" alt="enefes" width="400">
</p>

<p align="center">
  <a href="https://github.com/patzj/enefes/actions/workflows/ci.yml"><img src="https://github.com/patzj/enefes/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/patzj/enefes/actions/workflows/publish.yml"><img src="https://github.com/patzj/enefes/actions/workflows/publish.yml/badge.svg" alt="Publish"></a>
  <a href="https://www.npmjs.com/package/enefes"><img src="https://img.shields.io/npm/v/enefes" alt="npm version"></a>
  <a href="https://www.npmjs.com/package/enefes"><img src="https://img.shields.io/npm/dm/enefes" alt="npm downloads"></a>
</p>

`enefes` is a TypeScript NFS client for modern JavaScript runtimes.

It is built for reading files, such as serving media, from runtimes like Cloudflare Workers.
It supports NFSv2 and NFSv3. NFSv4 support is planned.

## Status

Early development. The API may change before 1.0.

Supported today:

- ONC RPC over TCP with `AUTH_NONE` and `AUTH_SYS`
- Portmapper `GETPORT` and MOUNT v1 / v3 `MNT` / `UMNT`
- NFSv2 and NFSv3 `GETATTR`, `LOOKUP`, `READ`, and `READDIR`
- Path lookup and byte-range streaming via `ReadableStream`

## Installation

```sh
npm install enefes
```

## Usage

Choose [NFSv3](#using-nfsv3) or [NFSv2](#using-nfsv2) to match your server.
Both clients use TCP and accept the same connection options. Neither switches versions automatically.

### Connecting

Pass the server `host`, the exported directory `path`, and a `connect` function.
The export path cannot contain NUL. The `connect` function receives a `host:port` address and returns
a socket with `readable` and `writable` Web streams.
On Workers, pass `connect` from `cloudflare:sockets` directly.
The default credential is `AUTH_NONE`. Use `authSys({ uid, gid })` for exports that require `AUTH_SYS`.

For a server in a private network, pass the `connect()` of a
[Workers VPC](https://developers.cloudflare.com/workers-vpc/) Network binding instead:

```ts
connect: (address) => env.NFS.connect(address),
```

The mount daemon port is looked up through the portmapper on port 111.
Pass `mountPort` to skip that lookup, and `nfsPort` if NFS is not on 2049.
Set `timeout` to a whole number of milliseconds from 1 through 2,147,483,647 per connection attempt or RPC call.
Omit it to wait indefinitely.

Calling `close()` rejects outstanding, queued, and future calls. Repeated calls share the same cleanup result.
Reconnect after a transport failure, timeout, or mismatched RPC transaction ID.
Ordinary RPC and NFS status errors leave the connection usable.

Both clients decode directory names as UTF-8 and preserve leading U+FEFF characters, `.`, and `..`.
They reject empty names and names containing a slash or NUL.

For provider-specific instructions, see the [GCP Filestore setup guide](docs/setup/gcp-filestore.md).

### Streaming files

Both versions use `bigint` for sizes, offsets, filesystem IDs, and file IDs.
To stream a byte range, pass `start` and an exclusive `end` in bytes.

```ts
nfs.readStream(handle, { start: 1000n, end: 2000n });
```

`readStream()` throws a `RangeError` immediately for invalid offsets or chunk sizes.
Valid ranges with `end <= start` produce an empty stream without issuing a READ.

Each client holds one TCP connection. By default, cancelling a stream lets the outstanding READ finish
and discards its result so you can reuse the client. Call `close()` when you are done.
Set `autoClose: true` to close the connection when the stream ends, fails, or is cancelled.
A failed automatic close leaves the stream's bytes or original READ error intact.
Explicit `close()` or cancellation with `autoClose` can report a cleanup failure.

## Using NFSv3

Use `connectNfs3` with a server that offers NFSv3 and MOUNT v3 over TCP.

```ts
import { connect } from "cloudflare:sockets";
import { authSys, connectNfs3 } from "enefes";

export default {
  async fetch(request: Request): Promise<Response> {
    const nfs = await connectNfs3({
      host: "nas.example.com",
      connect,
      path: "/srv/media",
      credential: authSys({ uid: 1000, gid: 1000 }),
    });

    try {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const { handle, attributes } = await nfs.lookupPath(path);

      return new Response(nfs.readStream(handle, { autoClose: true }), {
        headers: { "content-length": String(attributes.size) },
      });
    } catch (error) {
      await nfs.close().catch(() => {});
      throw error;
    }
  },
};
```

- NFSv3 sizes and offsets are unsigned 64-bit values.
- `readStream` defaults to 256 KiB per read. `chunkSize` must be an integer from 1 through 4,294,967,295 bytes.
  Choose a size that leaves room for reply headers within `maxRecordSize` (2 MiB by default).
- `lookup` and `read` may omit `Fattr3` attributes. `lookupPath` always returns them. Timestamps use `seconds` and `nseconds` (nanoseconds).
- For NFSv3 errors, compare `NfsError.status` with `Nfs3Status`.

## Using NFSv2

Use `connectNfs2` with a server that offers NFSv2 and MOUNT v1 over TCP.

```ts
import { connect } from "cloudflare:sockets";
import { authSys, connectNfs2 } from "enefes";

export default {
  async fetch(request: Request): Promise<Response> {
    const nfs = await connectNfs2({
      host: "nas.example.com",
      connect,
      path: "/srv/media",
      credential: authSys({ uid: 1000, gid: 1000 }),
    });

    try {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const { handle, attributes } = await nfs.lookupPath(path);

      return new Response(nfs.readStream(handle, { autoClose: true }), {
        headers: { "content-length": String(attributes.size) },
      });
    } catch (error) {
      await nfs.close().catch(() => {});
      throw error;
    }
  },
};
```

- NFSv2 sizes and offsets are unsigned 32-bit values. Names are limited to 255 UTF-8 bytes.
- `readStream` defaults to 8 KiB per read. This is also the maximum for `read` and `readStream` chunks.
- `lookup`, `read`, and `lookupPath` always return `Fattr2` attributes. Timestamps use `seconds` and `useconds` (microseconds).
- For NFSv2 errors, compare `Nfs2Error.status` with `Nfs2Status`.

## Server requirements

- **TCP only.** Workers cannot use UDP.
- **Unprivileged source ports.** Connections come from ports above 1024, so self-managed Linux exports need the `insecure` option.
- **Reachable ports.** The portmapper (111), the mount daemon, and NFS (2049) must be reachable, or pass `mountPort` to skip the portmapper.
- **Credentials.** Most servers reject `AUTH_NONE`; use `authSys()` with a uid and gid that can read the export.

## Security

- NFS traffic is unencrypted and unauthenticated. Use a private network or tunnel.
- Servers trust the uid and gid in `authSys()` as given. Limit access with read-only export rules.

## Runtime support

`enefes` keeps its core portable across modern JavaScript runtimes by using only standard JavaScript and Web APIs:
Web streams, `TextEncoder`/`TextDecoder`, and `crypto.getRandomValues`.

## Development

Install dependencies and run the unit tests.

```sh
npm install
npm test
```

### Local integration tests

The integration tests use Docker Compose to start a Linux server that supports
both NFSv2 and NFSv3. Startup can take several minutes.

```sh
npm run nfs:up
npm run test:integration
```

The server has two read-only exports:

- `/exports` maps every caller to the anonymous user. It holds the files in
  `test/integration/fixtures`, plus a 2,048-file directory, symlinks, a pattern
  file, and sparse files around 4 GiB.
- `/identity` keeps the caller's uid and groups, except root, to test file permissions.

`test/integration/server/user-data` generates everything except the checked-in
fixtures inside the guest. It checks the files and exports before starting NFS,
so a failed check leaves the server unhealthy.

Leave the server running between test runs. If you change anything in
`test/integration/fixtures` or `test/integration/server`, run `npm run nfs:up`
again. For a clean boot, run `npm run nfs:down` and then `npm run nfs:up`.
When you're done, stop the server with `npm run nfs:down`.

If the server fails to start, check the logs with
`docker compose -f test/integration/compose.yml logs nfs`. They also list the
guest's kernel and NFS package versions.

## License

Apache-2.0
