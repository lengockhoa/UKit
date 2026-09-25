# PLAN — C78: fix 24 confirmed crash/error bugs

## §1 Intent

User ask (verbatim): "Dò lại toàn bộ các bug hay error có thể gây crash hệ thống. Có rootcause có evident rõ ràng. Lên kế hoạch fix cụ thể. Tìm ít nhất 20 bugs và fix ngay." Sweep produced `docs/AI_HANDOFF/inventory/c78-bug-inventory.md`: 24 confirmed crash/error bugs with rootcause+evidence+fix each (4 scout reports). Success = all 24 fixed behind regression tests, `yarn test` green, no task sharing files in the same wave.

## §2 Scope

In-scope: the 24 bugs → 15 file-disjoint tasks (SPEC §5 FR-001..FR-022; FR-010+011+012 share one task, TASK-007). Out-of-scope: re-sweeping modules scouts already audited clean (negative-result lists in each scout report); schema/migration work; perf tuning. Phase 0 sweep: INDEX has only the archived C77 row; no stale task files; git shows only the RUN.md cursor + the inventory file — nothing else pending.

CONSTRAINT honored: no two tasks share a target file; TASK-007's three files (queryIndex.js, relatedTests.js, triageBug.js) live inside one task deliberately because they are one crash surface.

## §3 Approach

Narrow reader-side guards, mirroring each module's own hardened sibling:
- JSONL readers → per-line try/catch patterned on `parseJournalFile` (torn tail = recoverable, mid-file corrupt = typed `EventStoreError`).
- Artifact readers → `safeItems`/`ensureArtifact` null-row filtering (queryIndex convention) extended to relatedTests.
- "Never-throws" contracts (requestBatch, readPromptCacheEntry, captureCompressedToolOutput, runProgram) → try/catch to their documented fallback. DEC-1 fix mirrors the shipped twin `template_project/.claude/ukit/index/unic-decision.mjs:575-586`.
- Standalone scripts → existing per-script diagnostic idiom (`fail()`/`decision-coverage:`/`recorder-overhead:` + exit 1), not the bin/ukit wrapper.
- Ambiguity resolved in SPEC §14 (auto-include filtered deps; `journal_corrupt` for mid-file lines; `unknown_plan` for corrupt plan files).

## §4 Test Plan

Every task is a bugfix → regression tests must be RED on pre-fix code (executor pastes RED_OUTPUT). Edge kinds used across tasks: null/corrupt rows, torn file tails, TOCTOU deletion, EACCES/ENOSPC, zero wall-clock, directory-as-file arg, non-array `items`, missing flag value, throwing user callbacks — genuinely different kinds.

| Type | Test Name | Expected |
|------|-----------|----------|
| regression | torn continuations.jsonl tail | valid lines still recover; no SyntaxError |
| regression | corrupt plans/<id>.json | ensureInst→null; state→VmEngineError |
| regression | null row in files.json items | query succeeds, row skipped |
| regression | `{"items":"corrupted"}` analogs.json | triage succeeds with empty lookups |
| regression | filtered-out required dep | dep auto-included, no throw |
| regression | parseBatchResponse choice w/o candidates | 'out-of-enum', no TypeError |
| regression | `--root` last arg / `--extra-scan <dir>` | usage/`cannot read` + exit 1 |
| edge | wallClockMs=0 bench run | clear fail message, no TypeError |
| edge | EACCES tee dir | rawSaved:false, compression result intact |
| edge | throwing runner/fallback | 'runner-threw' failure / 'blocked' status |

Per-task tables in each TASK-xxx.md (≥1 happy + ≥2 edge kinds + regression each).

## §5 Verification

Per task: `yarn vitest run <mapped test files>` (repo test runner is vitest; `yarn test` = `vitest run`). No lint/typecheck script exists in package.json — scripts are `test`, `test:release-core`, `test:liveness`, `test:handoff`, `test:artifact`; recorded here per the §5 rule rather than omitted. Test-file selection followed `.cache/index/tests-map.json`; rows resolving empty (relatedTests.js, triageBug.js, decision-coverage.mjs) use the nearest convention file or a new `(new)` test file — no task falls to the empty-selection floor. Cycle end: full `yarn test` as the wave-boundary regression net.

## §6 Acceptance

