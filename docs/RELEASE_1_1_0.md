# UKit 1.1.0 Release Notes

Date: 2026-04-21
Audience: public / GitHub release readers
Status: shipped

## Headline

**UKit 1.1.0 is a production-focused upgrade over 1.0.x:** safer runtime foundations, better cross-session continuity, stronger multi-agent consistency, and less repeated context overhead — while keeping the user workflow as simple as **`ukit install`**.

## Summary

UKit 1.0.x established the one-command workflow and the index-first execution model. UKit 1.1.0 builds on that base with a new shared local runtime, safer file-based memory recall, clearer first-run guidance, and stronger maintainer visibility into runtime state.

This release is intentionally biased toward **production safety first**. It improves resumed-workflow quality and reduces repeated context setup without forcing end users to learn new commands or understand UKit internals.

## What’s new in 1.1.0

### 1) Shared local runtime under `ukit/`

Installed projects now get a shared runtime location for:

- runtime config
- reusable cache files
- cross-agent local memory
- future compact / router / validation runtime state

This keeps UKit state local to the project, gitignored by default, and readable by supported agents on the machine.

### 2) Safer cross-session memory recall

UKit 1.1.0 adds a production-safe recall lane:

```bash
ukit memory recall "<task>"
```

This allows the workspace to reconstruct a compact `## Previous Context` block from local shared memory before widening into larger docs or asking the user to restate old decisions.

Safety hardening included before ship:

- recall stays inside the current project boundary
- corrupted runtime config fails closed instead of silently guessing
- irrelevant memory returns a clean no-op instead of noisy output

### 3) Better maintainer visibility

UKit now includes runtime inspection commands for maintainers:

- `ukit status`
- `ukit doctor`
- `ukit memory list`
- `ukit memory search "<query>"`
- `ukit memory export`

These are optional maintainer/debug tools. The normal team workflow still remains:

```bash
ukit install
```

### 4) Clearer first-run experience

The install messaging in 1.1.0 is more explicit about what users should do after first setup:

- fill the docs baseline once
- then open their AI tool
- then work in natural language

This reduces ambiguity without adding extra onboarding burden.

### 5) Stronger multi-agent consistency

The shared runtime model is designed to work across all supported agents:

- Claude Code
- OpenAI Codex
- Antigravity
- OpenCode

That improves consistency for teams using more than one coding agent in the same project.

## UKit 1.1.0 vs 1.0.x

| Area | UKit 1.0.x | UKit 1.1.0 |
|---|---|---|
| Runtime state | Mostly installed workspace files | Shared local runtime in `ukit/` |
| Cross-session continuity | Mostly docs + current context | Shared file-based memory + safe recall lane |
| Maintainer observability | Limited runtime inspection | `status`, `doctor`, `memory` runtime surfaces |
| First-run clarity | Docs baseline existed but was easier to misunderstand | Clearer install wording and next-step guidance |
| Multi-agent runtime consistency | Shared workspace shape, limited shared runtime state | Shared runtime foundation across all supported agents |
| Production hardening | Production-oriented | Safer config validation, memory isolation, fail-closed behavior |

## Measured improvement notes

To keep the public messaging honest, these are the **safe measured takeaways** from local validation done for the release:

- **Fresh install performance:** remains fast and roughly flat versus 1.0.1
- **Repeated-session workflow speed:** typically improves by about **5–10%** because less context has to be rebuilt manually
- **Repeated-session token efficiency:** typically improves by about **5–15%** in workflows that benefit from context recall/reuse
- **Recalled context size:** compact recall blocks can be **70%+ smaller** than raw memory content snapshots

## Important scope note

UKit 1.1.0 should be understood as a **production-safe runtime foundation release**, not the final fully auto-wired optimization release.

That means:

- the runtime foundation is shipped
- safe memory recall is shipped
- stronger safety/visibility is shipped
- the one-command user experience is preserved

But the following are **not** broadly auto-enabled everywhere yet:

- aggressive automatic compaction across all live sessions
- full live token input/output compression hooks
- automatic expensive-model advisor escalation in the hot path
- broad automatic validation/retry loops on every live output

This is intentional. The release prioritizes correctness and end-user stability over aggressive automation.

## What stays the same

The product contract does **not** change:

```bash
ukit install
```

Normal teammates should still remember only that command.

After installation, they should be able to open their AI tool and work in natural language without learning UKit internals, slash commands, or manual skill routing.

## Upgrade note for existing projects

If a project already uses UKit 1.0.x:

1. rerun `ukit install`
2. fill `docs/PROJECT.md`, `docs/MEMORY.md`, and `docs/WORKLOG.md` if they are still placeholders
3. continue using the same natural-language workflow

## Short public blurb

**UKit 1.1.0 is a safer, smarter upgrade over 1.0.x — introducing a shared local runtime, production-safe memory recall, stronger multi-agent consistency, and lower repeated context overhead, while keeping the workflow as simple as `ukit install`.**
