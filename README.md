# enefes

`enefes` is a TypeScript NFS client for modern JavaScript runtimes.

It is built for reading files, such as serving media, from runtimes like Cloudflare Workers.
The project currently targets NFSv3, with NFSv2 and NFSv4 support planned.

## Status

Early development. The package is not published yet.

Supported today:

- ONC RPC over TCP with `AUTH_NONE` and `AUTH_SYS`
- Portmapper `GETPORT` and MOUNT v3 `MNT` / `UMNT`
- NFSv3 `GETATTR`, `LOOKUP`, `READ`, and `READDIR`
- Path lookup and byte-range streaming via `ReadableStream`

## Usage

The client only needs a connected socket with `readable` and `writable` Web streams,
which is what `connect()` from `cloudflare:sockets` returns.

```ts
import { connect } from "cloudflare:sockets";
import { authSys, connectNfs3 } from "enefes";

export default {
  async fetch(request: Request): Promise<Response> {
    const nfs = await connectNfs3({
      connect: (port) => connect({ hostname: "nas.example.com", port }),
      path: "/srv/media",
      credential: authSys({ uid: 1000, gid: 1000 }),
      mountPort: 20048, // omit to look it up through the portmapper on port 111
    });

    const { handle, attributes } = await nfs.lookupPath(new URL(request.url).pathname);

    return new Response(nfs.readStream(handle), {
      headers: { "content-length": String(attributes.size) },
    });
  },
};
```

To serve an HTTP range, pass `start` and an exclusive `end` in bytes:

```ts
nfs.readStream(handle, { start: 1000n, end: 2000n });
```

Sizes and offsets are `bigint`, as NFSv3 uses 64-bit values.

## Server requirements

- **TCP only.** Workers cannot use UDP.
- **Unprivileged source ports.** Workers cannot bind ports below 1024, so Linux exports need the `insecure` option.
- **Reachable ports.** The NFS port (2049) and the mount daemon must be reachable. Pin the mount daemon to a fixed port, or expose the portmapper on port 111.
- **Credentials.** Most servers reject `AUTH_NONE`; use `authSys()` with a uid and gid that can read the export.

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
