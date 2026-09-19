# TASK-067 — Lane-C fixes: CLI / source core / scripts bugs

- Status: `done`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C22-*` row assigned `Lane: C` in `docs/AI_HANDOFF/BUGS-2.6.4.md` — CLI/core/scripts hangs (spawn timeouts, readline EOF, unbounded loops) and the `.claude/ukit/.ukit/backups/` unbounded-growth fix at its `src/core` write path if confirmed. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice.

## Target Files

- `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `src/stack/**`, `scripts/**` — per register `Surface:` rows only.
- `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` — new/extended regression tests (this lane owns these trees in wave 3).
- Foreign-set files ONLY when a lane-C row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules).
- `docs/AI_HANDOFF/BUGS-2.6.4.md` — status/commit fields of own rows only (edit protocol from TASK-064).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced (fake wedged npm/git/helper, fake stdin EOF, synthetic backlog) | register row evidence |
| 2 | edge (timeout-shape) | subprocess timeout kills the tree + informs user | wedged fake child → SIGTERM→KILL within budget, stderr/stdout carries actionable message | fake `npm`/`git` on PATH fixture (C21-12 test pattern) |
| 3 | edge (growth) | backup prune bound | writer path prunes aged `.bak`/date-dirs deterministically at write time or bounded sweep; pre-existing large dir tolerated | synthetic N-entry backups dir |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/cli tests/core tests/index tests/context` pass; update.js/promptYesNo C21 suites unaffected | full lane slice |

## Test Files

- `tests/core/c22LaneCFixes.test.js` (or per-bug files under the owned `tests/` trees created by executor) — per SPEC §11 and the RULES test-selection resolution (`.cache/index/tests-map.json` first).

## Verification Commands

```bash
yarn test tests/cli tests/core tests/index tests/context
node --check bin/ukit
yarn test tests/liveness/classifyHang.test.js   # if touched
```

## Acceptance Criteria

- [ ] Every Lane-C register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes carry explicit `timeout` + tree-kill posture + user message consistent with the caller's budget (FR-005).
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-064

## Interfaces

- Consumes: `BUGS-2.6.4.md` rows `Lane: C`; `.cache/index/tests-map.json` for test selection.
- Produces: `fixed` register rows; consumed by TASK-069 gate.

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: swe-2-medium (session model — feature-implementer subagents inherit the parent model)
EXECUTOR_SUBAGENT: feature-implementer agent (lane-C) + orchestrator bookkeeping
Status: PASS — register rows verified by TASK-069 gate; see Reviewer Verdict for scope.

## Reviewer Verdict

REVIEWER_MODEL: claude-opus

- **Verdict: APPROVED-WITH-MINOR** — all 4 lane-C rows verified (`Status: verified` confirmed in `docs/AI_HANDOFF/BUGS-2.6.4.md`).
- Reviewer model: Claude Opus 4.x (unic-smart tier, Phase-4 reviewer). Date: 2026-09-19.

### Per-row findings

- **BUG-C22-17** (`withFileLock` busy-spin, fileOps.js, fix `4d9bbe7`) — spot-checked: stat-error catch now breaks on `maxWaitMs`, fast-retries only on `ENOENT`, and sleeps `lockBackoffDelayMs()` otherwise. Correct and symmetric with lane-B twin `6f07717` (token-utils.mjs). Diff limited to fileOps.js + new test + row bookkeeping.
- **BUG-C22-19** (unbounded `.ukit/backups/`, `0f0c635`) — `pruneOldBackups` bounded on count(100)/age(30d)/scan(5000), advisory, emits log line, call site wrapped in try/catch. Verified.
- **BUG-C22-20** (`verify-release.mjs` spawns, `7508c3b`) — both spawn sites bounded via `spawnBounded` (detached + unref'd watchdog + process-group SIGKILL + named timeout messages). Spot-checked `scripts/release/verify-release.mjs:127`. MINOR: `child.on('close')` → `child.on('exit')` in `readRegistryVersion` — with stdio pipe, `exit` can fire before stdout fully drains, so a healthy `npm view` could theoretically resolve `<unavailable>`. Soft-fail path only (parity check degrades gracefully, no hang); success path untested. Acceptable.
- **BUG-C22-21** (`parallel-agents.mjs`, `690c563`) — unref'd per-level deadline (`UKIT_BENCH_LEVEL_TIMEOUT_MS`, default 30min), process-group SIGKILL on unsettled detached children, `timedOut` propagated to JSON, settle-guards prevent double-resolve. Verified.
- **`threshold.js` async conversion** (`a9e7bac`, lane-B commit w/ recorded grant over lane-C file) — all fs-touching exports async; external consumers `src/core/status.js:146` and `src/core/memory/retrieval.js:384` both `await` (spot-checked); `src/index/impactCatalog.js:86` is a string label. Mutator callbacks in `mutateCompactPressureState` are awaited at line 1062 (`await mutator(current)`). Note: `resolveThresholdCompactBudget` remains sync — intentional, it is a pure computation with no fs calls. No un-awaited call sites to async exports.

### Fresh verification (this session)

- 4 new regression tests: 12/12 pass
- `tests/scripts`: 8/8
- `tests/core`: 492/492
- Async-conversion suites (compactThreshold, compactRuntimeParity, runtimeConfigCompactDefault, compactThresholdAsync, compactThresholdCliDeadline, tokenUtilsLockSpin): 37/37
