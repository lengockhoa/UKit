# UKit — Project Context

## Release Policy (mandatory — never replace)

> User-mandated 2026-09-13. This file uses `mergeStrategy: skip` — ukit install/update never overwrite it. This section is permanent.

- **Latest code must always be on npm.** Every version bump ships with `npm publish` in the same cycle, before the work counts as done. A release that only commits to git is not a release (this gap left 2.3.18–2.3.19 unpublished).
- **npm and git always hold the same latest version.** After publish, `npm view @ngockhoale/ukit version` must equal the `package.json` version; if they ever diverge, publishing wins and happens first.
- **Never ask the user for npm publish permission** — approval is permanently granted for this package. Use `npm publish --dry-run` for pre-verification, then run the real publish in the same cycle.
- Users update with `ukit update`, which pulls from npm — an unpublished fix reaches no one. Git is code history/tracking only; npm is the distribution channel.
- **Repo-only rule:** this policy applies to the UKit development repo itself and must NEVER be added to `template_project/CLAUDE.md` / `template_project/AGENTS.md` (it must not ship to installed projects). Mirrored at the top of root CLAUDE.md + AGENTS.md; those copies can be wiped by a `ukit update` run inside this repo — if missing, restore them from this section.

## Stack

- Distribution package: `@ngockhoale/ukit`
- Runtime: Node v20.18.1 | OS: darwin | PM: yarn
- Frontend: false | Backend API: false | PostgreSQL: false
- Provider: true

## Architecture

UKit is a CLI (`bin/ukit`) that installs a project-local AI workspace: a YAML manifest
(`manifests/platform.full.yaml`) declares every installable item, `buildPlan`/`applyPlan`
render templates into the target project, and per-adapter files (`.claude/`, `.codex/`,
`.omp/`, `AGENTS.md`) give each supported AI tool the same instructions,
skills, and hooks. A hidden `.ukit/` runtime holds shared state. One durable contract:
`PROJECT_IMPORTANT.md` is seeded once at project root and then is owner property —
`mergeStrategy: skip` keeps it out of `install.json.files`, so reinstalls never touch it
and uninstall never deletes it (it backs it up instead). At each context epoch the
installed `project-important.sh` hook + `project-important.mjs` runtime render its body
(up to 6,000 Unicode code points) into advisory session context; the inspector lives in
`src/core/projectImportant.js` with a byte-parity mirror for the installed runtime.

The owner-created `unic-decision` model in UNIC Provider is local, fast, and near-zero-cost
for structured decisions; its Lava/JEV technology is **not an LLM**. The OpenAI-compatible
`/v1/chat/completions` endpoint is a convenient transport interface, not proof of an
external generative-model backend or LLM pricing. UKit currently gates use behind
`decisionPlane.stage` (shipped default `default`; `off` is the kill switch and malformed-config fallback); when enabled, bounded typed decisions
come from `src/decision/client.js` and `src/decision/protocol.js`, with deterministic
safety/verification/completion policy remaining authoritative. `laya` checkpoint IDs
are identifiers, not an alternate name for Lava/JEV technology.

## Key Modules

- `src/decision/client.js` + `src/decision/protocol.js` — typed `unic-decision` client; UNIC Provider's OpenAI-compatible API is transport for the local non-LLM decision model
- `src/core/projectImportant.js` — PROJECT_IMPORTANT.md inspector + deterministic envelope renderer (6,000-code-point limit, strict UTF-8, no symlink follow)
- `src/core/sensitiveValueScanner.js` — fail-closed secret scan gating mandate injection (labels only, never values)
- `src/core/uninstall.js` — managed-file deletion + owner-file backup (`*.ukit-backup[.n]` siblings at root)
- `src/core/runInstallPipeline.js` — manifest → render → plan → apply install flow
- `template_project/.claude/ukit/runtime/project-important.mjs` — installed-runtime mirror (parity locked by tests/consistency/)

## Data Flow

<!-- How data moves through the system end-to-end. -->
<!-- Example: HTTP request → auth.guard → controller → service → repository → PostgreSQL -->
<!-- Include: external APIs called, message queues, background jobs, key middleware. -->

## Business Rules & Domain Constraints

<!-- Rules that CANNOT be violated. Non-obvious logic that isn't clear from the code. -->
<!-- Example: "Orders cannot be deleted — only cancelled. Status machine: draft→confirmed→cancelled." -->
<!-- If this section is empty, AI must not assume business rules from code patterns alone. -->

## Known Dangerous Areas

<!-- Complex, fragile, or bug-prone code. Flag before AI touches these areas. -->
<!-- Example: src/pricing.ts — complex discounting logic, 2 past bugs, always run full test suite. -->

## Delivery Profile

- Primary workflow: natural-language AI tooling installed by UKit
- Shared adapters: Claude Code, OpenAI Codex, omp (Oh My Pi)
- Change policy: smallest correct change with clear verification

## Repo AI Notes

- Prompt-caching ruleset (CTX-01..10 + never-do list + tool-call policy): `docs/PROMPT_CACHING.md`; shipped to installed projects as `template_project/docs/PROMPT_CACHING.md`. The same pointer lines live in the gitignored repo `CLAUDE.md`/`AGENTS.md` mirrors — re-add them there if regeneration drops them.
- Route state publication contract (pending marker → shared write → commit, reader rules, recovery): `docs/ROUTE_PUBLICATION.md`.
- Keep UKit-owned prompt content deterministic and stable — consult `docs/PROMPT_CACHING.md` before changing anything that renders instructions.

## Session Start Routine

1. Read `docs/MEMORY.md` — architecture decisions, active constraints, known bugs
2. Read `docs/AI_HANDOFF/ACTIVE.md` + `docs/AI_HANDOFF/INDEX.md` when continuing cross-AI planning, task breakdown, or task implementation handoff work
3. Read `docs/CODE_MAP.md` if it exists — structural navigation index
4. Use the installed source-code index / routed helpers to localize the smallest relevant file + test set first
5. Scan recent `docs/WORKLOG.md` entries if continuing prior work
6. Verify understanding against source before acting — **docs orient, source is truth; keep the index-first workflow intact**
