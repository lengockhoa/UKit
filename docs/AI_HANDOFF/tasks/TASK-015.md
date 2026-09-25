# TASK-015 — async-lock: reap orphaned reclaim quarantine dirs (C79-21)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-021
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

A process dying between `quarantineReclaim`'s rename and rm leaves `*.lock.reclaim-<token>` dirs forever (2 leaked dirs already present in the live repo). Reap them lazily: on each lock-acquire attempt, best-effort sweep of sibling reclaim dirs older than staleMs.

## Target Files

- `.claude/ukit/runtime/async-lock.mjs:298-322` — add a `sweepStaleReclaims(lockPath)` helper invoked from the acquire path (bounded: one readdir on the lock's parent dir, rm dirs matching `<lock>.reclaim-*` older than staleMs; all failures swallowed).
- `template_project/.claude/ukit/runtime/async-lock.mjs` — identical edit (twins byte-identical).
- `tests/hooks/asyncLock.test.js` — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | lock acquire with clean parent dir | acquire works; sweep is a no-op | tmp dir |
| 2 | regression | stale `x.lock.reclaim-dead` dir present | dir removed during next acquire | fixture: reclaim dir w/ old mtime |
| 3 | edge (fresh reclaim) | reclaim dir newer than staleMs | NOT removed (could belong to a live reaper) | fixture w/ recent mtime |
| 4 | edge (readdir failure) | parent dir unreadable mid-acquire | sweep swallowed; lock acquisition unaffected | mock/stat failure |

## Test Files

- `tests/hooks/asyncLock.test.js` — all cases (file exists).

## Verification Commands

```bash
yarn vitest run tests/hooks/asyncLock.test.js tests/hooks/withFileLock.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Stale reclaim dirs are reaped on subsequent acquires.
- [ ] Fresh reclaim dirs are never touched (no race with a live reaper).
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `RECLAIM_FILE`/`quarantineReclaim` internals, staleMs budget already parameterized.
- Produces: `withAsyncLock` contract unchanged; filesystem hygiene restored — `*.reclaim-*` dirs are transient again.

---

## Discussion

(chưa có comment)

## Progress

- 2026-09-25T23:28:14 · milestone: orphan-reclaim-sweep GREEN · last-green: vitest asyncLock+withFileLock 30/30 · files: template_project/.claude/ukit/runtime/async-lock.mjs, tests/hooks/asyncLock.test.js · drift: none

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec015-2
SUMMARY: withAsyncLock's acquire loop now sweeps stale `<lock>.reclaim-*` quarantine dirs before each mkdir attempt via a new `sweepStaleReclaims` helper — one bounded readdir on the lock's parent, rm dirs older than staleMs, every failure swallowed — so dirs stranded by a reaper dying between rename and rm are transient again.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented (clean-parent no-op, stale orphan reaped, fresh orphan untouched, readdir failure swallowed)
FILES_CHANGED:
  - template_project/.claude/ukit/runtime/async-lock.mjs: added sweepStaleReclaims(lockPath, staleMs) after quarantineReclaim; invoked at top of the acquire `while` loop
  - tests/hooks/asyncLock.test.js: new describe 'async-lock orphaned reclaim sweep (TASK-015)' — cases 1-4
  - .claude/ukit/runtime/async-lock.mjs: gitignored installed twin synced for byte-identity (diff -q clean; not committed)
TESTS_ADDED:
  - tests/hooks/asyncLock.test.js: acquires cleanly when the parent directory has no reclaim orphans of its own; reaps a stale <lock>.reclaim-* orphan left by a dead reaper; leaves a reclaim dir newer than staleMs untouched — it may belong to a live reaper; swallows a sweep failure so lock acquisition is unaffected
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/hooks/asyncLock.test.js tests/hooks/withFileLock.test.js
  result: 30 pass / 0 fail (2 test files)
  output_excerpt: |
    ✓ tests/hooks/asyncLock.test.js (21 tests) 2408ms
    ✓ tests/hooks/withFileLock.test.js (9 tests) 2801ms
    Test Files  2 passed (2)
    Tests  30 passed (30)
ISSUES: RED confirmed before fix — 'reaps a stale <lock>.reclaim-* orphan' failed on old code (orphan survived acquire; fs.access resolved instead of rejecting). The other 3 cases are negative/guard assertions that hold trivially without the sweep. `.claude/ukit/runtime/async-lock.mjs` is gitignored (installed copy); synced for byte-identity, not committed.
HANDOFF_TO_REVIEWER: yes — file-based handoff per handoff-fullstack I3; INDEX.md update is orchestrator-owned
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (single-model host — model-match refusal overridden per PLAN.md)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/hooks/asyncLock.test.js tests/hooks/withFileLock.test.js
  result: 30 pass / 0 fail (2 files; re-run 4x total, one transient flake noted below)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented; case 1 strengthened to also assert a foreign lock's stale orphan stays out of scope. RED: sweep absent at base commit (grep 0 hits), so the reap case's `fs.access(orphan)` rejects-assertion mechanically fails on old code — executor's RED claim verified.
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - tests/hooks/asyncLock.test.js:196 — 'aborts immediately while sleeping in backoff' flaked once on first re-run (passed all subsequent runs); pre-existing timing-sensitive live-process test, not attributable to this diff but worth watching.
    - docs/AI_HANDOFF/tasks/TASK-015.md — RED evidence logged under ISSUES rather than a RED_OUTPUT field; content sufficient, format niggle only.
  correctness_notes: sweep prefix `<basename>.reclaim-` matches quarantineReclaim's `${lockPath}.reclaim-${token}` exactly; mtime>staleMs guard protects live reapers; isDirectory() skips symlink-follow rm; all failures swallowed per spec. Twins verified byte-identical (diff -q).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Bounded one readdir per acquire attempt; no contract change; residual race (sweep rm vs live-reaper rm on a borderline-stale orphan) is benign — rm is force/recursive on an already-detached generation.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
