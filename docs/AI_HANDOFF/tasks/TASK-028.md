# TASK-028 — Ship the CTX ruleset: templates/docs/PROMPT_CACHING.md + manifest item + CLAUDE/AGENTS pointer + C17 proposal queue

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (adopt table), §3.4, §4 (TASK-028 rows)

## Goal

Encode the adopted CTX-01..10 ruleset (roadmap §6, canonical IDs from TASK-026) as guidance that
SHIPS with UKit installs: a distilled `templates/docs/PROMPT_CACHING.md` (CTX rules + §6.3
never-do list + short §10.1 tool-call policy + per-vendor cheat sheet) registered in the install
manifest with `mergeStrategy: overwrite_with_backup` (so `ukit update` refreshes it — never
`docs/PROJECT.md`, which is `mergeStrategy: skip`), a short `## Prompt Caching` pointer section
added byte-identically to `templates/CLAUDE.md` and `templates/AGENTS.md`, a minimal 2-3-line
pointer in repo-local `CLAUDE.md` + `AGENTS.md` (repo CLAUDE.md content is NEVER copied into
templates/ — Release Policy), and the deferred/rejected Track B/C queue recorded in
`docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`. The tool-call policy ships as GUIDANCE only —
roadmap §10.1 itself requires A/B before any default behavior change, so no hook/runtime behavior
changes here.

## Target Files

- `templates/docs/PROMPT_CACHING.md` — (new) shipped guidance: CTX-01..10 (exact IDs), §6.3 never-do list, short §10.1 tool-call policy (the 9 steps, condensed), per-vendor cheat sheet (mechanism + minimum tokens + discount + official-docs links, no dated spec numbers), "upstream docs ≠ UNIC guarantees" note, "verify against current docs" links. No repo-local paths.
- `manifests/platform.full.yaml` — (modify) new item `docs-prompt-caching`: `type: config`, `sourceTemplate: docs/PROMPT_CACHING.md`, `targetPath: docs/PROMPT_CACHING.md`, `mergeStrategy: overwrite_with_backup`, `enabledByDefault: true`, `packs: [core]` — following the existing docs-* item pattern (e.g. `docs-bugfix` at `:174-175`).
- `templates/CLAUDE.md` — (modify) add `## Prompt Caching` section (~6-10 lines: why, pointer to `docs/PROMPT_CACHING.md`, CTX-01..10 one-liner list).
- `templates/AGENTS.md` — (modify) the SAME `## Prompt Caching` section, byte-identical body (heading-name parity enforced by `tests/consistency/contextDocsParity.test.js`).
- `CLAUDE.md` — (modify, repo-local) 2-3-line pointer to the ruleset under an existing section; minimal by design.
- `AGENTS.md` — (modify, repo-local) same 2-3-line pointer as repo `CLAUDE.md`.
- `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` — (new) one-paragraph proposal recording the DEFER/REJECT queue from PLAN §2 (usage normalizer/UsageRecord, cost engine, transport observer, capability registry, UNIC adapter, benchmark runner/suites, compaction retuning — deferred as host-owned Track B/C runtime per roadmap §14 "không tạo module giả"; §17.1 new CLI commands — rejected per UKit no-new-commands policy) + revisit conditions (UNIC publishes a contract; host exposes new extension points).

## Progress

