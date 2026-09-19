# TASK-079 — Lane-C fixes: CLI/core/scripts bugs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004/FR-005/FR-006/FR-007/FR-008, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: C` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — CLI/source-core/script hangs, unbounded spawns, src-side async-caller fixes, install-pipeline partial-apply recovery, pruner/bound fixes in `src/core/**`. Async/sync boundary fixes REQUIRE the caller census attached to the row BEFORE editing (FR-007). One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows → `cancelled_superseded` per SPEC §14.

## Target Files

- `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `scripts/**` — per register `Surface:` rows.
- `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` — new/extended regression tests.
- Foreign-set files ONLY when a lane-C row's `Cross-lane files:` field grants them (SPEC §6).
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (spawn-budget) | spawn fixes carry timeout + tree-kill consistent with caller budget | wedged fake child → bounded failure with named step error | fake-child fixture |
| 3 | edge (async-caller) | signature/caller fixes complete | caller census attached to row; every shipped call site `await`s; zero stale sync callers; `node --check` clean on every touched module | census list |
| 4 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 5 | regression | lane suite slice green | `yarn test tests/core tests/cli tests/index tests/context tests/scripts` passes; C22 src suites unaffected | full lane slice |

## Test Files

- `tests/core/c23LaneCFixes.test.js` (or per-bug `tests/{core,cli,scripts,index}/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/core tests/cli tests/index tests/context tests/scripts
node --check src/**/*.js scripts/**/*.mjs
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-C register row at `fixed` with test name + commit recorded.
- [ ] Spawn fixes: timeout + kill documented per call-site budget.
- [ ] Async-boundary fixes: caller census attached; zero stale sync callers.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: C` (+ `Cross-lane files:` grants); `audit/lane-c-cli.md` + `audit/lane-e-residual.md` evidence + caller census.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: feature-implementer
- Worktree: `.worktrees/task-079` · branch `handoff/task-079`
- Rows owned: BUG-C23-11, BUG-C23-14 (2/2 fixed)
- Installed-twin check: `bin/ukit`, `src/core/memory/store.js`, `src/core/runtimeConfig.js` are npm-package sources — no `templates/.claude/**` or installed `.claude/**` twin exists (verified by grep); no twin sync needed.

### RED_OUTPUT — BUG-C23-11
```
 FAIL  tests/core/sessionArchiveBound.test.js > caps the archive at maxArchivedSessions and evicts the oldest entries
AssertionError: expected 6 to be less than or equal to 5
 FAIL  tests/core/sessionArchiveBound.test.js > stays bounded across many hygiene runs
AssertionError: expected 18 to be less than or equal to 5
```

### RED_OUTPUT — BUG-C23-14
```
 FAIL  tests/cli/cliDeadline.test.js > exits bounded with a message when the filesystem wedges
AssertionError: expected true to be false // Object.is equality
  (spawned `bin/ukit status` still running after 15s against wedged config read — killed)
```

### Fix summary
- BUG-C23-11: `memory.maxArchivedSessions` config key (default 50, validated `pushPositiveNumberError`) threaded into `appendSessionArchive`; archive written as `[...sessions, ...archived].slice(-cap)` — oldest evicted.
- BUG-C23-14: unref'd `setTimeout` watchdog in `bin/ukit` `main()` (`UKIT_CLI_DEADLINE_MS`, default 120000); on expiry prints `[UKit] timed out after Nms — likely wedged filesystem; retry` + `process.exit(1)`; `clearTimeout` in `finally`.

### Verification Output
```
vitest run tests/core/sessionArchiveBound.test.js tests/cli/cliDeadline.test.js → 4/4 pass
vitest run tests/core tests/cli tests/index tests/context tests/scripts → 62 files, 903/903 pass
node --check src/core/memory/store.js bin/ukit → clean
git diff --name-only → bin/ukit, docs/AI_HANDOFF/BUGS-2.6.5.md, src/core/memory/store.js,
  src/core/runtimeConfig.js, tests/cli/cliDeadline.test.js, tests/core/sessionArchiveBound.test.js
  (all within Target Files + register Surface paths — isolation holds)
```

### Commits
- `c2ccff8` handoff(c23): lane-C BUG-C23-11 session archive cap
- `ba3f2c5` handoff(c23): lane-C BUG-C23-14 runCli deadline watchdog

### Status: PASS

## Reviewer Report

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: swe-2-medium
- REVIEW_TARGET_TYPE: diff (`2235d4e..e4d6e5e`)
- VERDICT: APPROVED-WITH-MINOR

### Findings
1. `src/core/memory/store.js:217-219` — minor: fractional `maxArchivedSessions` in (0,1) floors to 0; `slice(-0)` returns the whole array → cap silently disabled. Only reachable with a pathological config (validator only requires >0); suggest `Math.max(1, Math.floor(v))`.
2. `bin/ukit:24-29` — minor: 120s wall-clock covers every command; `ukit index refresh`/`ukit install` on a very large repo or slow disk could exceed it legitimately and die with a misleading "wedged filesystem" hint. Spec-mandated default and `UKIT_CLI_DEADLINE_MS` overrides, so acceptable — worth documenting.
3. `bin/ukit:26` — note: `process.exit(1)` inside the timer can orphan an in-flight async-spawned child (no tree-kill); sync `spawnSync` paths (`update.js` npm install) block the loop so the timer can't fire there — consistent with spec.

### Correctness confirmed
- BUG-C23-11: cap-at-write in `appendSessionArchive` + `slice(-cap)` evicts oldest, keeps newest — matches root cause/fix spec; `memory.maxArchivedSessions` defaulted (50) + `pushPositiveNumberError` validated; sole caller `store.js:236` passes `memoryConfig.maxArchivedSessions`.
- BUG-C23-14: unref'd watchdog, exact spec message, `process.exit(1)`, `clearTimeout` in `finally`, env override — matches fix spec; covers `readPackageVersion` too.
- Tests prove the rows: wedge stub produces real bounded exit-1 + message; archive test asserts bound + oldest-evicted + newest-retained via real `runProjectHygiene`. Normal-completion case guards the watchdog.
- No `templates/`/`.claude/` twin for the touched sources (verified); register rows updated to `fixed` with test names; diff confined to listed files.
