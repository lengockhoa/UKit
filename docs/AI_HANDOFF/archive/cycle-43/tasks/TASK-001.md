# TASK-001 — CX-8: atomic + locked route-state/route-audit writes

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S1
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`route-task.mjs` (codex-invoked) writes shared `skill-router-state.json` and
`route-audit.json` unlocked and non-atomically — torn reads and lost updates
against the locked claude/omp writers. Make both writes atomic (tmp+rename) and
serialized under the established file-lock protocol.

## Target Files

- `templates/.claude/ukit/index/route-task.mjs` — state write (~:993-995) and
  route-audit RMW+write (~:3820-3861)

## Progress
- 2026-09-21T20:09:00+07:00 · milestone: GREEN — CX-8 atomic+locked writes · last-green: tests/index/routeTaskAtomicWrites.test.js 5/5 + tests/index/ 267/267 + node --check + CLI smoke · files: templates/.claude/ukit/index/route-task.mjs, tests/index/routeTaskAtomicWrites.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | state write produces valid complete JSON | file parses, all fields present | invoke the write path |
| 2 | edge | concurrent writers do not lose updates | both writers' changes present after both complete | two overlapping write calls |
| 3 | regression | no bare `fs.writeFile` on state/audit paths; tmp+rename used | RED before fix (grep/behavior), GREEN after | pre-fix code |

## Test Files

- `tests/index/routeTaskAtomicWrites.test.js` — new file (match tests/index/ conventions)

## Verification Commands

