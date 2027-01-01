# Engineering

[AGENTS.md](../AGENTS.md) defines the change and verification contract. See the [README](../README.md) for usage and setup and the [security policy](../SECURITY.md) for deployment guidance and private disclosure.

## Architecture and trust boundaries

- [`src/index.ts`](../src/index.ts) is the public entry point. `connectExport` in [`src/nfs/connect.ts`](../src/nfs/connect.ts) discovers the mount port when needed, obtains a root handle through MOUNT, and opens the NFS connection.
- [`src/nfs/`](../src/nfs) keeps NFSv2 and NFSv3 procedure encoding, attributes, and status handling in their version modules. The clients share path handling, listing-limit policy, and streaming. NFSv2 remains experimental.
- [`src/rpc/`](../src/rpc) owns authentication encoding, RPC messages, TCP record framing, and socket lifecycle. [`src/xdr/`](../src/xdr) owns wire primitives and buffer bounds. The caller supplies the runtime-specific TCP adapter through the Web Streams socket interface.

The application controls the destination, export, credentials, and its own authorization policy. A discovered mount port comes from the peer and applies to the configured host. Treat all peer-supplied bytes as untrusted. Application authorization and server export permissions govern access to files. Follow the security policy’s private-network or tunnel guidance for `AUTH_NONE` and `AUTH_SYS`.

## Behavioral invariants

| Area | Invariant |
|---|---|
| RPC framing | `RecordReader` reassembles records across stream chunks and fragments. It rejects truncated records, record payloads above the configured cap, and excessive consecutive empty non-final fragments. See [`RecordReader.read`](../src/rpc/record.ts) and [record tests](../test/unit/rpc/record.test.ts). |
| Reply correlation | Each connection runs one exchange at a time. A call returns results only for a decoded success reply with a matching XID. An XID mismatch retires the connection. A well-formed RPC error reply with a matching XID rejects the call with `RpcError` and leaves the client usable. See [`RpcClient`](../src/rpc/client.ts) and [RPC client tests](../test/unit/rpc/client.test.ts). |
| XDR decoding | `XdrReader` respects the supplied byte view, rejects truncated primitives, invalid Boolean values, and nonzero opaque padding, and decodes 64-bit integers as `bigint`. Protocol decoders apply field-specific limits. See [`XdrReader`](../src/xdr/reader.ts) and [reader tests](../test/unit/xdr/reader.test.ts). |
| Connection lifecycle | `close()` stops the client once and rejects pending calls. A configured connection timeout covers adapter readiness. An RPC exchange timeout retires the client. See [connection setup](../src/nfs/connect.ts) and [RPC client tests](../test/unit/rpc/client.test.ts). |
| NFS lookup and reads | `lookupPath` rejects `..`. Reads enforce version-specific offsets and EOF rules, reject payloads larger than requested, and reject v3 count mismatches. Streams use an exclusive end and fail on a zero-byte read without EOF. See the [v2](../test/unit/nfs/v2/client.test.ts) and [v3](../test/unit/nfs/v3/client.test.ts) client tests. |
| NFS directory reads | READDIR bounds cumulative result bytes and rejects pagination without cookie progress. An over-limit listing rejects the call and leaves the client usable. NFSv3 sends the latest verifier with the next cookie. See the [v2](../test/unit/nfs/v2/client.test.ts) and [v3](../test/unit/nfs/v3/client.test.ts) client tests. |
| Runtime portability | The core uses standard JavaScript and Web APIs and accepts platform-specific sockets through [`RpcSocket`](../src/rpc/client.ts). The integration suite exercises the [Node socket adapter](../test/integration/connect.mjs). |

### Current implementation limits

- A malformed RPC envelope currently rejects the call before the XID check and can leave the connection open. Reuse after a malformed reply is unspecified. See [`RpcClient.send`](../src/rpc/client.ts).
- Timeouts are optional. The RPC timer starts when a call is dispatched, so time spent in the queue is outside that deadline. See [`RpcClient.call`](../src/rpc/client.ts).
- Cancelling a stream without `autoClose` currently leaves a pending READ in flight. See [stream handling](../src/nfs/common.ts).

## Verification

Reproducible CI verification requires Node 24 and `npm ci` from the committed lockfile. Existing local dependencies may be used for preliminary checks. Report differences from the CI runtime or lockfile versions with the results. Local installation requires the authorization in `AGENTS.md`.

| Command | Prerequisites and side effects | Expected result |
|---|---|---|
| `npm run lint` and `npm run typecheck` | Installed dependencies. Lint runs without fixes and TypeScript emits no files. | Both exit successfully. |
| `npm test` | Installed dependencies. Vitest may write temporary config or cache files under `node_modules/`. | All unit tests pass. |
| `npm run test:coverage` | Same prerequisites as unit tests. Writes reports to `coverage/`. | All unit tests pass and the configured 80% aggregate line threshold is met. |
| `npm run build` | Installed dependencies. Writes JavaScript, declarations, and source maps to `dist/`. | Build passes and the package entry points exist under `dist/`. |
| `npm run nfs:up`, `npm run test:integration`, `npm run nfs:down` | Docker Compose, an authorized local daemon, free loopback ports, and installed dependencies. Startup builds and starts the QEMU-backed server and may download build inputs. Teardown stops and removes test containers and the Compose network. | The server becomes healthy, integration passes for both NFS versions, and the server started for the task is torn down. |

See the [package scripts](../package.json), [coverage configuration](../vitest.config.ts), and [CI workflow](../.github/workflows/ci.yml). Check output paths before running commands in a read-only task.

## Package and release integrity

The [package manifest](../package.json) defines the ESM and TypeScript declaration entry points in `dist/`. A published GitHub release triggers the [publish workflow](../.github/workflows/publish.yml), which runs its integration and quality checks, builds the package, and publishes it to npm with OIDC and provenance.
