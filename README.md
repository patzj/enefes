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
The project currently targets NFSv3, with NFSv2 and NFSv4 support planned.

## Status

Early development. The API may change before 1.0.

Supported today:

- ONC RPC over TCP with `AUTH_NONE` and `AUTH_SYS`
- Portmapper `GETPORT` and MOUNT v3 `MNT` / `UMNT`
- NFSv3 `GETATTR`, `LOOKUP`, `READ`, and `READDIR`
- Path lookup and byte-range streaming via `ReadableStream`

## Installation

```sh
npm install enefes
```

## Usage

Runtimes like Workers cannot mount a file system, so `enefes` speaks NFS over plain TCP sockets.
It works with any NFS server the runtime can reach over TCP.

`connect` receives a `host:port` address and returns a socket with `readable` and `writable` Web streams.
On Workers, `connect` from `cloudflare:sockets` can be passed as-is:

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
      await nfs.close();
      throw error;
    }
  },
};
```

Each client holds one TCP connection. `autoClose` closes it when the stream ends, fails, or is cancelled.
Otherwise, call `close()` when you are done.

To serve an HTTP range, pass `start` and an exclusive `end` in bytes:

```ts
nfs.readStream(handle, { start: 1000n, end: 2000n });
```

Sizes and offsets are `bigint`, as NFSv3 uses 64-bit values.

For a server in a private network, pass the `connect()` of a
[Workers VPC](https://developers.cloudflare.com/workers-vpc/) Network binding instead:

```ts
connect: (address) => env.NFS.connect(address),
```

The mount daemon port is looked up through the portmapper on port 111.
Pass `mountPort` to skip that lookup, and `nfsPort` if NFS is not on 2049.
Set `timeout` in milliseconds to limit how long to wait for each connection to open and each RPC call to complete.
When omitted, the client waits indefinitely.

Provider-specific setup guides:

- [GCP Filestore](docs/setup/gcp-filestore.md)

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

Install dependencies:

```sh
npm install
```

Run tests:

```sh
npm test
```

## License

Apache-2.0