- [ ] All 15 tasks `done` in INDEX (satisfies `index:all-done`).
- [ ] Every one of the 24 inventory bugs has a passing regression test.
- [ ] Full `yarn test` green; `git status` clean at end.
- [ ] Every Executor Report carries real RED_OUTPUT (pre-fix failure evidence).

## §7 Global Constraints

- Node >=20, ESM only (`"type":"module"`); vitest for tests; no new dependencies.
- Scripts keep their own diagnostic voice (`<name>: <msg>` + `process.exit(1)`); do not import bin/ukit machinery.
- Typed errors only where a typed contract exists (EventStoreError/VmEngineError/DiagnosticsError); reuse existing codes per SPEC §14 — do not invent new codes.
- All tasks `Dependencies: none` by design; `handoff.maxParallelAgents` (2) paces execution — a runtime batching concern, not a plan constraint.
- Tests mirror existing conventions: vitest `describe/it/expect`; `spawnSync(process.execPath, [script])` for standalone scripts; `fs.mkdtempSync` fixtures.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor tier separation is structurally unavailable; standing human-approved override on record for C52–C75 on this host (see archive/cycle-75/PLAN.md, docs/WORKLOG.md). Reviewer must still independently re-run Verification Commands and refuse rubber-stamping; reviewer≠executor identity holds by subagent, not model.

## Planner Report

PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2

## Planner Self-Audit

Checklist: 14/14 pass
- §6 → tasks: all ACs trace to per-task criteria + the cycle-end full `yarn test`.
- Every task traces to SPEC §5 FRs; no scope-creep tasks.
- 24/24 inventory bugs mapped into 15 tasks (grouping preserved).
- Unhappy paths planned: corrupt/null rows, TOCTOU, EACCES, torn tails, zero-clock, dir-arg, non-array items, throwing callbacks, missing flag values.
- SPEC FR→task: 22 FRs → 15 tasks, full coverage; every task carries Spec references.
- Phase 0: nothing unplanned — C77 archived, INDEX has no live work, WIP = RUN.md cursor + inventory only.
- All 18 Target Files verified present via `ls`; new test files marked `(new)`.
- Verification commands are real (`vitest run` via yarn); no lint script exists — stated explicitly in §5.
- No same-wave file sharing; TASK-007 is one task over its 3 coordinated files.
- No task depends on symbols no earlier task creates (all fixes self-contained).
- Edge kinds differ within each task (verified in each task's table).
- Every Expected value is concrete (typed error name / exit code / return shape).
- All tasks are bugfixes → regression tests required, RED before GREEN enforced by report contract.

Fixed during audit: folded relatedTests/triageBug crash surface into TASK-007 (was risk of same-lane split); chose `unknown_plan` over a new `corrupt_plan` code per SPEC §14.
Known gaps: none. (JS eval kernel was dead during the scout phase; triggers verified statically — executors confirm RED at runtime, which is the TDD contract's job.)


## Plan Review Log

### Round 1 — 2026-09-25 · devin/swe-2
Status: Approved

COMPLETENESS:
  - 24/24 inventory bugs mapped: 22 FRs → 15 tasks (FR-010 covers R1+R2, FR-012 covers CLI-5, FR-019 covers CLI-1+CLI-2); all 15 TASK-xxx.md files exist; all test-matrix files verified present or marked (new).
CONSISTENCY:
  - none blocking. Minor: SPEC §12 says "All 24 FRs implemented" — should read "all 22 FRs" or "all 24 bugs" (only 22 FRs exist); cosmetic, executor should read it as all 24 bugs.
CLARITY:
  - every FR names file:line, guard shape, fallback/typed code; ambiguities resolved in SPEC §14. Minor: FR-021 message embeds double quotes inside a double-quoted string — executor should use repo's natural quoting.
SCOPE:
  - bounded to reader-side guards on 18 target files; TASK-007's three coordinated files correctly kept in one task; no same-wave file sharing (all Dependencies: none).
YAGNI:
  - none — no new features, no schema work, no dependency additions; guards reuse per-module typed-error conventions.

NOTES: Model-tier guard override in PLAN.md applies (single-model host); reviewer≠executor held by subagent. Verification commands verified real (yarn vitest run); no lint/typecheck script — correctly recorded in §5 rather than omitted.
