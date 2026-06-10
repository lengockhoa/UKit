# TASK-004 — Bump version to 1.6.0

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §6

## Goal

Release the tighter auto-compact behavior as @ngockhoale/ukit **1.6.0** by bumping the package
version. Isolated file so it never collides with logic/config tasks.

## Target Files

- `package.json` — set `"version"` from `1.5.24` to `1.6.0`. No other fields changed.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `package.json version is 1.6.0` | `require('./package.json').version === '1.6.0'` | read package.json |
| 2 | unit (edge) | `version is valid semver major.minor.patch` | matches `/^\d+\.\d+\.\d+$/` and major.minor === `1.6` | read package.json |

## Test Files

- `tests/core/packageVersion.test.js` — new file: asserts tests 1–2.

## Verification Commands

```bash
node -p "require('./package.json').version"   # expect 1.6.0
yarn test tests/core/packageVersion.test.js
```

## Acceptance Criteria

- [ ] `package.json` version === `1.6.0`.
- [ ] Version matches semver `major.minor.patch` (test 2).
- [ ] `node -p "require('./package.json').version"` prints `1.6.0`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-06-10 · planner · claude-opus-4-8
Pure version bump, isolated to `package.json`. Independent of all other tasks — runs in Wave 1
alongside TASK-001. Note: `src/core/runtimeConfig.js` carries its own internal `version: '1.5.2'`
default string used for config schema, which is OUT OF SCOPE here (do not touch it in this task;
it belongs to runtimeConfig and is edited only by TASK-003's owner if needed — but PLAN does not
require changing it).

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: task-004-agent
Verification Output:
```
$ node -p "require('./package.json').version"
1.6.0

$ yarn test tests/core/packageVersion.test.js
yarn run v1.22.21
$ vitest run tests/core/packageVersion.test.js

 RUN  v2.1.9 /Users/lenk/DATA/WORKING/AI PROJECT/UKit/.worktrees/task-004

 ✓ tests/core/packageVersion.test.js (2 tests) 1ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
   Start at  22:56:45
   Duration  178ms (transform 12ms, setup 0ms, collect 8ms, tests 1ms, environment 0ms, prepare 34ms)

Done in 0.59s.
```
Status: PASS
Note: none

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-4-8 (host-bound; config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS
  command: yarn test tests/core/packageVersion.test.js + node -p require('./package.json').version
  result: 2 pass / 0 fail; version = 1.6.0
TEST_PLAN_COVERAGE: all-followed (exact version 1.6.0 + semver shape asserted)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Clean version bump 1.5.24 -> 1.6.0. Model isolation OK (opus-4-8 != sonnet-4-6).