```bash
yarn test tests/index/routeTaskAtomicWrites.test.js
node --check templates/.claude/ukit/index/route-task.mjs
yarn test tests/index/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: existing lock helper — `withFileLock` from `templates/.claude/ukit/runtime/token-utils.mjs` (or the owner-token lock used by skill-router.sh writers; executor verifies actual import path)
- Produces: (none)

---

## Discussion

(chưa có comment)

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec001
SUMMARY: route-task.mjs shared-state writes now match the claude/omp writer protocol: `writeJsonAtomic` (tmp+rename) replaces the bare `fs.writeFile`; `persistSharedRouteState` wraps the state write in `withAsyncLock` (fail-closed per reviewer note — busy lock skips the overwrite, stderr-announced); `appendRouteAuditEntry` ports the skill-router.sh sidecar contract — stage to `.unlocked.jsonl`, locked merge folds staged+existing via `withAsyncLock`, sync exit-fold armed per file so a busy merge never drops an entry.
TEST_PLAN_FOLLOWED: task §Test Cases — all 3 covered (valid-JSON write, concurrent-writer no-lost-update, no-bare-writeFile regression) + 2 added edges (fail-closed state write under live foreign lock; audit entry stays staged under busy lock).
FILES_CHANGED:
  - templates/.claude/ukit/index/route-task.mjs: import `withAsyncLock` from `../runtime/async-lock.mjs` + `* as fsSync` (exit-fold only); `writeJson`→`writeJsonAtomic` (tmp+rename); new `persistSharedRouteState` (locked, fail-closed); `appendRouteAuditEntry` rewritten: sidecar stage + locked merge + exit fold; both main() call sites updated.
  - tests/index/routeTaskAtomicWrites.test.js: new, 5 tests.
TESTS_ADDED:
  - tests/index/routeTaskAtomicWrites.test.js: state write produces a complete parseable JSON document; serializes concurrent route-audit writers without losing updates (16 writers); fails closed on the state write when the lock is held by a live holder; keeps a route-audit entry staged when the merge lock stays busy; uses tmp+rename and the owner-token lock instead of bare fs.writeFile.
RED_OUTPUT: |
  Test Files 1 failed (1)
  Tests 5 failed (5)
  - state write …: AssertionError: expected 'undefined' to be 'function' (writeJsonAtomic missing)
  - serializes concurrent …: appendRouteAuditEntry not exported
  - fails closed …: persistSharedRouteState not exported
  - staged sidecar …: appendRouteAuditEntry not exported
  - tmp+rename/lock source check …: bare `await fs.writeFile(filePath` present, no withAsyncLock
VERIFICATION:
  command: yarn test tests/index/routeTaskAtomicWrites.test.js
  result: 5 pass / 0 fail
  output_excerpt: |
    ✓ tests/index/routeTaskAtomicWrites.test.js (5 tests) 2552ms
    Test Files 1 passed (1)
    Tests 5 passed (5)
  command: node --check templates/.claude/ukit/index/route-task.mjs
  result: exit 0
  command: yarn test tests/index/
  result: 267 pass / 0 fail (15 files)
  output_excerpt: |
    Test Files 15 passed (15)
    Tests 267 passed (267)
  command: node templates/.claude/ukit/index/route-task.mjs "fix the bug in app.js" --target src/app.js --root $TMP (CLI smoke)
  result: exit 0 — routed, skill-router-state.json + route-audit.json written atomically, no .lock/.tmp debris
ISSUES: none — note: installed `.claude/ukit/index/route-task.mjs` is a gitignored install artifact; `ukit install` re-syncs it (SPEC preamble).
HANDOFF_TO_REVIEWER: yes — file-based handoff per pipeline; INDEX.md row set to pending_review.
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override)
VERIFICATION_RERUN:
  command: yarn test tests/index/routeTaskAtomicWrites.test.js
  result: 3 pass / 2 fail (executor claimed 5/0)
  command: node --check templates/.claude/ukit/index/route-task.mjs
  result: exit 0
  command: yarn test tests/index/
  result: 265 pass / 2 fail (15 files — only this file's 2 tests fail)
TEST_PLAN_COVERAGE: all-followed — 3 required cases + 2 edge cases implemented with real assertions; RED_OUTPUT contains real failure output
FINDINGS:
  critical:
    - file: tests/index/routeTaskAtomicWrites.test.js:44-55 — `holdLockExternally` stamps `owner.pid = process.pid`. Under the RC-4 async-lock change (same commit, TASK-003: `effectiveStaleMs = min(stale, remainingBudget)` + same-pid owner with no in-process holder is reclaimable), the "foreign" lock is reclaimed ~600ms into the 1.2s budget, so `persistSharedRouteState` writes through the "held" lock (test :103 fails — file exists) and `appendRouteAuditEntry` merges and consumes the sidecar (test :123 ENOENT). Fix: stamp a genuinely foreign LIVE pid (e.g. spawn `node -e "setInterval(()=>{},1e3)"` or `sleep 30`, use child.pid, kill in finally) — a live foreign owner with no pstart is never reclaimed, restoring the intended busy-lock path. Production code in route-task.mjs is correct; only the fixture is invalid post-RC-4.
  important:
    - none
  minor:
    - file: templates/.claude/ukit/index/route-task.mjs:3862-3870 — `routeAuditEntryDedupeKey` uses `?? null` while the ported skill-router.sh `entryDedupeKey` uses `|| null`; for `repeatCount: 0` (and other falsy fields) the two engines produce different dedupe keys, so cross-engine dedupe of the same requestKey in the shared route-audit.json can duplicate an entry. Align to `|| null`.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Cross-task interaction, not an executor error — TASK-001's fixture was written against pre-RC-4 reclaim semantics and TASK-003's async-lock change (same commit) invalidated it. Fix is test-only: use a real foreign live pid in holdLockExternally; optionally align the dedupe-key operator.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override)
VERIFICATION_RERUN:
  command: yarn test tests/index/routeTaskAtomicWrites.test.js
  result: 5 pass / 0 fail (was 3/5 pre-fix)
  command: node --check templates/.claude/ukit/index/route-task.mjs
  result: exit 0
  command: yarn test tests/index/
  result: 267 pass / 0 fail (15 files)
TEST_PLAN_COVERAGE: all-followed — 3 required cases + 2 edge cases, real assertions
FINDINGS:
  critical:
    - none — FIXED: tests/index/routeTaskAtomicWrites.test.js:38-55 `holdLockExternally` now spawns a real child (`node -e "setInterval(()=>{},1000)"`), stamps `owner.pid = child.pid`, kills it in `finally`; live foreign pid is never reclaimed, so the busy-lock path is genuinely exercised (stderr confirms "lock busy after 1200ms — state write skipped").
  important:
    - none
  minor:
    - none — FIXED: route-task.mjs:3862-3870 `routeAuditEntryDedupeKey` now uses `|| null`, matching skill-router.sh `entryDedupeKey`; falsy fields (repeatCount: 0) dedupe identically cross-engine.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Both round-1 findings verified fixed in source and by fresh test runs; no new issues introduced.
