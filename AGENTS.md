# Project Principles

- **Target modern JavaScript runtimes.** Prefer standard Web APIs and keep the core runtime-agnostic.

# Agent Instructions

- **Prefer safe local work.** Reading, editing, and running existing checks are allowed.
- **Protect dependencies.** Install, remove, or upgrade packages only when explicitly asked.
- **Protect external state.** Commit, push, publish, delete, or run remote operations only when explicitly asked.

# Change Guidelines

- **Specify non-trivial changes before implementation.** For changes to public behavior, wire handling, connection lifecycle, CI, or releases, record the intended behavior, failure cases, compatibility impact, and observable acceptance criteria in the task or PR.
- **Stay within the approved scope.** Avoid unrelated refactoring, formatting, and dependency changes.
- **Preserve the architecture.** Keep platform networking behind the injected socket and version-specific wire behavior in its protocol module.
- **Preserve public contracts.** Keep unaffected exports, types, defaults, errors, and documented behavior.
- **Get maintainer approval for incompatible public changes.** This includes intentional changes to experimental APIs.
- **Keep contracts and documentation current.** Update affected engineering contracts and documentation when their underlying behavior changes.

# Pull Request Descriptions

A good PR description tells the reviewer what changes, why it matters, and what evidence supports merging it. Use one short Summary paragraph and a few Verification bullets by default. Add detail when it helps a reviewer understand the change, assess the evidence, or decide whether to merge.

- **Summary.** Describe the change and its purpose. Include failure behavior or compatibility impact when it affects the review.
- **Verification.** Lead with the strongest evidence specific to the change. Group routine checks and state any material gaps or environment differences. Link to detailed evidence when available.
- Use those two sections. Keep file inventories, detailed logs, and release procedures in the diff, task, or linked evidence. Omit checkboxes and generated-by footers.

# Coding Guidelines

- **Keep comments useful.** Explain rationale, decisions, workarounds, or non-obvious behavior.
- **Prefer simple, boring code.** Favor clear control flow and avoid clever shortcuts or unnecessary indirection.
- **Keep reuse simple.** Reuse obvious shared code. Prefer some duplication over premature abstraction.
- **Use TypeScript pragmatically.** Prefer proper types and `unknown` over `any`. Avoid complex type gymnastics.
- **Follow existing patterns.** Prefer consistency unless there is a clear reason to change.
- **Keep errors concise.** Use short, technical messages and let the error type provide context.

# Review Guidelines

- **Validate network data.** Check protocol invariants, buffer bounds, lengths, offsets, and numeric conversions.
- **Prevent resource exhaustion.** Watch for unbounded allocations, excessive buffering, and loops without progress.
- **Protect trust boundaries.** Check for path traversal, unintended network access, and sensitive data exposure.
- **Manage connection lifecycles.** Check timeouts, cancellation, cleanup, and RPC request/reply matching.
- **Apply least privilege.** Keep workflow permissions, secret access, and network exposure to a minimum.
- **Keep findings actionable.** Explain what triggers each new issue, its impact, and how to test for it.

# Verification Guidelines

Run the applicable checks below before declaring completion. See [Engineering](docs/engineering.md#verification) for commands and side effects.

- **Test behavioral fixes.** Add a regression test where practical. Show that it fails against the original implementation and passes after the fix. Explain why if a regression test is impractical.
- **Ground regression test expectations.** Derive expected behavior from specifications, documented contracts, or independent fixtures.
- **Exercise the changed acceptance criteria.** Verify the observable behavior specified for the change.
- **Check code and test changes.** Run lint, typecheck, unit tests with coverage, and build.
- **Run integration when required.** Run the integration suite for changes affecting on-wire behavior, connections, or integration fixtures.
- **Verify workflow and packaging changes.** Use an authorized environment to verify the affected path.
- **Review prose-only edits.** Review the changed text and links and run `git diff --check`.
- **Protect tests and quality gates.** Get explicit maintainer approval before skipping meaningful tests, relaxing assertions or thresholds, suppressing failures, or bypassing a quality gate.
- **Report verification evidence.** In the task or PR, give the commands and results, relevant environment or dependency differences, assumptions, deviations, and remaining risks. Include any differences from the CI runtime or lockfile versions.
- **Report verification gaps.** State which required checks could not run, why, and what remains unverified.
- **Confirm merge readiness.** Treat passing local checks as evidence for the local run. All required CI and integration checks must pass before a change is ready to merge.
