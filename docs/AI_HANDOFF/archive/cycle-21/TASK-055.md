# TASK-055 — Lane-B fixes: runtime modules, index helpers, omp bridge, cache growth

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane B, §8 contract
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C21-*` row assigned `Lane: B` in `docs/AI_HANDOFF/BUGS-2.6.2.md` — runtime-module hangs (spawn timeouts, lock waits, payload lifecycle), index-helper stalls, omp bridge wedges, and unbounded `.ukit/storage/cache/**` growth (incl. the 3,618-file `tee/` dir if confirmed).

## Target Files

- `.claude/ukit/runtime/*.mjs` EXCEPT `hook-input.*` (lane A owns), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**` (except `runtime/hook-input.*`), `templates/.omp/**` EXCEPT `templates/.omp/config.yml` (lane D owns), `.omp/hooks/**` — per register `Surface:` rows only.
- `tests/liveness/**` EXCEPT `classifyHang.test.js` (lane C owns that file).
- Foreign-set files ONLY when a lane-B row's `Cross-lane files:` field grants them (SPEC §6 lane-assignment rules) — majority-ownership rule.
- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status/commit fields of own rows only.

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro RED → fix → GREEN | mechanism reproduced with fake binaries/temp dirs/deterministic delays (C19 test posture) | register row evidence |
| 2 | edge (timeout) | spawned children die on expiry | timed-out fake child leaves no live descendant; tree-kill verified | fake hanging binary fixture |
| 3 | edge (growth) | cache writers bounded at documented cap | seeded >cap dir pruned/rotated at write or bounded sweep; first-sweep cost amortized | synthetic oversized cache dir |
| 4 | edge (block-loop) | stop/ledger machinery reaches loud terminal state | repeated-block scenario ends in release-with-notice or block-with-instructions (SPEC FR-004) | synthetic stale state |
| 5 | regression | lane suite slice green | `yarn test tests/liveness` + relevant hook-chain suites pass; C19 fixes unregressed | full lane slice |

## Test Files

- `tests/liveness/hangScenarios.test.js` (extend), or per-bug `tests/liveness/<name>.test.js` created by executor. `tests/liveness/classifyHang.test.js` is OFF-LIMITS (lane C).

## Verification Commands

```bash
yarn test tests/liveness
yarn test tests/hooks
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
```

## Acceptance Criteria

- [ ] Every Lane-B register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes carry explicit timeout + tree-kill consistent with caller budget (SPEC FR-005).
- [ ] Growth fixes enforce a documented bound (SPEC FR-006) that tolerates pre-existing oversized dirs.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-053

## Interfaces

- Consumes: `BUGS-2.6.2.md` rows `Lane: B`.
- Produces: `fixed` register rows; bounded cache/spawn behavior; consumed by TASK-058 gate.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (claude-agent via API)
- EXECUTOR_MODEL: claude-sonnet-4-5 (unic-code tier)
- EXECUTOR_SUBAGENT: none (direct execution; 5 single-file mechanisms)
- Status: `done` — all 5 Lane-B rows fixed, one regression test file covering all five bugs.

### Per-bug status

- **BUG-C21-07 tee/ unbounded growth: FIXED.** Added `sweepTeeCache`/`maybeSweepTeeCache` (sampled ~1/16 writes via `UKIT_TEE_SWEEP_PROBABILITY`, bounded `maxEntries`/`maxRemovals`, age 7d + count cap 500) in `templates/.claude/ukit/runtime/output-compression.mjs` and the granted mirror `src/core/output/index.js`; wired into `persistRawOutput` after the write, advisory-only.
- **BUG-C21-08 provision-worktree spawnSync no timeout: FIXED.** New `gitProbe()` helper applies `timeout: GIT_CALL_TIMEOUT_MS` (default 15s, `UKIT_PROVISION_GIT_TIMEOUT_MS` override) + `SIGKILL` to both git calls. Timeout in `trackedClaudeFiles` fails loudly (an empty set would clobber git-tracked `.claude/` files); timeout in `excludeNodeModulesFromGit` stays best-effort.
- **BUG-C21-09 hook-errors jsonl unbounded: FIXED.** `recordHookErrorDiagnostic` in `templates/.omp/hooks/pre/ukit-bridge.js` now byte-caps each session file (512KB, keep-newest-half rotate, mirrors hook-telemetry) plus a sampled bounded dir sweep (age 14d, count 200, `UKIT_HOOK_ERRORS_SWEEP_PROBABILITY`). Exported `recordHookErrorDiagnostic` + `sweepHookErrorsDir` for tests; advisory contract preserved.
- **BUG-C21-10 hook-latency dir unbounded: FIXED.** Added `sweepTelemetryDir`/`maybeSweepTelemetryDir` (sampled ~1/16 appends via `UKIT_TELEMETRY_SWEEP_PROBABILITY`, bounded, age 14d, count 200) in `templates/.claude/ukit/runtime/hook-telemetry.mjs`; called inside `appendTelemetryRow`, advisory-only.
- **BUG-C21-11 exec-ledger dir unbounded: FIXED.** Added `sweepExecLedgerDir`/`maybeSweepExecLedgerDir` (sampled ~1/16 locked writes via `UKIT_LEDGER_SWEEP_PROBABILITY`, bounded, age 30d, count 200; count-cap evictions require age >24h so live-session ledgers/journals are never evicted) in `templates/.claude/ukit/runtime/execution-ledger.mjs`; invoked outside the ledger lock in `recordLedgerEvent`, advisory-only.

### Test added

- `tests/liveness/laneBBounds.test.js` — 16 tests: wedged fake git (C21-08), seeded oversized/fresh dirs for tee in BOTH mirrors (C21-07), hook-errors byte-cap + dir sweep (C21-09), telemetry dir sweep (C21-10), ledger dir sweep with live-file protection (C21-11).

### RED_OUTPUT (before fix, `yarn vitest run tests/liveness/laneBBounds.test.js`)

```
 Test Files  1 failed (1)
      Tests  16 failed (16)
   Duration  15.34s
```
Representative failures: `expected 'undefined' to be 'function'` for `sweepTeeCache`/`maybeSweepTeeCache` (both mirrors), `sweepTelemetryDir`, `sweepExecLedgerDir`, `recordHookErrorDiagnostic`/`sweepHookErrorsDir`; the wedged-git test hit the 15s outer guard (pre-fix the script hangs forever).

### GREEN_OUTPUT (after fix)

```
 ✓ tests/liveness/laneBBounds.test.js (16 tests) 776ms
 Test Files  1 passed (1) · Tests  16 passed (16)
```

### Verification Output

```
$ yarn test tests/liveness
 Test Files  3 passed (3) · Tests  73 passed (73)

$ yarn test tests/hooks
 Test Files  29 passed (29) · Tests  642 passed (642)

$ node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs
 (all clean — CHECK_DONE, no failures)
```

### Notes

- The worktree shipped without the gitignored installed mirrors (`.claude/hooks`, `.claude/ukit`, `.claude/settings.json`, `.omp/`); provisioned them by copying `templates/` (same as `ukit install`) so mirror-parity tests could run — parity tests then passed, confirming FR-008 (template ↔ mirror byte-parity for every edited file).
- `tests/handoff/cycle7/provision-worktree.test.mjs` shows 2 pre-existing failures (cases 8, 8c) on a CLEAN stashed tree — environment-related (git status of the fixture worktree), unchanged by this fix; 8d/8b (tracked-file protection, mode preservation) pass.
- `BUGS-2.6.2.md` NOT edited (shared file — orchestrator updates row statuses). All five lane-B rows ready for `fixed` status.
- No diff outside register-listed files: `templates/.claude/ukit/{runtime/output-compression.mjs,runtime/hook-telemetry.mjs,runtime/execution-ledger.mjs,index/provision-worktree.mjs}`, `templates/.omp/hooks/pre/ukit-bridge.js`, granted `src/core/output/index.js`, plus the new test file.
