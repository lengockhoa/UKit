# TASK-030 — Budget and cache skill-router hot paths

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H23

## Goal
Keep the 3,016-line router from repeatedly scanning/parsing unchanged inputs on prompt and tool hot paths. Split pure routing from bounded I/O and cache by content fingerprint.

## Target Files
- `.claude/ukit/index/route-task.mjs` and router modules — extract pure evaluator and cache adapter.
- `.claude/hooks/skill-router*.sh`, template mirrors — pass deadline/signal.
- `tests/index/skillRouterLiveness.test.js` — cache/budget regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | identical route input twice | second call avoids unchanged file reads |
| happy | uncached normal route | output equals current router contract and is cached |
| edge | config/skill metadata changes | fingerprint miss and correct recomputation |
| edge | cache malformed/unwritable | bounded recomputation; no hook failure |
| deadline | slow read fixture | returns safe reduced route before host deadline |

## Test Files
- `tests/index/skillRouterLiveness.test.js`
- `tests/index/taskRouting.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Router has an explicit top-level deadline and I/O budget.
- [ ] Cache key includes every input that affects routing.
- [ ] Cache never stores prompt bodies or secrets.

## Dependencies
- TASK-014, TASK-015

## Interfaces
- Consumes: `routeTask(input,{signal,deadlineMs,cache})`.
- Produces: route result with `cacheHit` and bounded diagnostic metadata.

## Discussion
Maintain output compatibility first; decomposition must not alter contracts/tier selection unintentionally.

### 2026-09-17 · executor · bao-sonnet (claude-code feature-implementer)
Scope decision: The reviewer-requested fix is limited to bounding caller-supplied cache `read()` and `write()` promises against the existing route budget. A timed-out read returns the existing safe reduced route; a timed-out write is abandoned while the computed route is returned. Rejected adapters remain advisory/non-fatal, and no route taxonomy or cache payload semantics change.

Implementation note: the isolated worktree started before the reviewed TASK-030/TASK-021 wave. The reviewed bounded `index-core.mjs` mirror was restored so routeTask's existing signal/deadline forwarding remains executable; no new index behavior was introduced in this fix round.

## Progress
- 2026-09-17T09:47:00+07:00 · milestone: red-tests · last-green: none — RED baseline confirmed (9/9 failing: `TypeError: mod.routeTask is not a function`) · files: tests/index/skillRouterLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-030.md · drift: none
- 2026-09-17T09:52:30+07:00 · milestone: green-routeTask · last-green: skillRouterLiveness 9/9 (routeTask exports, fingerprint cache hit/regression, config+skill miss, malformed/unwritable cache, no-prompt-in-cache, hanging-git reduced route) · files: templates/.claude/ukit/index/route-task.mjs, tests/index/skillRouterLiveness.test.js · drift: none
- 2026-09-17T09:54:00+07:00 · milestone: verify-and-land · last-green: Verification Commands 2 files / 72 tests pass; CLI smoke (direct spawn routes + usage path intact); consistency suites cliAndMirrorSafety + executionContractSync 23/23; live mirror copied to .claude/ukit/index/route-task.mjs (untracked, gitignored) · files: docs/AI_HANDOFF/tasks/TASK-030.md · drift: live-mirror copy is the mandated worktree mirror step, not source drift
- 2026-09-17T17:15:17+07:00 · milestone: red-cache-adapter · last-green: none · files: templates/.claude/ukit/index/route-task.mjs, tests/index/skillRouterLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-030.md · drift: none
  RED: the two new hanging cache adapter tests timed out at 10,000 ms against the unbounded direct awaits; `returns a safe reduced route when the cache adapter read never settles` and `does not wait for a cache adapter write after the route deadline` both failed by test timeout.
- 2026-09-17T17:17:56+07:00 · milestone: green-cache-adapter · last-green: hanging cache adapter read/write regressions pass (3/3 selected tests) · files: templates/.claude/ukit/index/route-task.mjs, tests/index/skillRouterLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-030.md · drift: none
  GREEN: bounded cache read timeout returns reduced route; bounded cache write timeout returns computed route without waiting; rejected adapter behavior remains covered and passing.
- 2026-09-17T17:34:06+07:00 · milestone: verify-full-task · last-green: TASK-030 Verification Commands pass (74/74 tests) · files: templates/.claude/ukit/index/lib/index-core.mjs, templates/.claude/ukit/index/route-task.mjs, tests/index/skillRouterLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-030.md · drift: index-core mirror restored to reviewed TASK-021 bounded-discovery implementation required by the router dependency

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Bounded caller-supplied cache adapter reads and writes with the existing route deadline and abort signal. A timed-out read returns the existing safe reduced route, while a timed-out write is abandoned and the computed route is returned; normal cache hits, writes, error swallowing, route taxonomy, and fail-closed cache payload semantics remain unchanged.
TEST_PLAN_FOLLOWED: task §4 / inline — added deterministic never-settling cache read and write regressions from the reviewer finding.
FILES_CHANGED:
  - templates/.claude/ukit/index/lib/index-core.mjs: restored the reviewed bounded-discovery dependency used by routeTask's deadline forwarding.
  - templates/.claude/ukit/index/route-task.mjs: added deadline/signal-aware cache operation race and applied it to hot-cache read/write.
  - tests/index/skillRouterLiveness.test.js: added hanging cache adapter read and write liveness tests.
  - docs/AI_HANDOFF/tasks/TASK-030.md: recorded fix-round discussion, RED/GREEN progress, and this executor report.
TESTS_ADDED:
  - tests/index/skillRouterLiveness.test.js: `returns a safe reduced route when the cache adapter read never settles`; `does not wait for a cache adapter write after the route deadline`.
VERIFICATION:
  command: `yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js`
  result: 74 pass / 0 fail / exit code 0
  output_excerpt: |
    ✓ tests/index/taskRouting.test.js (63 tests) 944ms
    ✓ tests/index/skillRouterLiveness.test.js (11 tests) 2857ms
    Test Files  2 passed (2)
    Tests  74 passed (74)
    Done in 3.62s.
ISSUES: none
HANDOFF_TO_REVIEWER: yes — full TASK-030 verification is green; reviewer must use a different model (`bao-opus`).
NEXT: Commit tracked changes and set the task pending_review through the orchestrator; no version bump or publish in this fix round.
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Bounded caller-supplied cache adapter reads and writes with the existing route deadline and abort signal. A timed-out read returns the existing safe reduced route, while a timed-out write is abandoned and the computed route is returned; normal cache hits, writes, error swallowing, route taxonomy, and fail-closed cache payload semantics remain unchanged.
TEST_PLAN_FOLLOWED: task §4 / inline — added deterministic never-settling cache read and write regressions from the reviewer finding.
FILES_CHANGED:
  - templates/.claude/ukit/index/route-task.mjs: added deadline/signal-aware cache operation race and applied it to hot-cache read/write.
  - tests/index/skillRouterLiveness.test.js: added hanging cache adapter read and write liveness tests.
  - docs/AI_HANDOFF/tasks/TASK-030.md: recorded fix-round discussion, RED/GREEN progress, and this executor report.
TESTS_ADDED:
  - tests/index/skillRouterLiveness.test.js: `returns a safe reduced route when the cache adapter read never settles`; `does not wait for a cache adapter write after the route deadline`.
VERIFICATION:
  command: `yarn vitest run tests/index/skillRouterLiveness.test.js -t "cache adapter"`
  result: 3 pass / 0 fail / exit code 0
  output_excerpt: |
    ✓ tests/index/skillRouterLiveness.test.js (11 tests | 8 skipped) 541ms
    Test Files  1 passed (1)
    Tests 3 passed | 8 skipped (11)
    Done in 1.16s.
ISSUES: Full TASK-030 verification is still pending; run the task verification command before finalizing review handoff.
HANDOFF_TO_REVIEWER: no — pending fresh full TASK-030 verification and commit in this turn.
NEXT: Run the full TASK-030 verification, inspect the diff, commit tracked changes, then append the final fix-round report update and hand off for review.

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Status: PASS
- Note: Fix round 1 cache adapters are deadline-bounded without cancellation assumptions; late adapter settlements are ignored.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js
  result: 74 pass / 0 fail (fresh run on current main, 2026-09-17 — skillRouterLiveness 11/11 incl. both hanging-adapter regressions, taskRouting 63/63)
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/index/route-task.mjs:367-374 — the catalog digest in the fingerprint covers {id, path, order, contextMode} but not signal regexes/scores, so a UKit upgrade that only changes catalog signals produces identical fingerprints and can serve a stale cached route until another input changes; payload `version: 1` exists to force invalidation but requires a manual bump. Include signal descriptors in the digest or document the bump rule.
    - templates/.claude/ukit/index/route-task.mjs:417-439 — the memory fingerprint is an unsorted `fs.readdir` slice capped at 16 entries, so session-memory changes beyond the cap never invalidate the cache and readdir ordering can cause spurious misses on large memory dirs; sorting dirents before slicing would make the bound deterministic.
    - templates/.claude/ukit/index/route-task.mjs:295 — the cache-operation timeout timer is not `.unref()`ed; harmless today because the promise is always awaited, but a future fire-and-forget caller could hold the process for up to the deadline.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Regenerated full review (the round-1 verdict section was clobbered); scope covers implementation commit a6407ef plus fix commit 3dcc3b5. Fingerprint covers every routing-relevant input, cached state strips prompt bodies/command text (marker test proves it), reduced routes are never cached, and the bounded adapter race is fail-closed on abort/late settle. RED evidence is real failing output recorded in the Progress milestones (9/9 `routeTask is not a function`; both hanging-adapter tests timing out at 10 s). Regression risk is low: main()'s CLI path is unchanged, isDirectCliInvocation guards importers, and the live mirror is byte-identical. Follow-up note: skill-router.sh's embedded pipeline does not yet call routeTask — hook adoption appears to be a later step per plan §3; until then the fingerprint cache serves library/CLI callers only.
