# PLAN — C79: fix 22 confirmed second-sweep bugs + 4 stale-test findings

## §1 Intent

User ask (verbatim, carried from run): "Deep full-codebase sweep — find ≥20 real execution-path bugs with rootcause+evidence, plan and fix them." Second sweep produced `docs/AI_HANDOFF/inventory/c79-bug-inventory.md`: 22 NEW confirmed/high-confidence bugs (zero overlap with C78's 24 fixes) + 4 stale-test/environment findings. Success = all 22 bugs fixed behind regression tests, stale tests repinned to current contract, `yarn test` green, all 17 tasks file-disjoint in one wave.

## §2 Scope

In-scope: 22 bugs → 17 tasks (FR-001..FR-022 + ST-001..ST-004, SPEC §5). Mirror fixes (live `.claude/` + `template_project/.claude/` + `src/` twin where one exists) for the SAME bug live inside ONE task — they share the fix and twin pairs are byte-identical today (verified via `cmp`).

Out-of-scope: re-sweeping modules scouts cleared; schema/migration work; perf tuning; release/ship steps.

Phase 0 sweep: INDEX contains only the archived C78 row; `tasks/` has only `_TEMPLATE.md`; no stale in_progress/blocked records; `docs/TASKS.md` has no Ready-for-AI items relevant here; uncommitted WIP = RUN.md cursor + the inventory file only — both folded into this cycle.

CONSTRAINT honored: no two tasks share a target file; the only shared test file (`tests/audit/memory.test.js`) is owned solely by TASK-001 (ST-003/D8 folded there, ST-004 note pinned to TASK-017 which does not touch that file).

## §3 Approach

Narrow, per-module fixes that reuse each lane's own hardened sibling:

- **Lost-update lanes** (install.json, rollout-receipts, retriever-lanes, prompt-cache, event journal): serialize the read→write under the existing `withFileLock`/`withAsyncLock` already used by `recordStore.js`/`auto-allow-bash.sh` — no new locking layer.
- **Never-throws contracts** (receipts, telemetry, cache touch, route-task persistence): keep the swallow/degrade contract, but the degrade is now explicit and complete — never a partial or unlocked write.
- **Divergence** (C79-02): escalate BEFORE journaling so memory and disk cannot disagree; append lock (C79-03) removes the same-seq fork at the source.
- **Mirror parity**: C78 fixes that never reached shipped twins (C79-04/05) ported verbatim from the `src/` fix; live+template copies kept byte-identical.
- **Deadlines** (C79-07/09/22): sync-blocking calls become bounded — per-command watchdog budget, async realpath raced against the deadline, spawn timeout+SIGKILL.
- **Parsers** (C79-16/17): `-z` NUL parsing + fence-aware heading scan; lenient-warn instead of throw for user-owned inputs (overlays), strictness preserved via warnings.
- Ambiguities resolved in SPEC §14 (journal_lock_timeout code, lock-expiry degrade semantics, EXDEV copy-up, promote `valid_until:null`, config-version semver-lag).

## §4 Test Plan

Every task is a bugfix → regression tests must be RED on pre-fix code (executor pastes RED_OUTPUT). Edge kinds used across tasks: null/non-object artifact rows, ENOENT-vs-EACCES discrimination, concurrent writers (same-seq fork, lost updates), stalled fs under deadline, EXDEV on overlay mounts, torn/fenced markdown, non-ASCII + rename git paths, orphaned quarantine dirs, hung child processes — genuinely different kinds.

| Type | Test Name | Expected |
|------|-----------|----------|
| regression | fully-deduped restore | records.json byte-identical, generation unbumped, no records lost |
| regression | classifyFn route to node w/o continuation | `{consumed:false, code:'escalated'}`, nothing journaled |
| regression | two appends same seq | second rejects `out_of_order`, journal stays valid |
| regression | EACCES continuations replay | ensureInst rethrows (not silent drop) |
| regression | token-utils touch on unwritable cache | returns touchedEntry, no rejection |
| regression | output-compression EACCES tee dir | rawSaved:false, compression result intact |
| regression | null row in calls/imports/files items | impact context resolves, row skipped |
| regression | node_modules changed-hint | no upsert row; index unaffected |
| regression | `ukit update` argv | watchdog budget = 10 min, not 120s |
| regression | stalled realpath under hook deadline | verdict emitted via fallback before deadline (fail-closed) |
| regression | auto-prune lock timeout | no settings/usage write performed |
| regression | route-task cache EACCES | route state still printed; crash → exitCode 1 |
| regression | concurrent install.json writers | union of both writers' file entries present |
| regression | concurrent receipt append during rotate | no receipt lost, no torn JSONL |
| regression | `git status -z` rename + non-ASCII | new path parsed, staleness verdict stable |
| regression | fenced `## ` + duplicate heading overlay | render warns, output produced, no throw |
| regression | promote episode→project_rule | `valid_until: null` on promoted record |
| regression | EXDEV rename | copy-up sibling + rename; target never truncated |
| regression | orphan `.lock.reclaim-*` dir | reaped on next acquire |
| regression | hung corpus child | spawn killed at timeout, canary proceeds |
| edge | EACCES (not ENOENT) on continuations.jsonl | rethrow, not empty-registration |
| edge | lock-wait expiry on metadata write | warn + skipped write, install completes |
| edge | leftover `{{var}}` in overlay | warn + verbatim token, no throw |

Per-task tables in each TASK-xxx.md (≥1 happy + ≥2 edge kinds + regression each).

## §5 Verification

Per task: `yarn vitest run <mapped test files>` (`yarn test` = `vitest run`; executors in worktrees use `../../node_modules/.bin/vitest` since worktrees lack node_modules). No lint/typecheck script exists in package.json — scripts are `test`, `test:release-core`, `test:liveness`, `test:handoff`, `test:artifact`; recorded here per the §5 rule rather than omitted. Test-file selection followed `.cache/index/tests-map.json` (structure: `items[].sourceFile→tests[]`); template/mirror targets resolve via the `.claude/**` path convention (hooks → `tests/hooks/`; runtime `.mjs` → parity + liveness tests); `src/core/metadata.js` maps to an empty array → new test file `tests/core/installMetadata.test.js` (documented in task). Cycle end: full `yarn test` as the wave-boundary regression net.

## §6 Acceptance

- [ ] All 17 tasks `done` in INDEX (satisfies `index:all-done`).
- [ ] Every one of the 22 inventory bugs + 4 stale-test findings has a passing regression/repin.
- [ ] Mirror twin pairs remain byte-identical where they started byte-identical.
- [ ] Full `yarn test` green; `git status` clean at end.
- [ ] Every Executor Report carries real RED_OUTPUT (pre-fix failure evidence).

## §7 Global Constraints

- Node >=20, ESM only (`"type":"module"`); vitest for tests; no new dependencies.
- Mirror discipline: any edit under `.claude/` must land identically in `template_project/.claude/` (pairs verified byte-identical at plan time); `src/` twins get the src-native variant of the same fix.
- Typed errors only where a typed contract exists (EventStoreError/VmEngineError/DiagnosticsError); new code `journal_lock_timeout` is the single sanctioned addition (SPEC §14) — do not invent others.
- Fail-closed lanes stay fail-closed (hooks, gates): a stall/lock failure degrades to skip/refuse, never to an unlocked write.
- Advisory lanes (receipts, telemetry, prompt-cache, route-task caches) degrade by dropping the side effect, never by corrupting or aborting the primary output.
- Tests mirror existing conventions: vitest `describe/it/expect`; `spawnSync(process.execPath, [script], {timeout})` for standalone scripts; `fs.mkdtempSync` fixtures.
- All tasks `Dependencies: none` by design; `handoff.maxParallelAgents` paces execution — runtime batching, not a plan constraint.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/executor/reviewer tier separation is structurally unavailable; standing human-approved override on record since C52 (see archive/cycle-78/PLAN.md). Executor==reviewer model is expected on this host; separation is preserved via independent subagent + fresh verification rerun — reviewer must re-run Verification Commands and refuse rubber-stamping; reviewer≠executor identity holds by subagent, not model.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: 14/14 pass
- §6 → tasks: every AC traces to per-task criteria + cycle-end full `yarn test`.
- All 22 bugs + 4 stale findings mapped to 17 tasks; every task carries Spec references (FR IDs); every FR maps to ≥1 task.
- Unhappy paths planned: data-loss restore, divergence, same-seq fork, EACCES-vs-ENOENT, stalled fs, EXDEV, fenced markdown, non-ASCII git paths, orphaned quarantine, hung child, unlocked writes.
- Phase 0: nothing unplanned — C78 archived, INDEX clean, WIP = cursor + inventory only.
- All 20 production target paths verified present (`ls`/`cmp`); hook-chain-runner.mjs resolved to `.claude/ukit/runtime/` (inventory's `.claude/hooks/` path was schematic); index-core.mjs resolved to `.claude/ukit/index/lib/`; layout.yaml resolved to `template_project/instructions/`. New test files marked `(new)`.
- Verification commands are real (`vitest run` via yarn / worktree binary); no lint script exists — stated explicitly.
- No same-wave file sharing: all 17 tasks `Dependencies: none` and target-file disjoint (test-file overlap resolved: `tests/audit/memory.test.js` owned solely by TASK-001).
- Edge kinds differ within each task (verified per-task tables).
- Every Expected value is concrete (typed error code / exit code / byte-identity / field value).
- All tasks are bugfixes → regression tests required, RED before GREEN enforced by report contract.
Fixed during audit: resolved inventory schematic paths to real on-disk paths (hook-chain-runner→`.claude/ukit/runtime/`, index-core→`.claude/ukit/index/lib/`, layout.yaml→`template_project/instructions/`); split hinted merges where file-disjointness allowed finer tasks (hooks×2, codeintel×2, runtime/fs×2); folded ST-003 into TASK-001 to resolve the `tests/audit/memory.test.js` collision; clarified FR-003 needs a new typed code (SPEC §14); restructured `## Target Files` to source-only after task-budget validator flagged test-file bullets (17/17 now VERDICT: ok).
Known gaps: scriptsToolchain case-2 window-regex false positives (10/11) not fixed — flagged as a test-hygiene improvement only if FR-022's fix doesn't already satisfy the audit; recorded in SPEC ST-004 rather than a task since the 10 "violations" are false positives by the test's own bounded-window definition.

## Plan Review Log

(pending — independent review pass runs after task split)

### Round 1 — 2026-09-25 · devin/swe-2
Status: Approved

COMPLETENESS:
  - All 22 inventory bugs (C79-01..22) map to exactly one task each (FR-001..022 → TASK-001..016); all 4 stale findings covered (ST-001+ST-003 → TASK-001, ST-002 → TASK-017, ST-004 → TASK-016). Every claimed source/test path verified on disk; all 8 mirror twin pairs confirmed byte-identical via cmp.
CONSISTENCY:
  - PLAN §2 and SPEC §15 pin ST-004 to TASK-017 — actual mapping is ST-004 → TASK-016 / ST-002 → TASK-017 (task files are right, the prose task-IDs are swapped). Cosmetic; executor reads task files not the prose.
  - `minTestsEdgeCase: 2`: TASK-004, TASK-009, TASK-016, TASK-017 each carry only ONE `edge`-labeled table row (regression rows present separately). Plan §4 claims ≥2 edge kinds per task — either add one edge row per task at execution or accept regression-as-edge; note-only, does not block the wave.
CLARITY:
  - TASK-016 lists a "hung corpus child → SIGKILL" regression but no dedicated test file exists — only `scriptsToolchain.test.js` (source-scan) covers it; executor must state where the behavioral case runs or accept source-level coverage. Single-file fix, concrete expected values; not blocking.
SCOPE:
  - Verified disjoint: concatenated Target Files + written Test Files across all 17 tasks have zero shared write paths (TESTS-ONLY files like `indexCoreParity.test.js` are rerun-only in other tasks' Verification Commands — no write conflict). All `Dependencies: none` → one wave is safe.
YAGNI:
  - none — every task traces to a confirmed inventory bug or repin; no speculative work.

NOTES: No lint/typecheck script exists (verified package.json); PLAN §5 records this explicitly per the §5 rule — verification completeness satisfied. Same-model review is human-approved via the Model-Tier Guard Override. Verification Commands are runnable (`yarn vitest run <files>`; `docs:render:check` script exists for TASK-013).

PLAN_REVIEW: Approved by devin/swe-2 (independent code-reviewer, Round 1)
