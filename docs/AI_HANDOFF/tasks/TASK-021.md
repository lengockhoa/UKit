# TASK-021 — Bound discovery and contain symlinks

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H10,H11,H12,H15

## Goal
Apply one top-level discovery deadline, divide the Git budget, and prevent fallback traversal from following real paths outside the project root.

## Target Files
- `src/index/buildIndex.js` — deadline/AbortSignal and root-containment check.
- `.claude/ukit/index/lib/index-core.mjs` — mirror.
- `tests/index/indexDiscoveryLiveness.test.js` — fake Git/symlink regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | Git hangs twice | total discovery respects one ceiling, not 2×15 s |
| regression | directory symlink leaves root | external file is not indexed |
| happy | normal Git repository | tracked/untracked discovery output remains equivalent |
| edge | symlink cycle inside root | terminates and indexes each real directory once |
| edge | deadline during fallback | classified timeout; no partial artifact commit |

## Test Files
- `tests/index/indexDiscoveryLiveness.test.js`
- `tests/index/indexCoreParity.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [x] Discovery has one documented wall-clock deadline.
- [x] `realpath` must equal root or begin with `root + path.sep`.
- [x] Timeout cannot replace valid prior index artifacts.

## Dependencies
- TASK-020

## Interfaces
- Consumes: `discoverProjectFiles(root,{signal,deadlineMs})`.
- Produces: snapshot or typed `IndexDiscoveryTimeoutError`.

## Discussion
Fallback may index symlinked files only when their real path remains inside root; document this explicitly.

> [2026-09-17] Executor decision: two pre-existing tests (from release 1.0.0) asserted that a
> symlinked source file pointing OUTSIDE the project root still gets indexed
> (`tests/index/indexing.test.js` "alias paths inside the repo stay searchable" and
> `tests/integration/installPipeline.test.js` "ships symlinked source-file indexing").
> That contradicts AC #2 and the Discussion rule above. Per the task file > plan > code
> precedence, the containment rule wins: both fixtures were updated so the alias target
> lives INSIDE the root (`<root>/shared/shared.js`), preserving the tests' stated intent
> (in-root alias paths stay searchable) while outside-root targets are now excluded and
> covered by `tests/index/indexDiscoveryLiveness.test.js`.

## Progress
- 2026-09-17T08:56:40+07:00 · milestone: red · last-green: none · files: tests/index/indexDiscoveryLiveness.test.js · drift: none
- 2026-09-17T08:59:10+07:00 · milestone: green · last-green: indexDiscoveryLiveness 7/7 + indexCoreParity 16/16 · files: src/index/buildIndex.js, templates/.claude/ukit/index/lib/index-core.mjs, tests/index/indexCoreParity.test.js, .claude/ukit/index/lib/index-core.mjs · drift: live mirror copy of template per worktree instruction; parity guard added to listed Test File
- 2026-09-17T09:03:20+07:00 · milestone: contain-fix · last-green: tests/index 212/212, tests/cli/indexTools 11/11, installPipeline symlinked-mirror test 1/1, verification 23/23 · files: tests/index/indexing.test.js, tests/integration/installPipeline.test.js · drift: pre-existing 1.0.0 alias tests contradicted AC #2; fixtures moved in-root (see Discussion decision above)

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer
- RED_OUTPUT:
```
 FAIL  tests/index/indexDiscoveryLiveness.test.js > ... > caps total discovery at one ceiling when git hangs instead of 2 x 15s
TypeError: discoverProjectFiles is not a function
 ❯ tests/index/indexDiscoveryLiveness.test.js:62:31
 FAIL ... (all 7 tests, same root cause)
 FAIL  tests/index/indexDiscoveryLiveness.test.js > index discovery liveness: deadline classification (TASK-021) > classifies a deadline hit during the fallback walk and preserves prior artifacts
TypeError: discoverProjectFiles is not a function
 ❯ tests/index/indexDiscoveryLiveness.test.js:196:20

 Test Files  1 failed (1)
      Tests  7 failed (7)
   Start at  08:56:26
   Duration  433ms
error Command failed with exit code 1.
```
  RED confirmed: all 7 tests failed because the liveness interface (`discoverProjectFiles`, `IndexDiscoveryTimeoutError`, `DEFAULT_DISCOVERY_DEADLINE_MS`) did not exist yet — the expected reason, not a test bug.
- Verification Output:
```
$ yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-021

 ✓ tests/index/indexCoreParity.test.js (16 tests) 280ms
 ✓ tests/index/indexDiscoveryLiveness.test.js (7 tests) 1923ms
   ✓ index discovery liveness: one deadline (TASK-021) > caps total discovery at one ceiling when git hangs instead of 2 x 15s 1566ms

 Test Files  2 passed (2)
      Tests  23 passed (23)
   Start at  09:03:15
   Duration  2.18s
```
  Widened targeted lane (discovery is shared runtime): `yarn vitest run tests/index/ tests/cli/indexTools.test.js` → 12 files, 223/223 pass. `tests/integration/installPipeline.test.js -t "symlinked source-file"` → 1/1 pass. `node --check .claude/ukit/index/lib/index-core.mjs` → OK.
- Status: PASS
- Note: Implementation — `DEFAULT_DISCOVERY_DEADLINE_MS = 30_000` (one ceiling replacing the old 2 × 15 s worst case; both git enumerations + fallback walk divide the remaining budget), exported `discoverProjectFiles(root, { signal, deadlineMs })` and typed `IndexDiscoveryTimeoutError` (deadline or AbortSignal, classified with phase/elapsedMs), `runGit` short-circuits an exhausted budget before spawn (spawnSync `timeout: 0` means unbounded), `collectFiles` enforces realpath containment against the resolved root (macOS /var → /private/var safe; symlinked dirs pruned at pop, symlinked files indexed only when their realpath stays in-root) with the existing cycle guard intact, and `buildCodeIndex`/`inspectIndexStaleness`/`isIndexStale` thread `{ signal, deadlineMs }` — discovery precedes every artifact write, so a timeout can never replace valid prior artifacts (asserted byte-identical in tests). Live mirror copied to `.claude/ukit/index/lib/index-core.mjs` (gitignored, worktree-only). `docs/WORKLOG.md`/`docs/MEMORY.md` left to the cycle closer; no INDEX.md touched.


## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - src/index/buildIndex.js:1873 — Git-backed discovery accepts tracked file symlinks using only `fs.stat`, without resolving and containing their real path. A tracked `external.js` symlink to a file outside the root is returned and subsequently indexed; apply the same fail-closed realpath containment check used by fallback traversal and add a tracked-symlink regression.
    - src/index/buildIndex.js:1049 — The fallback deadline is checked only before each stack iteration; awaited `fs.realpath`/`fs.readdir`/`fs.stat` operations (also lines 1065 and 1128) have neither a deadline race nor an abort mechanism. A stalled filesystem call can wait indefinitely, so the advertised single wall-clock discovery deadline does not bound total fallback discovery; time-bound each operation and propagate the typed timeout rather than swallowing it.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested
