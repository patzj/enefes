# Engineering

[AGENTS.md](../AGENTS.md) defines the change and verification contract. See the [README](../README.md) for usage and setup and the [security policy](../SECURITY.md) for deployment guidance and private disclosure.

## Architecture and trust boundaries

- [`src/index.ts`](../src/index.ts) is the public entry point. `connectExport` in [`src/nfs/connect.ts`](../src/nfs/connect.ts) discovers the mount port when needed, obtains a root handle through MOUNT, and opens the NFS connection.
- [`src/nfs/`](../src/nfs) keeps NFSv2 and NFSv3 procedure encoding, attributes, and status handling in their version modules. The clients share path handling, listing-limit policy, and streaming. NFSv2 remains experimental.
- [`src/rpc/`](../src/rpc) owns authentication encoding, RPC messages, TCP record framing, and socket lifecycle. [`src/xdr/`](../src/xdr) owns wire primitives and buffer bounds. The caller supplies the runtime-specific TCP adapter through the Web Streams socket interface.

The application controls the destination, export, credentials, and its own authorization policy. A discovered mount port comes from the peer and applies to the configured host. Treat all peer-supplied bytes as untrusted. Application authorization and server export permissions govern access to files. Follow the security policy’s private-network or tunnel guidance for `AUTH_NONE` and `AUTH_SYS`.

## Behavioral invariants

**Implemented (tested)** means the implementation and relevant checked-in tests cover the stated behavior. Tests provide evidence for the cases they exercise and cannot establish exhaustive correctness. **Implemented (test gaps)** identifies a specific coverage gap. **Proposed** identifies a requirement for future work.

| Area | Status | Invariant and evidence |
|---|---|---|
| RPC framing | Implemented (tested) | Reassemble records across stream chunks and fragments. Reject truncated records, record payloads above the configured cap, and excessive consecutive empty non-final fragments. See [`RecordReader.read`](../src/rpc/record.ts) and [record tests](../test/unit/rpc/record.test.ts). |
| RPC framing | Proposed | Bound total framing work per record as well as payload bytes. The current empty-fragment cap applies to consecutive empty fragments. |
| Reply correlation | Implemented (tested) | Run one exchange per connection at a time. Return results only for a decoded success reply with the matching XID. Retire the connection on an XID mismatch and keep it usable after a valid RPC status error. See [`RpcClient.call`](../src/rpc/client.ts) and [RPC client tests](../test/unit/rpc/client.test.ts). |
| Reply correlation | Proposed | Retire the connection when an RPC envelope cannot be decoded and attributed to the active call. Currently, an envelope decoding error rejects the call before the XID mismatch check. See [`RpcClient.send`](../src/rpc/client.ts). |
| XDR decoding | Implemented (tested) | Respect the supplied byte view. Reject truncated primitives, invalid Boolean values, and nonzero opaque padding. Preserve 64-bit integers as `bigint`. Apply field-specific limits in protocol decoders. See [`XdrReader`](../src/xdr/reader.ts), [reader tests](../test/unit/xdr/reader.test.ts), and [NFSv3 handle tests](../test/unit/nfs/v3/types.test.ts). |
| Connection lifecycle | Implemented (tested) | `close()` stops the client once and rejects pending work. An exchange timeout retires the client. Configured connection timeouts cover adapter readiness, and the tests cover cleanup of sockets returned after a timeout. Exchange timers start after queueing. See [RPC client tests](../test/unit/rpc/client.test.ts) and [connection readiness tests](../test/unit/nfs/v3/connect.test.ts). |
| Connection lifecycle | Proposed | Bound queued work and support caller deadlines that include queue time. Define cancellation and cleanup for interrupted or failed operations, including failed construction and stalled teardown. Cancelling a stream without `autoClose` currently leaves its pending READ in flight. See [`connectExport`](../src/nfs/connect.ts) and [the late READ reuse tests](../test/unit/nfs/v3/client.test.ts). |
| NFS lookup and reads | Implemented (tested) | Reject `..` in `lookupPath`. Preserve version-specific offset and EOF behavior. Reject READ payloads larger than requested and v3 count mismatches. Streams use an exclusive end and fail on a zero-byte read without EOF. See [shared helpers](../src/nfs/common.ts) and the [v2](../test/unit/nfs/v2/client.test.ts) and [v3](../test/unit/nfs/v3/client.test.ts) client tests. |
| NFS directory reads | Implemented (tested) | Bound cumulative READDIR result bytes, detect pagination without cookie progress, and reject over-limit listings without returning partial results or retiring the client. See the READDIR limit cases in the [v2](../test/unit/nfs/v2/client.test.ts) and [v3](../test/unit/nfs/v3/client.test.ts) client tests. |
| NFSv3 directory verifier | Implemented (test gaps) | Send the latest verifier with the next cookie. The unit fixture verifies forwarding with a constant verifier. Add a changing-verifier case when modifying this path. See [`Nfs3Client.readdir`](../src/nfs/v3/client.ts) and [the cookie verifier test](../test/unit/nfs/v3/client.test.ts). |
| Runtime portability | Implemented (test gaps) | Keep platform-specific socket code outside the core. Integration exercises a Node adapter. Workers socket readiness and teardown lack automated coverage. See [`RpcSocket`](../src/rpc/client.ts) and the [integration adapter](../test/integration/connect.mjs). |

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

**Current.** The npm package exposes compiled ESM and TypeScript declarations from `dist/`. CI uses a lockfile install and runs lint, typecheck, coverage, and build. Pull requests run Linux integration. The publish workflow runs integration, lint, typecheck, unit tests, and build before publishing with OIDC and provenance. See the [package manifest](../package.json), [integration workflow](../.github/workflows/integration.yml), and [publish workflow](../.github/workflows/publish.yml).

**Proposed.** Apply the CI quality gate and integration suite to the release commit. Verify that the release tag agrees with the package version. Build and pack once, check the tarball contents, and consume its ESM and declaration entry points from outside the source tree. Publish that same tarball with the existing OIDC provenance. Keep publication permission scoped to the authorized publishing job.
