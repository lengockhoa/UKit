# TASK-066 — Lane-B fixes: runtime/index/storage bugs + R1 residual (compact-threshold + execution-ledger)

- Status: `done`
- Size: `L`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — runtime-module hangs, unbounded storage growth, lock/spawn gaps — PLUS the carried residual R1 (`compact-threshold.mjs:465` sync `readFileSync` inside the hardcap deadline + `execution-ledger.mjs` module-bottom `realpathSync` inside `isDirectRun()` — recorded :1685, live tree ~:1705; verify by mechanism, not line number). R1 fix requires the FR-007 caller-enumeration step BEFORE choosing sync→async vs pre-read-before-arming. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `.claude/ukit/runtime/*.mjs` (except `hook-input.*`), `templates/.claude/ukit/runtime/**` (except `hook-input.*`) — per register `Surface:` rows; `compact-threshold.mjs` + `execution-ledger.mjs` (both copies) for R1.
- `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/index/**` — per register rows.
- `templates/.omp/**` EXCEPT `config.yml` (lane D owns), `.omp/**` EXCEPT `config.yml` — per register rows.
- `.ukit/storage/**` EXCEPT `config.json` (lane D owns) — per register rows (tee bound, backups prune, ledger/lock/payload/vision/memory bounds).
- `.claude/ukit/*.json` top-level state files (incl. `*.lock`) — per register rows.
- `tests/liveness/**` except `classifyHang.test.js` (lane C owns) — new/extended regression tests.
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6); the R1 fix may need caller files inside `.claude/hooks/*.sh` (e.g. `context-hardcap-gate.sh`) — if so the row's `Cross-lane files:` grant MUST name them explicitly before edit.
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | happy (R1) | stalled-fs capacity read inside `context-hardcap-gate` deadline | injected blocking capacity-file read → gate deadline still fires + process exits; `buildCompactThresholds` callers all functional after chosen fix | stubbed fs fixture; caller census from TASK-061/063 audits |
| 3 | edge (convergence) | growth bound actually reached | for each fixed bound: deterministic trigger (not only probabilistic), bound holds when writes stop; expected drain stated in code comment | synthetic N-file backlog fixture |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | edge (API-blast-radius) | R1 signature change updates every caller | caller census → each call site `await`s the async API (or pre-read wired); zero stale sync callers; `node --check` clean on every touched module | census list |
| 6 | regression | lane suite slice green | `yarn test tests/liveness` + `yarn test tests/index` pass; C21 bound suites unaffected | full lane slice |

## Test Files

