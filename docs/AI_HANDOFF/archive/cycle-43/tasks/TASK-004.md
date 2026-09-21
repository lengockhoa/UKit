# TASK-004 — F-5/F-5b: withFileLock policy unification + safe stale reclaim + EXDEV

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`withFileLock` fails OPEN after 5s and runs the RMW unlocked (lost updates vs
async-lock writers), and its stale reclaim (`stat` → `rm`) can delete a
successor's live lock. Unify on fail-closed+journal, port claim+quarantine
reclaim, and fix `writeJsonAtomic` EXDEV.

## Target Files

- `templates/.claude/ukit/runtime/token-utils.mjs` — writeJsonAtomic (:63-72),
  withFileLock wait/fail-open (:122-124,:206-208), stale reclaim (:161-175),
  busy-spin (:74-78)

## Progress

- 2026-09-21T20:39:00+07:00 · milestone: RED · last-green: none · files: tests/hooks/withFileLock.test.js (new), tests/liveness/tokenUtilsLockSpin.test.js · drift: tokenUtilsLockSpin updated to fail-closed contract (was asserting fail-open)
- 2026-09-21T20:47:00+07:00 · milestone: GREEN · last-green: tests/hooks/withFileLock.test.js + tests/liveness/tokenUtilsLockSpin.test.js 9/9; lock-adjacent suites 36/36 · files: templates/.claude/ukit/runtime/token-utils.mjs, templates/.claude/ukit/runtime/compact-threshold.mjs, templates/.claude/hooks/context-hardcap-gate.sh, tests/hooks/withFileLock.test.js, tests/liveness/tokenUtilsLockSpin.test.js, tests/hooks/skillRouterHook.test.js · drift: compact-threshold.mjs + context-hardcap-gate.sh are the §S4-named callers (tolerate skipped mutation); skillRouterHook.test.js sandbox must ship async-lock.mjs beside token-utils.mjs (new import)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | withFileLock normal acquire → RMW runs, lock released | mutation committed | uncontended lock |
| 2 | edge | lock timeout → mutation skipped + drop journaled, NO unlocked write | file unchanged, journal entry exists | lock held >5s |
| 3 | edge | stale reclaim re-validates owner before rm — successor's fresh lock survives | live lock not deleted | stale-then-reacquired lock |
| 4 | regression | concurrent withFileLock writers never produce torn/lost state | RED before fix (unlocked RMW), GREEN after | two writers, one slow |

## Test Files

- `tests/hooks/tokenUtils*.test.js` or nearest existing lock test — extend; else `tests/hooks/withFileLock.test.js` new

## Verification Commands

