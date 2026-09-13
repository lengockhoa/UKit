# UKit — Project Context

## Release Policy (mandatory — never replace)

> User-mandated 2026-09-13. This file uses `mergeStrategy: skip` — ukit install/update never overwrite it. This section is permanent.

- **Latest code must always be on npm.** Every version bump ships with `npm publish` in the same cycle, before the work counts as done. A release that only commits to git is not a release (this gap left 2.3.18–2.3.19 unpublished).
- **npm and git always hold the same latest version.** After publish, `npm view @ngockhoale/ukit version` must equal the `package.json` version; if they ever diverge, publishing wins and happens first.
- **Never ask the user for npm publish permission** — approval is permanently granted for this package. Use `npm publish --dry-run` for pre-verification, then run the real publish in the same cycle.
- Users update with `ukit update`, which pulls from npm — an unpublished fix reaches no one. Git is code history/tracking only; npm is the distribution channel.
- **Repo-only rule:** this policy applies to the UKit development repo itself and must NEVER be added to `templates/CLAUDE.md` / `templates/AGENTS.md` (it must not ship to installed projects). Mirrored at the top of root CLAUDE.md + AGENTS.md; those copies can be wiped by a `ukit update` run inside this repo — if missing, restore them from this section.

## Stack

- Distribution package: `@ngockhoale/ukit`
- Runtime: Node v20.18.1 | OS: darwin | PM: yarn
- Frontend: false | Backend API: false | PostgreSQL: false
- Provider: true

## Architecture

<!-- 3-5 sentences describing what this system does, its main components, and how they connect. -->
<!-- Fill in after initial setup. If empty, AI must read source carefully — no shortcuts. -->

## Key Modules

<!-- path/ — what it is responsible for — entry point if non-obvious -->
<!-- Example: src/auth/    — JWT + session management        — auth.service.ts -->
<!-- Example: src/orders/  — core business logic             — orders.service.ts -->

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
- Shared adapters: Claude Code, OpenAI Codex, OpenCode, omp (Oh My Pi)
- Change policy: smallest correct change with clear verification

## Repo AI Notes

- Prompt-caching ruleset (CTX-01..10 + never-do list + tool-call policy): `docs/PROMPT_CACHING.md`; shipped to installed projects as `templates/docs/PROMPT_CACHING.md`. The same pointer lines live in the gitignored repo `CLAUDE.md`/`AGENTS.md` mirrors — re-add them there if regeneration drops them.
- Keep UKit-owned prompt content deterministic and stable — consult `docs/PROMPT_CACHING.md` before changing anything that renders instructions.

## Session Start Routine

1. Read `docs/MEMORY.md` — architecture decisions, active constraints, known bugs
2. Read `docs/AI_HANDOFF/ACTIVE.md` + `docs/AI_HANDOFF/INDEX.md` when continuing cross-AI planning, task breakdown, or task implementation handoff work
3. Read `docs/CODE_MAP.md` if it exists — structural navigation index
4. Use the installed source-code index / routed helpers to localize the smallest relevant file + test set first
5. Scan recent `docs/WORKLOG.md` entries if continuing prior work
6. Verify understanding against source before acting — **docs orient, source is truth; keep the index-first workflow intact**
