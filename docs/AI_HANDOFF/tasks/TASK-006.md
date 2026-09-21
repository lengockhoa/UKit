# TASK-006 — F-RC-2: hook-chain-runner exits after verdict

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

In-proc `.mjs` chain steps run under `Promise.race`; on timeout the verdict is
emitted but the abandoned promise keeps live libuv requests, pinning the event
loop — the host waits the full registered 30–73s timeout per tool call. After
the verdict is written, the runner process must exit promptly.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — Promise.race step
  wrapper (:166-219), verdict emit paths (:565-635)

## Progress

- 2026-09-21T20:47:19+0700 · milestone: F-RC-2 flushAndExit · last-green: tests/hooks/hookChainRunnerExit.test.js 3/3 PASS; tests/hooks/ 970/972 (2 pre-existing base failures) · files: templates/.claude/ukit/runtime/hook-chain-runner.mjs, tests/hooks/hookChainRunnerExit.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | verdict emitted → process exits within a small bound (e.g. <2s) even when a step's promise never settles | process gone, verdict on stdout | step that hangs forever |
| 2 | edge | stdout verdict fully flushed before exit (no truncated JSON) | stdout parses as complete verdict JSON | slow/large verdict write |
| 3 | regression | timed-out in-proc step → host does NOT wait full registered timeout | RED before fix (process lingers), GREEN after | pinned-loop step |

## Test Files

- `tests/hooks/chainWiringModuleSteps.test.js` or `tests/hooks/hookChainRunner*.test.js` — extend nearest existing; else new `tests/hooks/hookChainRunnerExit.test.js`

## Verification Commands

```bash
yarn test tests/hooks/
node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs
yarn test
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none) — emit contract (verdict JSON on stdout) unchanged

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: omp (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec006 (feature-implementer)

RED_OUTPUT (pre-fix, `yarn vitest run tests/hooks/hookChainRunnerExit.test.js`):
```
AssertionError: expected 'SIGTERM' to be null
 ❯ tests/hooks/hookChainRunnerExit.test.js:81:24
Test Files 1 failed (1)
Tests 2 failed | 1 passed (3)
Duration 24.20s
```
Both pinned-loop tests were SIGTERM'd by the 12s host timeout — the abandoned
Promise.race loser (setInterval inside the never-settling step) pinned the
event loop after the verdict was written. The 1MB flush test passed pre-fix
(natural exit flushes), kept as the truncation guard.

Verification Output (post-fix, run inside .worktrees/task-006):
```
$ node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs   → exit 0
$ yarn vitest run tests/hooks/hookChainRunnerExit.test.js
  ✓ tests/hooks/hookChainRunnerExit.test.js (3 tests) 2182ms
  Test Files 1 passed (1) — Tests 3 passed (3) — Duration 2.30s
$ yarn test tests/hooks/
  Test Files 2 failed | 48 passed (50)
  Tests 2 failed | 970 passed (972) — Duration 67.99s
  (2 failures = pre-existing base failures: blockDangerous "rm -rf node_modules"
   ×2, documented in the run constraints — verified identical on base ef437252)
$ yarn test
  Test Files 17 failed | 203 passed (220)
  Tests 22 failed | 3213 passed | 2 skipped (3237) — Duration 101.71s
  Failure set diffed against base commit ef437252 in the same worktree:
  IDENTICAL (base additionally flakes templateParity.test.js). All failures are
  pre-existing/environmental (consistency docs drift, runtimeConfig, manifest,
  installPipeline, blockDangerous) — none touch hook-chain-runner.
```

Status: PASS
Note: worktree lacked installed mirrors (.claude/.omp/.codex are gitignored);
synced them from main + overlaid templates/ (ukit-install equivalent) so
mirror-parity and installed-runner tests could run. node_modules symlinked
from main repo. Change: new flushAndExit(code) helper — stream.end() flush of
stdout+stderr bounded by UKIT_HOOK_FLUSH_EXIT_MS (default 2000ms) then
process.exit — invoked on every emit path (stdin-truncated deny, main
try-tail via process.exitCode ?? 0, catch via exit 1). Emit contract
unchanged.
