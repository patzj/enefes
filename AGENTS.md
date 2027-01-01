# Project Principles

- Target modern JavaScript runtimes.
- Prefer standard Web APIs and keep core code runtime-agnostic.

# Coding Guidelines

- **Keep comments useful.** Explain why, decisions, workarounds, or non-obvious behavior.
- **Prefer simple, boring code.** Favor clear control flow over cleverness or unnecessary indirection.
- **Don't over-engineer reuse.** Reuse obvious shared code, but prefer some duplication over premature abstraction.
- **Use TypeScript pragmatically.** Prefer proper types and `unknown` over `any`, without complex type gymnastics.
- **Follow existing patterns.** Prefer consistency unless there is a clear reason to change.
- **Keep errors concise.** Use short, technical messages and let the error type provide context.

# Change and Verification Contract

- **Specify non-trivial changes before implementation.** For changes to public behavior, wire handling, connection lifecycle, or CI and releases, record the intended behavior, failure cases, compatibility impact, and observable acceptance criteria in the task or PR.
- **Stay within the approved scope.** Avoid unrelated refactoring, formatting, and dependency changes.
- **Preserve architecture and public contracts.** Keep platform networking behind the injected socket and version-specific wire behavior in its protocol module. Preserve unaffected exports, types, defaults, errors, and documented behavior. Get maintainer approval for incompatible public changes, including intentional changes to experimental APIs. Update affected engineering contracts and documentation when their underlying behavior changes.
- **Test behavioral fixes.** Add a regression test where practical and demonstrate that it fails against the original implementation and passes after the fix. Derive expected behavior from specifications, documented contracts, or independent fixtures. If a regression test is impractical, explain why.
- **Verify before declaring completion.** For code or test changes, run lint, typecheck, unit tests with coverage, and build. Exercise the changed acceptance criteria. Run integration for changes affecting on-wire behavior, connections, or integration fixtures. For workflow or packaging changes, verify the affected path in an authorized environment. For prose-only edits, review the changed text and links and run `git diff --check`. See [Engineering](docs/engineering.md) for commands and side effects.
- **Protect tests and quality gates.** Do not skip meaningful tests, relax assertions or thresholds, suppress failures, or bypass a quality gate without explicit maintainer approval.
- **Report the evidence.** In the task or PR, give the commands and results, relevant environment or dependency differences, assumptions, deviations, and remaining risks. Say which required checks could not run, why, and what remains unverified. Passing local checks is evidence for the local run. Merge readiness still requires all required CI and integration checks to pass.

# Review Guidelines

- **Validate network data.** Check protocol invariants, buffer bounds, lengths, offsets, and numeric conversions.
- **Prevent resource exhaustion.** Watch for unbounded allocations, excessive buffering, and loops without progress.
- **Protect trust boundaries.** Check for path traversal, unintended network access, and sensitive data exposure.
- **Manage connection lifecycles.** Check timeouts, cancellation, cleanup, and RPC request/reply matching.
- **Apply least privilege.** Keep workflow permissions, secret access, and network exposure to a minimum.
- **Keep findings actionable.** Explain what triggers each new issue, its impact, and how to test for it.

# Agent Instructions

- **Prefer safe local work.** Reading, editing, and running existing checks are allowed.
- **Protect dependencies.** Do not install, remove, or upgrade packages unless explicitly asked.
- **Protect external state.** Do not commit, push, publish, delete, or run remote operations unless explicitly asked.

Simplicity is the ultimate sophistication.