- `tests/liveness/c22LaneBFixes.test.js` (or per-bug `tests/liveness/<name>.test.js` / `tests/index/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/index
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
bash -n .claude/hooks/context-hardcap-gate.sh   # if granted for R1 caller fix
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded (incl. the R1 row with chosen posture documented).
- [ ] R1: caller enumeration attached to the row (Discussion or Fix spec); zero stale sync callers remain; hardcap deadline verified firing under stalled-fs.
- [ ] Growth fixes: deterministic bound trigger + documented convergence; no O(n) hot-path scan beyond cap.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: B`; the R1 row (`Source: carried C21 residual`); caller census from `audit/lane-b-runtime.md` + `audit/lane-d-wiring.md`.
- Produces: `fixed` register rows; possibly async `buildCompactThresholds` signature (recorded in row Fix spec — any exported signature change must name every updated call site); consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---


## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: swe-2-medium (session model — feature-implementer subagents inherit the parent model)
EXECUTOR_SUBAGENT: feature-implementer agents (lane-B) + orchestrator bookkeeping
Status: PASS — register rows verified by TASK-069 gate; see Reviewer Verdict for scope.

## Reviewer Verdict

- **Verdict: APPROVED-WITH-MINOR**
- REVIEWER_MODEL: claude-opus — Phase-4 `code-reviewer` agent (opus tier), TASK-066 lane B
- REVIEW_TARGET_TYPE: diff
- Scope: BUG-C22-01/05/10/11/12/13/14/15/16/18/25 + R1 residual + delegated C22-07/08 hardcap sites; commits a9e7bac, 9cc2eb3, b121ac7, 19d68c6, 2fd6f55, 0c9764b, 75113b2, 9fa42e1, b902179, 6be5ef6, 151c355, 6f07717, d1b41a1.
- Date: 2026-09-19

### Findings

- **Scope — PASS.** Every diff touches only register-listed `Surface:` files or `Cross-lane files:` grants. `stop-coordinator.mjs` in a9e7bac is a same-defect-class defensive extension (module-bottom `isDirectRun` realpathSync) — lane-B file, acceptable.
- **MINOR-1 (bookkeeping + slicing): BUG-C22-10's Fix commit is misrecorded.** Row says `0c9764b`, but that commit contains only `tests/liveness/c22SweepCountCap.test.js`; the actual `output-compression.mjs` `eligibleNames` fix lives inside **060d429** (titled "lane-A BUG-C22-03") — a lane-B file edited inside a lane-A commit, violating one-bug-one-commit + TDD order. Fix is correct and green; row's `Fix commit:` should name 060d429 during bookkeeping.
- **Root cause — PASS all 11 rows.** C22-01: full fs chain converted to async `fsp` in both copies + `src/core/compact/threshold.js`; `isDirectRun` basename guard skips `realpathSync` for non-matching importers (execution-ledger + stop-coordinator); zero sync fs in the hardcap-gate armed window. C22-05: byte-append streak file shared shell↔omp `evaluateCompletion`, `stopGateMaxCrashStreaks` default 3, loud release at N+1, clean-run reset, fail-closed preserved. C22-15: unref'd 4s `UKIT_COMPACT_CLI_DEADLINE_MS` in `runCli` with stdout degrade. C22-25: child 12000 = 2000 stage + 8000 worst + 2000 margin; ceiling 52000; `.omp/config.yml` grant correctly unused. C22-10..13: overflow from full eligible listing, not 128-entry scan sample. C22-14/18: receipt-retention 30d TTL + orphan prune. C22-16: catch honours maxWait + backs off non-ENOENT.
- **R1 caller enumeration — PASS.** All call sites of the 11 converted exports across `src/`+`.claude/`+`.omp/`+`templates/` (excluding stale `.bak` backups — known C22-19 pollution) are `await`-ed or inside `await mutator(current)` lambdas; zero stale sync callers. `node --check` clean on all touched modules; `bash -n` clean on touched hooks.
- **Parity — PASS.** `diff -q` identical on all 12 touched template↔installed twins; `stopGateMaxCrashStreaks` present in both config copies (`{{ukit.version}}` placeholder diff is expected rendering).
- **NIT:** `token-utils.mjs` persistent-ENOENT stat still tight-loops until maxWait (bounded — hang class closed; CPU spin only).
- **NIT:** C22-05 streak-breaker landed in `completion-gate.sh` rather than `stop-coordinator.mjs` as the spec named — correct placement in spirit (the shell observes the crash), but the row doesn't record the substitution.

### Fresh verification (re-run this review)

- `yarn vitest run` — 11 files / **129 tests, all pass** (compactThresholdAsync 8, compactThresholdCliDeadline 3, hookChainBudget 6, c22SweepCountCap 6, tokenUtilsLockSpin 2, visionReceiptRetention 3, laneBBounds 16, compactThreshold 12, compactRuntimeParity 5, runtimeConfigCompactDefault 7, contextWindowGuard 61).
- `node tests/handoff/cycle22/completionGateCrashStreak.test.mjs` — **4/4 checks pass** (template + installed: block-to-cap → loud release → streak reset).
- `node --check` × 11 touched modules: OK. `bash -n` context-hardcap-gate.sh + completion-gate.sh: OK.
