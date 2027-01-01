# Engineering

[AGENTS.md](../AGENTS.md) defines the change and verification contract. See the [README](../README.md) for usage and setup and the [security policy](../SECURITY.md) for deployment guidance and private disclosure.

## Architecture

- [`src/index.ts`](../src/index.ts) provides the public entry point.
- [`src/nfs/connect.ts`](../src/nfs/connect.ts) provides `connectExport`, which discovers the mount port when needed, obtains a root handle through MOUNT, and opens the NFS connection.
- [`src/nfs/`](../src/nfs) implements procedure encoding and handles attributes and statuses in separate NFSv2 and NFSv3 modules. The clients share path handling, listing-limit policy, and streaming. NFSv2 remains experimental.
- [`src/rpc/`](../src/rpc) handles authentication encoding, RPC messages, TCP record framing, and socket lifecycle.
- [`src/xdr/`](../src/xdr) implements wire primitives and enforces buffer bounds.
- The caller supplies the runtime-specific TCP adapter through the Web Streams socket interface.

## Trust Boundaries

The application controls the destination, export, credentials, and its own authorization policy. Application authorization and server export permissions govern access to files.

A discovered mount port comes from the peer and applies to the configured host. Treat all peer-supplied bytes as untrusted. Follow the security policy’s private-network or tunnel guidance for `AUTH_NONE` and `AUTH_SYS`.

## Behavioral Invariants

| Area | Invariant | Source | Tests |
|---|---|---|---|
| RPC framing | `RecordReader` reassembles records across stream chunks and fragments. It rejects truncated records, record payloads above the configured cap, and excessive consecutive empty non-final fragments. | [`RecordReader.read`](../src/rpc/record.ts) | [RPC record tests](../test/unit/rpc/record.test.ts) |
| Reply correlation | Each connection runs one exchange at a time. A call returns results only for a decoded success reply with a matching XID. An XID mismatch retires the connection. A well-formed RPC error reply with a matching XID rejects the call with `RpcError` and leaves the client usable. | [`RpcClient`](../src/rpc/client.ts) | [RPC client tests](../test/unit/rpc/client.test.ts) |
| XDR decoding | `XdrReader` respects the supplied byte view and decodes 64-bit integers as `bigint`. It rejects truncated primitives, invalid Boolean values, and nonzero opaque padding. Protocol decoders apply field-specific limits. | [`XdrReader`](../src/xdr/reader.ts) | [XDR reader tests](../test/unit/xdr/reader.test.ts) |
| Connection lifecycle | `close()` stops the client once and rejects pending calls. A configured connection timeout covers adapter readiness. An RPC exchange timeout retires the client. | [`connectExport`](../src/nfs/connect.ts), [`RpcClient`](../src/rpc/client.ts) | [Connection tests](../test/unit/nfs/v3/connect.test.ts), [RPC client tests](../test/unit/rpc/client.test.ts) |
| NFS path lookup | `lookupPath` rejects `..`. | [`pathComponents`](../src/nfs/common.ts) | [NFSv2 client tests](../test/unit/nfs/v2/client.test.ts), [NFSv3 client tests](../test/unit/nfs/v3/client.test.ts) |
| NFS file reads | Reads enforce version-specific offsets and EOF rules and reject payloads larger than requested. NFSv3 also rejects count mismatches. | [NFSv2 client](../src/nfs/v2/client.ts), [NFSv3 client](../src/nfs/v3/client.ts) | [NFSv2 client tests](../test/unit/nfs/v2/client.test.ts), [NFSv3 client tests](../test/unit/nfs/v3/client.test.ts) |
| NFS streaming | Streams use an exclusive end and fail on a zero-byte read without EOF. | [`streamFile`](../src/nfs/common.ts) | [NFSv2 client tests](../test/unit/nfs/v2/client.test.ts), [NFSv3 client tests](../test/unit/nfs/v3/client.test.ts) |
| NFS directory reads | READDIR bounds cumulative result bytes and rejects pagination without cookie progress. An over-limit listing rejects the call and leaves the client usable. NFSv3 sends the latest verifier with the next cookie. | [NFSv2 client](../src/nfs/v2/client.ts), [NFSv3 client](../src/nfs/v3/client.ts) | [NFSv2 client tests](../test/unit/nfs/v2/client.test.ts), [NFSv3 client tests](../test/unit/nfs/v3/client.test.ts) |
| Runtime portability | The core uses standard JavaScript and Web APIs and accepts platform-specific sockets through `RpcSocket`. | [`RpcSocket`](../src/rpc/client.ts) | The [integration suite](../test/integration) exercises the [Node socket adapter](../test/integration/connect.mjs). |

## Implementation Limits

- A malformed RPC envelope currently rejects the call before the XID check and can leave the connection open. Reuse after a malformed reply is unspecified. See [`RpcClient.send`](../src/rpc/client.ts).
- Timeouts are optional. The RPC timer starts at dispatch and excludes time spent in the queue. See [`RpcClient.call`](../src/rpc/client.ts).
- Cancelling a stream without `autoClose` currently leaves a pending READ in flight. See [`streamFile`](../src/nfs/common.ts).

## Verification

Reproducible CI verification requires Node 24 and `npm ci` from the committed lockfile. Existing local dependencies may be used for preliminary checks. Follow [AGENTS.md](../AGENTS.md) for installation authorization and reporting verification results.

| Command | Prerequisites and side effects | Expected result |
|---|---|---|
| `npm run lint` and `npm run typecheck` | Installed dependencies. Lint runs without fixes and TypeScript emits no files. | Both exit successfully. |
| `npm test` | Installed dependencies. Vitest may write temporary config or cache files under `node_modules/`. | All unit tests pass. |
| `npm run test:coverage` | Same prerequisites as unit tests. Writes reports to `coverage/`. | All unit tests pass and the configured 80% aggregate line threshold is met. |
| `npm run build` | Installed dependencies. Writes JavaScript, declarations, and source maps to `dist/`. | Build passes and the package entry points exist under `dist/`. |
| `npm run test:package` | Installed dependencies and a completed build. Packs `dist/` and installs the tarball offline in a temporary consumer outside the repository, then removes it. `npm run test:package -- <path.tgz>` tests an existing tarball without packing or removing it. | The installed package imports in Node ESM and its types compile under strict `NodeNext`. |
| `npm run nfs:up`, `npm run test:integration`, `npm run nfs:down` | Docker Compose, an authorized local daemon, free loopback ports, and installed dependencies. Startup builds and starts the QEMU-backed server and may download build inputs. Teardown stops and removes the test containers and removes the Compose network. | The server becomes healthy. Integration passes for both NFS versions. Teardown removes the server started for the task. |

See the [package scripts](../package.json), [coverage configuration](../vitest.config.ts), and [CI workflow](../.github/workflows/ci.yml). Check output paths before running commands in a read-only task.

## Package and Release Integrity

The [package manifest](../package.json) defines the ESM and TypeScript declaration entry points in `dist/`. A published GitHub release triggers the [publish workflow](../.github/workflows/publish.yml). The workflow runs integration and quality checks, builds and packs the package once, and records the tarball's SHA-512 digest. It runs the Node ESM and strict `NodeNext` consumer checks on that tarball and publishes the same file to npm with OIDC and provenance only after both checks pass.

Packing uses `--ignore-scripts`, and npm runs no package lifecycle scripts when publishing a tarball. Any release preparation must be an explicit workflow step.