<!-- Append milestone entries per the fixed format (see template comment). -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy (install wiring) | `manifest item valid and selectable` | `yarn vitest run tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js` passes with the new `docs-prompt-caching` item present; `grep -n 'docs-prompt-caching' manifests/platform.full.yaml` finds the item | manifest currently has 147 items, none named docs-prompt-caching |
| 2 | happy (guidance complete) | `shipped doc carries rules + never-do + tool policy` | shipped doc lists CTX-01..CTX-10 (distinct IDs ≥ 10), the §6.3 never-do items, and a condensed §10.1 tool-call policy section; `grep -cE 'CTX-(0[1-9]|10)\b' templates/docs/PROMPT_CACHING.md` ≥ 10 | new file |
| 3 | edge (parity drift) | `CLAUDE/AGENTS section parity` | `## Prompt Caching` exists in BOTH `templates/CLAUDE.md` and `templates/AGENTS.md` with byte-identical body; `yarn vitest run tests/consistency/contextDocsParity.test.js` stays green (it compares `##` sections by heading NAME) | templates pair currently has no Prompt Caching section |
| 4 | edge (content invariant) | `no repo leakage / no dated specs in shipped doc` | `grep -nE '/Volumes/|docs/AI_HANDOFF|2\.3\.[0-9]+' templates/docs/PROMPT_CACHING.md` returns 0 hits; shipped doc contains no dated pricing claims (links out instead), no handoff config values, and no UNIC-guarantee phrasing (upstream = hypothesis note present) | new file |
| 5 | regression (nếu bug fix) | N/A — new guidance surface, no pre-existing behavior changed (justified: nothing regressed; suites in #1/#3 guard the new wiring) | — | — |

## Test Files

- (none new — verification runs the existing suites listed in #1/#3 plus the greps in #2/#4; a
  docs+manifest task has no unit-testable behavior beyond those guards)

## Verification Commands

```bash
# manifest + parity + config-docs lanes (two runs cover all four suites)
yarn vitest run tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js
yarn vitest run tests/consistency/contextDocsParity.test.js tests/consistency/configDocsSync.test.js

# structure + leakage + completeness greps (expect: item found; 1 section per file; >=10 IDs; no leakage output; policy hit; file exists)
grep -n 'docs-prompt-caching' manifests/platform.full.yaml ; grep -c '^## Prompt Caching' templates/CLAUDE.md templates/AGENTS.md ; grep -cE 'CTX-(0[1-9]|10)\b' templates/docs/PROMPT_CACHING.md
grep -nE '/Volumes/|docs/AI_HANDOFF|2\.3\.[0-9]+' templates/docs/PROMPT_CACHING.md ; grep -cn 'ool-[Cc]all [Pp]olicy\|tool calling' templates/docs/PROMPT_CACHING.md ; ls docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md
```

Note: this repo has NO lint/typecheck script in package.json (verified 2026-09-13) — the vitest
suites above are the gate.

## Acceptance Criteria

- [ ] `templates/docs/PROMPT_CACHING.md` exists: CTX-01..10 (exact IDs from `docs/PROMPT_CACHING.md`) + §6.3 never-do + condensed §10.1 tool-call policy + per-vendor cheat sheet + official-docs links + upstream-≠-UNIC-guarantee note.
- [ ] Manifest item `docs-prompt-caching` present with `mergeStrategy: overwrite_with_backup`; manifest suites green.
- [ ] `## Prompt Caching` section byte-identical in both `templates/CLAUDE.md` and `templates/AGENTS.md`; parity test green.
- [ ] Repo `CLAUDE.md` + `AGENTS.md` carry the same minimal pointer, identical to each other; NO repo-CLAUDE.md content copied into templates/.
- [ ] `docs/PROJECT.md` untouched (stays `mergeStrategy: skip`).
- [ ] `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` records the full DEFER/REJECT queue with reasons + revisit conditions.
- [ ] Zero leakage hits in the shipped doc (grep #4); tool-call policy is guidance-only (no hook/runtime change).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-026 — the shipped doc is the distillation of the canonical doc's CTX-01..10 IDs and
  vendor cheat-sheet facts.

## Interfaces

- Consumes: `docs/PROMPT_CACHING.md` (TASK-026) ruleset IDs `CTX-01`..`CTX-10` + vendor section
  names (`## Anthropic`, `## OpenAI`, `## DeepSeek`, `## GLM`, `## MiniMax`) — the shipped cheat
  sheet mirrors those names verbatim; roadmap §6.3 never-do list and §10.1 tool-call policy as
  content sources.
- Produces: manifest item id `docs-prompt-caching` (install target
  `<project>/docs/PROMPT_CACHING.md`, refreshed on `ukit update`); `## Prompt Caching` section
  heading present in the templates CLAUDE/AGENTS pair (TASK-029's CHANGELOG references this as
  the user-facing feature); `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` as the C17 queue
  entry point.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Scope delta applied (coordinator, post-P2-report): ruleset is the roadmap's CTX-01..10 (was
draft R1..R12); shipped guidance now also carries the §6.3 never-do list and the short §10.1
tool-call policy — guidance-only, because §10.1 mandates A/B measurement before any default
behavior change and PLAN §7 forbids behavior changes this cycle. Added the PROPOSAL-C17 queue
file as this task's deliverable (PLAN §2 DEFER/REJECT rows).

### 2026-09-13 · planner · bao-opus
Budget dismissal (target-file-count 7 > maxTargetFiles=3; verification-minutes 11 > 10 after
consolidation): the files are one semantic
deliverable — shipped guidance (new doc + its manifest wiring), its two pointer pairs (2-10 line
edits each, parity-locked), and the one-paragraph C17 queue file. Splitting would review pointer
sections separately from the doc they point at, with no independent test cycle gained; Size
stays S.

### 2026-09-13 · planner · bao-opus
→ @executor: keep the pointer section SHORT (6-10 lines) — it loads into every session's system
prompt in installed projects, and token discipline is the point of this cycle. The heavyweight
content belongs in `templates/docs/PROMPT_CACHING.md`, read on demand. `templates/CLAUDE.md` is
266 lines / `templates/AGENTS.md` 275 today; heading bodies must match byte-for-byte or
contextDocsParity fails. Do not touch repo `docs/PROMPT_CACHING.md` (TASK-026's file), hooks
(TASK-027's files), or `docs/UNIC-CACHING-ROADMAP.md` (user-authored input, read-only).

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->
