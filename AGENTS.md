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