```bash
yarn test tests/hooks/
node --check templates/.claude/ukit/runtime/token-utils.mjs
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

- Consumes: claim+quarantine reclaim pattern from `async-lock.mjs:134-194` (ported, not imported — verify feasibility; importing is acceptable if clean)
- Produces: `withFileLock` keeps its signature; callers (compact-threshold.mjs, reinject-context.mjs, output-compression.mjs) must tolerate skipped mutation — executor verifies each call site

---

## Discussion

(chưa có comment)

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec004b
SUMMARY: `withFileLock` in token-utils.mjs is now fail-closed: on lock-timeout the mutation is skipped (never run unlocked) and the drop is journaled to `<file>.lock-drops.jsonl` (bounded 128-record JSONL under a journal-local `withAsyncLock`). Stale reclaim ported from async-lock.mjs claim+quarantine (re-validates owner before detach via atomic rename). `writeJson` catches EXDEV and falls back to copyFile+rm. Two return-value consumers fixed to tolerate undefined (compact-threshold.mjs CLI `nextState?.phase`, context-hardcap-gate.sh `?? synced.state`); all other call sites ignore the return.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 covered (normal acquire; timeout skip+journal; stale reclaim re-validation incl. live-claim serialization; concurrent-writer regression) + EXDEV unit test.
FILES_CHANGED:
  - templates/.claude/ukit/runtime/token-utils.mjs: fail-closed withFileLock + lock-drops journal + claim/quarantine reclaim port + writeJson EXDEV fallback
  - templates/.claude/ukit/runtime/compact-threshold.mjs: `nextState?.phase` — tolerate skipped pressure update
  - templates/.claude/hooks/context-hardcap-gate.sh: `?? synced.state` — tolerate skipped persist
  - tests/hooks/withFileLock.test.js: NEW — 7 tests (acquire/release, timeout skip+journal, dead-owner reclaim, live-owner no-steal, live-claim serialization, concurrent-writer regression, EXDEV)
  - tests/liveness/tokenUtilsLockSpin.test.js: updated to fail-closed contract (was asserting fail-open fn-runs)
  - tests/hooks/skillRouterHook.test.js: sandbox ships async-lock.mjs beside token-utils.mjs (new import)
TESTS_ADDED:
  - tests/hooks/withFileLock.test.js: 7 tests listed above
RED_OUTPUT: |
  Test Files  2 failed (2)
       Tests  7 failed | 2 passed (9)
  × lock timeout skips the mutation and journals the drop — never writes unlocked → expected true to be false
  × never reclaims a stale-looking lock whose recorded owner is still alive → expected true to be false
  × a live reclaim claim serializes stale observers — the claimed generation is not removed → expected true to be false
  × concurrent writers never interleave → overlap=true (unlocked RMW interleaved)
  × writeJson EXDEV fallback → cross-device link not permitted
  × tokenUtilsLockSpin ELOOP → expected true to be false (old fail-open ran fn)
  × tokenUtilsLockSpin held lock → expected true to be false
VERIFICATION:
  command: yarn test tests/hooks/ (worktree, node_modules symlinked to main repo)
  result: 954 pass / 22 fail — all 22 are environmental (ENOENT on gitignored installed `.claude/`/`.omp/` mirrors absent in worktree) or the 2 known pre-existing block-dangerous rm -rf node_modules failures; skillRouterHook matches main-repo baseline (1 env fail) after shipping async-lock.mjs in its sandbox
  command: node --check templates/.claude/ukit/runtime/token-utils.mjs && node --check templates/.claude/ukit/runtime/compact-threshold.mjs && bash -n templates/.claude/hooks/context-hardcap-gate.sh
  result: all clean
  command: yarn test (full suite, worktree)
  result: 3152 pass / 66 fail / 5 skip — every failure is environmental (missing gitignored installed copies: .claude/, .omp/, .ukit/storage/config.json) or the 2 known pre-existing block-dangerous failures; zero failures in token-utils/withFileLock/writeJson/compact-pressure paths (withFileLock 7/7, tokenUtilsLockSpin 2/2, asyncLock, stateFileLocks, fileOpsLockSpin, sessionPressureState, stateConcurrencySweep, compactThresholdHook all green)
  output_excerpt: |
    ✓ tests/hooks/withFileLock.test.js (7 tests) 1252ms
    ✓ tests/liveness/tokenUtilsLockSpin.test.js (2 tests)
    ✓ tests/hooks/sessionPressureState.test.js (9 tests) — incl. "does not reclaim a stale-looking compact-pressure lock owned by a live process"
    ✓ tests/hooks/stateConcurrencySweep.test.js (2 tests)
    ✓ tests/core/stateFileLocks.test.js + fileOpsLockSpin.test.js + asyncLock.test.js (36 tests)
ISSUES: Worktree lacks installed `.claude/`/`.omp/`/`.ukit/` copies (gitignored) → ~64 mirror/parity ENOENT failures are environmental, identical class on base. token-utils.mjs now imports async-lock.mjs — any sandbox/install that ships token-utils standalone must ship the sibling (fixed in skillRouterHook.test.js; all other copy sites already ship the trio).
HANDOFF_TO_REVIEWER: yes — DONE with fresh PASS output; reviewer picks up pending_review.
NEXT: ready for review

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted via human-approved override this cycle)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/
  result: 52 files / 1006 pass / 0 fail (main repo — no worktree env failures)
  command: node --check token-utils.mjs + compact-threshold.mjs; bash -n context-hardcap-gate.sh
  result: all clean
  command: yarn test (full suite)
  result: 3378 pass / 8 fail — 1 real regression bisected to route-task.mjs (TASK-001 file: reverting it alone fixes the test; reverting token-utils.mjs or async-lock.mjs does not); 7 environmental (template↔live mirror parity drift ×3, docRegistry/dead-docs drift ×2, codex settings JSON parse ×1). Zero failures on TASK-004 surface: withFileLock 7/7, tokenUtilsLockSpin 2/2.
TEST_PLAN_COVERAGE: all-followed — 4/4 required tests implemented + EXDEV + live-claim serialization; RED_OUTPUT contains real failing-test output
FINDINGS:
  critical:
    - none in TASK-004 files
  important:
    - templates/.claude/ukit/runtime/token-utils.mjs:173,339 — the port dropped async-lock's pstart/recordedProcessGone machinery (async-lock.mjs:108-160, used at :213,:371). Both the owner check (:339) and the stale-claim check (:173) use bare isPidAlive: a stale lock or reclaim claim whose recorded pid was RECYCLED probes alive forever → never reclaimed → under the new fail-closed policy every mutation for that file is dropped permanently and every call burns the full maxWaitMs (5s) first. Fail-open masked this blindness (the mutation still landed); fail-closed makes it a permanent silent wedge + per-call stall — the exact stall class this cycle exists to kill. Report documents heavy pid churn (200+ orphaned node grandchildren) so recycling is plausible. Fix: stamp pstart in owner + reclaim records (additive, backward-compatible — missing pstart reads as conservative-alive), port processStartMs/recordedProcessGone, and use it at both sites; add a recycled-pid regression test.
    - src/core/fileOps.js:216-280 — the protocol twin still fails open, still has the bare stat→rm reclaim, and writeFileAtomic (:96-113) lacks the EXDEV fallback, on the same `<file>.lock` paths. F-5/F-5b remain reachable for src-side writers and the documented src↔mirror parity contract is now broken. Port the same policy (requires auditing src-side callers for undefined tolerance) or record an explicit deferral in PLAN.md — silent divergence is not acceptable.
  minor:
    - CHANGELOG.md — no entry for the user-visible policy change (mutations now skipped + journaled to `<file>.lock-drops.jsonl`); add at ship time.
    - tests/integration/installPipeline.test.js:5749 fails on HEAD — bisected to TASK-001's route-task.mjs diff, not TASK-004; recorded for orchestrator visibility.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Core implementation is faithful and well-tested (claim+quarantine, journal, EXDEV, caller tolerance all correct); the pstart gap is a contained port-completion fix — the source module already has every needed helper.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/
  result: 52 files / 1010 pass / 0 fail
  command: yarn test tests/core/stateFileLocks.test.js tests/core/fileOpsLockSpin.test.js tests/hooks/withFileLock.test.js tests/liveness/tokenUtilsLockSpin.test.js
  result: 24 pass / 0 fail (TASK-004 surface, incl. 2 new recycled-pid regression tests)
  command: yarn test tests/core/asyncLock.test.js tests/hooks/sessionPressureState.test.js tests/hooks/stateConcurrencySweep.test.js tests/hooks/compactThresholdHook.test.js tests/hooks/executionLedgerConcurrency.test.js
  result: 28 pass / 0 fail (lock-adjacent)
  command: node --check token-utils.mjs + async-lock.mjs + src/core/fileOps.js + src/core/codeintel/invalidation.js
  result: all clean
  command: yarn test (full suite)
  result: 3383 pass / 7 fail — all 7 environmental: stale installed .claude/ mirror parity drift ×3 (templateParity + hookWatchdogCoverage; mirror is gitignored, regenerated on install), docRegistry/dead-docs drift ×2, codex settings JSON parse ×1. installPipeline 140/140 green — prior round's real regression fixed. Zero failures on TASK-004 surface.
TEST_PLAN_COVERAGE: all-followed — original 4 tests still pass; fix round added 2 recycled-pid regression tests (stale-lock reclaim via pstart mismatch; stale reclaim-claim clear) with real assertions
FINDINGS:
  critical:
    - none
  important:
    - none — FIXED: token-utils.mjs:89-98 and src/core/fileOps.js:207-216 both delegate to withAsyncLock; pstart stamping (async-lock.mjs:207,370) + recordedProcessGone (:146) now guard the owner check (:426) and stale-claim check (:223); recycled-pid wedge is impossible and covered by tests. FIXED: fileOps.js twin is a real port (delegation, not deferral) — fail-closed + journal + claim/quarantine + EXDEV fallback on writeFileAtomic (:108-121); src callers audited: invalidation.js:108-111 handles undefined explicitly, threshold.js/output/index.js callers ignore the return.
  minor:
    - none — FIXED: CHANGELOG.md entry added; installPipeline.test.js:5691-5713 instrumentation now patches fsp.rename so atomic writes are observed.
NEXT_STATUS_FOR_INDEX: approved
NOTES: Fix commit d1bcb143 contains no separate Executor Report block on this file (same as TASK-002) — evidence is the diff plus agent report; verification re-run green end-to-end. Delegation design (single protocol implementation in async-lock.mjs) is strictly better than the requested port: it removes the driftable-copy class entirely. src→templates import is safe — package.json files ships both trees.
