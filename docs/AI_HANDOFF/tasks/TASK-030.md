# TASK-030 — Budget and cache skill-router hot paths

- Status: `ready`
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
Scope decision: `routeTask(input,{signal,deadlineMs,cache})` is implemented inside `templates/.claude/ukit/index/route-task.mjs` (exported; `main()` now runs only on direct CLI invocation). The hot cache uses its own file `.claude/ukit/route-hot-cache.json` (separate key namespace) so `main()`'s existing post-pipeline `route-cache.json` behavior is untouched. Wrapper `skill-router*.sh` is NOT edited: it already self-exits at `UKIT_HOOK_DEADLINE_MS` and never spawns route-task.mjs; `routeTask` picks its default deadline up from `UKIT_ROUTE_DEADLINE_MS` / `UKIT_HOOK_DEADLINE_MS` env so the existing watchdog convention flows in without wrapper churn. Cache entries never store prompt bodies (`promptText`, `lastExplicitUserPromptText`, `commandText` stripped); on a hit the returned state restores `lastExplicitUserPromptText` from the current input so output stays compatible. Reduced (deadline-hit) routes are never cached.

## Progress
- 2026-09-17T09:47:00+07:00 · milestone: red-tests · last-green: none — RED baseline confirmed (9/9 failing: `TypeError: mod.routeTask is not a function`) · files: tests/index/skillRouterLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-030.md · drift: none
- 2026-09-17T09:52:30+07:00 · milestone: green-routeTask · last-green: skillRouterLiveness 9/9 (routeTask exports, fingerprint cache hit/regression, config+skill miss, malformed/unwritable cache, no-prompt-in-cache, hanging-git reduced route) · files: templates/.claude/ukit/index/route-task.mjs, tests/index/skillRouterLiveness.test.js · drift: none
- 2026-09-17T09:54:00+07:00 · milestone: verify-and-land · last-green: Verification Commands 2 files / 72 tests pass; CLI smoke (direct spawn routes + usage path intact); consistency suites cliAndMirrorSafety + executionContractSync 23/23; live mirror copied to .claude/ukit/index/route-task.mjs (untracked, gitignored) · files: docs/AI_HANDOFF/tasks/TASK-030.md · drift: live-mirror copy is the mandated worktree mirror step, not source drift

## Executor Report

### RED_OUTPUT (first run of tests/index/skillRouterLiveness.test.js, before implementation)
```
 FAIL  tests/index/skillRouterLiveness.test.js > ... > never stores prompt bodies or command text in the cache
TypeError: mod.routeTask is not a function
 ❯ tests/index/skillRouterLiveness.test.js:259:30

 FAIL  tests/index/skillRouterLiveness.test.js > skill router liveness: one top-level deadline (TASK-030) > returns a safe reduced route before the host deadline when a read hangs
TypeError: mod.routeTask is not a function
 ❯ tests/index/skillRouterLiveness.test.js:288:32

 Test Files  1 failed (1)
      Tests  9 failed (9)
   Start at  09:46:43
   Duration  670ms
error Command failed with exit code 1.
```
All 9 tests failed with the same expected reason: `routeTask` (and the deadline/IO-budget exports) did not exist yet. One test was tightened after RED (cache-hit deep-equality now compares with `cacheHit` overridden, since hit vs miss legitimately differ on that flag); RED was captured before any implementation existed.

### Implementation Summary
- `templates/.claude/ukit/index/route-task.mjs`: added exported `routeTask(input,{signal,deadlineMs,cache})` + `DEFAULT_ROUTE_DEADLINE_MS` (2500ms; env `UKIT_ROUTE_DEADLINE_MS`, or `UKIT_HOOK_DEADLINE_MS`-400) + `DEFAULT_ROUTE_IO_BUDGET` (64 I/O ops per bounded scan) + `ROUTE_HOT_CACHE_FILENAME`. Hot cache file: `.claude/ukit/route-hot-cache.json` (own key namespace `route-hot-v1`, stored via existing `cache-utils.mjs` lock/atomic writers; default adapter with fault-tolerant read/write). Fingerprint covers prompt/command/target/taskType/adapter/namespace/vision inputs, catalog digest, per-skill stat tuples, config content, index generated-at, project verification metadata, bounded memory/output-history metadata — every routing-relevant input. On a miss it recomputes through the same `prepareTaskRoute`/`ensureFreshIndex`/`finalizeTaskRoute` pipeline as `main()` under one top-level deadline with `signal`/`deadlineMs` forwarded into `isIndexStale`/`buildCodeIndex` via `ensureFreshIndex`; deadline/signal expiry returns a safe reduced route (pure text-derived, zero skills, no I/O) and reduced routes are never cached. Cached entries never store prompt bodies (`promptText`/`lastExplicitUserPromptText`/`commandText` stripped at rest; `lastExplicitUserPromptText` restored from current input on hit for output compatibility). `main()` is now invoked only on direct CLI execution (import-safe module); its own flow, `route-cache.json`, shared state and audit writes are untouched. `ensureFreshIndex` gained optional `{signal,deadlineMs}` pass-through (omitted = previous behavior).
- `tests/index/skillRouterLiveness.test.js`: 9 tests covering the task's Test Cases table (identical-input regression with a git-invocation counter, uncached contract vs `deriveTaskRoute` oracle + cache equality, config-change miss, skill-metadata miss, malformed cache, unwritable/throwing cache adapter, no-prompt-bodies-in-cache, hanging-git deadline → reduced route below host deadline).

### Verification Output
```
$ yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js
 ✓ tests/index/skillRouterLiveness.test.js (9 tests) 2344ms
 Test Files  2 passed (2)
      Tests  72 passed (72)
   Start at  09:52:24
   Duration  2.61s
Done in 2.93s.
```
Lint/typecheck: N/A per task. Extra targeted evidence (same turn): CLI smoke — direct `node route-task.mjs` still routes and writes `route-cache.json`/`skill-router-state.json`; dynamic import runs no CLI side effects (exports verified); `tests/consistency/cliAndMirrorSafety.test.js` + `tests/consistency/executionContractSync.test.js` 23/23. Live mirror `templates/.claude/ukit/index/route-task.mjs` → `.claude/ukit/index/route-task.mjs` copied inside the worktree (gitignored, byte-identical). `skill-router.sh` was NOT modified (no wrapper change needed — see Discussion), so no wrapper mirror step applies.

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- Status: PASS
- Note: `main()` CLI behavior preserved byte-for-byte on the printed-state path; the hot cache is a separate file/namespace so `main()`'s `route-cache.json` (route-v3 post-pipeline keys) keeps working untouched. TASK-028 execution-ledger/lock files untouched. Acceptance criteria met: top-level deadline + I/O budget exported and enforced at phase boundaries; cache key covers every routing-relevant input; cache never stores prompt bodies (verified by marker test) and contains no secrets (only opaque keys, skill ids, compact route summaries).

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: templates/.claude/ukit/index/route-task.mjs:563 and :681 — `routeTask()` awaits the caller-supplied cache adapter without racing it against the remaining deadline or abort signal. A non-settling `cache.read()` kept `routeTask(..., { deadlineMs: 100 })` pending past 1s, reintroducing an unbounded hot-path wait; bound cache read/write to the route budget (return a reduced route on a timed-out read; abandon a timed-out write) and add a hanging-cache regression test.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested
