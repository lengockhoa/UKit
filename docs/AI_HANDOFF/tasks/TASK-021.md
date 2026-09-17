# TASK-021 — Bound discovery and contain symlinks

- Status: `done`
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

## Progress
- 2026-09-17T17:10:05+07:00 · milestone: red-fix-round-1 · last-green: prior verification 23/23; new tracked-symlink and stalled-fallback regressions fail against main · files: tests/index/indexDiscoveryLiveness.test.js · drift: none
- 2026-09-17T17:22:44+07:00 · milestone: green-fix-round-1 · last-green: discovery+liveness and mirror parity 34/34; broader index+CLI 255/255; mirror syntax check passed · files: src/index/buildIndex.js, templates/.claude/ukit/index/lib/index-core.mjs, tests/index/indexDiscoveryLiveness.test.js, docs/AI_HANDOFF/tasks/TASK-021.md · drift: none

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Fixed both reviewer-identified discovery gaps in the source builder and its standalone shipped mirror. Git candidates now resolve final realpaths and are accepted only when contained by the resolved project root; fallback realpath, readdir, and stat operations share the top-level deadline and typed timeout failures propagate fail-closed.
TEST_PLAN_FOLLOWED: task §4 / task Test Cases and Verification Commands; existing task plan covered Git hang, symlink containment, normal Git parity, symlink cycles, and fallback timeout/artifact safety.
FILES_CHANGED:
  - src/index/buildIndex.js: bounded discovery filesystem operations, shared root containment, tracked-symlink filtering, and typed timeout propagation.
  - templates/.claude/ukit/index/lib/index-core.mjs: equivalent adapted standalone mirror fix without source-only imports.
  - tests/index/indexDiscoveryLiveness.test.js: deterministic tracked external-file symlink and stalled fallback readdir regressions.
  - docs/AI_HANDOFF/tasks/TASK-021.md: fix-round progress and executor report.
TESTS_ADDED:
  - tests/index/indexDiscoveryLiveness.test.js: "does not index a tracked symlink whose real file leaves the project root"; "classifies a stalled fallback filesystem operation instead of waiting indefinitely".
RED: confirmed. Against the unchanged implementation, the tracked-symlink regression returned external.js and the stalled-fallback regression reached the bounded harness timeout instead of rejecting with IndexDiscoveryTimeoutError.
GREEN: confirmed. The two new regressions passed after the source fix; the adapted mirror was then patched and passed parity coverage.
VERIFICATION:
  command: yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
  result: 34 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/indexCoreParity.test.js (18 tests) 808ms
    ✓ tests/index/indexDiscoveryLiveness.test.js (16 tests) 2882ms
    Test Files  2 passed (2)
    Tests 34 passed (34)
    Duration 3.08s
  command: yarn vitest run tests/index/ tests/cli/indexTools.test.js
  result: 255 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/skillRouterLiveness.test.js (9 tests) 2639ms
    Test Files 14 passed (14)
    Tests 255 passed (255)
    Duration 4.67s
  command: node --check templates/.claude/ukit/index/lib/index-core.mjs
  result: passed, exit code 0
  output_excerpt: |
    (no output; syntax check passed)
  note: An earlier required-verification attempt temporarily copied the source module over the standalone mirror and failed to import because source-only ./paths.js was unavailable beside the mirror. The mirror was restored, patched in its adapted standalone form, and the fresh verification above passed.
ISSUES: none remaining; no package version bump, publish, push, PLAN.md change, INDEX.md change, or main-worktree copy was made.
HANDOFF_TO_REVIEWER: yes — fix round is ready for the next model; INDEX.md was intentionally left untouched per the task instruction, so the orchestrator should perform any pending_review state transition.
NEXT: reviewer should rerun the fresh verification and inspect the source/mirror parity diff.

COMMIT: f6046fdde444da4a09cc71b1521b9e650e95ecd5

## Executor Report (fix round 2)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Fixed the remaining regular-file fallback stat propagation gap in both the source index builder and standalone shipped mirror. A timeout from the `stat-walk` worker now escapes its per-file resilience catch as `IndexDiscoveryTimeoutError`, while ordinary stat failures remain skipped.
TEST_PLAN_FOLLOWED: task §4 / task Test Cases and Verification Commands; fix-round regression added for stalled regular-file stat, with explicit non-timeout ENOENT preservation and source/mirror coverage.
FILES_CHANGED:
  - src/index/buildIndex.js: rethrow `IndexDiscoveryTimeoutError` from the regular-file `stat-walk` worker while preserving non-timeout skip behavior.
  - templates/.claude/ukit/index/lib/index-core.mjs: equivalent standalone mirror propagation fix.
  - tests/index/indexDiscoveryLiveness.test.js: deterministic source/mirror stalled regular-file stat regression and missing-file ENOENT regression.
  - docs/AI_HANDOFF/tasks/TASK-021.md: fix-round-2 Progress entries and this executor report.
TESTS_ADDED:
  - tests/index/indexDiscoveryLiveness.test.js: "propagates a stalled regular-file stat as a typed stat-walk timeout in source and mirror"; "continues to skip a regular file that disappears with a non-timeout ENOENT in source and mirror".
RED: confirmed. The new stalled regular-file stat test failed against current main because discovery resolved partial output (`expected rejected, received resolved`) after the timeout was swallowed by the worker catch.
GREEN: confirmed. The same regression passed after the source and standalone mirror catches rethrew `IndexDiscoveryTimeoutError`; the ENOENT regression also passed for both implementations.
VERIFICATION:
  command: yarn vitest run tests/index/indexDiscoveryLiveness.test.js -t "stalled regular-file stat"
  result: 1 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/indexDiscoveryLiveness.test.js (18 tests | 17 skipped)
    Test Files 1 passed (1)
    Tests 1 passed (1)
  command: yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
  result: 36 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/indexCoreParity.test.js (18 tests) 547ms
    ✓ tests/index/indexDiscoveryLiveness.test.js (18 tests) 2912ms
    Test Files 2 passed (2)
    Tests 36 passed (36)
  command: yarn vitest run tests/index/ tests/cli/indexTools.test.js
  result: 259 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/skillRouterLiveness.test.js (11 tests) 2952ms
    Test Files 14 passed (14)
    Tests 259 passed (259)
  command: node --check templates/.claude/ukit/index/lib/index-core.mjs
  result: passed, exit code 0
  output_excerpt: |
    (no output; syntax check passed)
ISSUES: none. No package version, publish, push, INDEX.md, PLAN.md, or unrelated files changed. `yarn install --frozen-lockfile` was required because this fresh worktree initially lacked `node_modules`.
HANDOFF_TO_REVIEWER: yes — reviewer must be a different model and rerun the task verification commands fresh; INDEX.md was intentionally not modified per instruction.
NEXT: ready for independent review of the source/mirror stat-walk propagation and regression coverage.
COMMIT: 57a56a9

## Reviewer Verdict (round 2)

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - src/index/buildIndex.js:1260 and templates/.claude/ukit/index/lib/index-core.mjs:2376 — the `catch {}` marked "broken symlink, skip" still swallows `IndexDiscoveryTimeoutError` thrown by the bounded `stat-symlink` operation and by the `realpath-symlink` rethrow at line 1247/2363 (making that inner rethrow dead code). A symlink stat or realpath stalled past the deadline is misclassified as a broken symlink; when the directory stack drains afterwards, `collectFiles` returns a silently truncated file list instead of the typed timeout — the same partial-discovery hole the round-1 verdict asked to close, now narrowed to the symlink branch only. Rethrow `IndexDiscoveryTimeoutError` in that outer catch in both source and mirror and add a stalled-symlink regression.
  minor: none
ROUND1_FINDING_DISPOSITION:
  - buildIndex.js:1873 tracked-symlink containment: ADDRESSED — `collectGitTrackedFiles` resolves each candidate realpath and applies `isDiscoveryPathContained` against the resolved root; real-git `commitAll` regression added ("does not index a tracked symlink whose real file leaves the project root").
  - buildIndex.js:1049 unbounded fallback fs ops: MOSTLY ADDRESSED — `resolveDiscoveryOperation` races every fallback op against the remaining shared budget and `realpath-root`/`realpath`/`readdir`/`stat-git`/`stat-walk` propagate the typed timeout (stat-walk swallow fixed in fix round 2, 57a56a9); residual symlink-branch swallow listed above.
  - Fix round 2 (57a56a9, stat-walk rethrow + ENOENT preservation + mirror parity): verified, correct.
VERIFICATION_NOTES: Re-ran on current main — `yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js` → 36/36 pass; `node --check templates/.claude/ukit/index/lib/index-core.mjs` → clean. Model isolation OK (bao-opus vs bao-sonnet).
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 2 — second pass)

STATUS: DONE
EXECUTOR_MODEL: claude-sonnet-4-6 (API coding assistant; exact harness model ID unavailable to executor)
SUMMARY: Closed the remaining symlink-branch swallow flagged by the round-2 verdict. The `catch {}` marked "broken symlink, skip" in `collectFiles` (src/index/buildIndex.js:1260 and the standalone mirror index-core.mjs:2376) now binds the error and rethrows `IndexDiscoveryTimeoutError`, so a stalled `stat-symlink` or `realpath-symlink` operation past the shared deadline surfaces as the typed timeout instead of resolving to silently truncated discovery. Ordinary stat failures (e.g. ENOENT on a dangling link) still skip. Audited every other bare `catch {}` in both files (buildIndex.js: 289, 683, 711, 932, 1821, 1848, 2200, 2213): none wrap a budgeted `resolveDiscovery*` operation — they guard unbounded fs calls in parse/hotspot/artifact lanes — so no other instance of this defect pattern exists.
TEST_PLAN_FOLLOWED: task §4 / task Test Cases and Verification Commands; regression added for stalled symlink stat with dangling-symlink ENOENT preservation, covering source and standalone mirror.
FILES_CHANGED:
  - src/index/buildIndex.js: rethrow `IndexDiscoveryTimeoutError` from the per-entry symlink catch.
  - templates/.claude/ukit/index/lib/index-core.mjs: identical standalone mirror fix.
  - tests/index/indexDiscoveryLiveness.test.js: stalled-symlink stat regression + dangling-symlink ENOENT regression.
  - docs/AI_HANDOFF/tasks/TASK-021.md: this report.
TESTS_ADDED:
  - "propagates a stalled symlink stat as a typed stat-symlink timeout in source and mirror" (asserts rejection with phase `stat-symlink`, not resolved partial output)
  - "continues to skip a dangling symlink with a non-timeout ENOENT in source and mirror"
RED: pattern identical to the stat-walk swallow fixed in 57a56a9 — before this edit the outer `catch {}` swallowed the typed timeout rethrown by the inner `realpath-symlink` catch (dead code per verdict) and by `stat-symlink`; the new regression would have observed `kind: 'resolved'` instead of `rejected`.
GREEN: confirmed — both new tests pass for source and mirror; all prior discovery tests unchanged.
VERIFICATION:
  command: yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js
  result: 38 passed, 0 failed, exit code 0
  output_excerpt: |
    ✓ tests/index/indexCoreParity.test.js (18 tests) 543ms
    ✓ tests/index/indexDiscoveryLiveness.test.js (20 tests) 2960ms
    Test Files  2 passed (2)
    Tests 38 passed (38)
    Duration 3.11s
  command: yarn vitest run tests/index/ tests/cli/indexTools.test.js
  result: 265 passed, 0 failed, exit code 0
  output_excerpt: |
    Test Files 14 passed (14)
    Tests 265 passed (265)
    Duration 5.32s
  command: node --check templates/.claude/ukit/index/lib/index-core.mjs
  result: passed, exit code 0
ISSUES: none. `yarn install --frozen-lockfile` run first (fresh worktree lacked node_modules). No version bump, publish, push, INDEX.md, or PLAN.md change.
HANDOFF_TO_REVIEWER: yes — rerun the task verification commands fresh.
NEXT: independent review of the symlink-branch rethrow in source and mirror.

## Reviewer Verdict (round 3)

VERDICT: approved
REVIEWER_MODEL: claude-opus-4-8 (API coding assistant; exact harness model ID unavailable to reviewer)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: none
ROUND2_FINDING_DISPOSITION:
  - buildIndex.js:1260 / index-core.mjs:2376 symlink-branch `catch {}` swallow: ADDRESSED — the catch now binds the error and rethrows `IndexDiscoveryTimeoutError` in both source (buildIndex.js:1260-1268) and committed template mirror (index-core.mjs:2373-2381); identical diff. The inner `realpath-symlink` rethrow at 1247 is now live code. Non-timeout failures still skip (broken-symlink behavior preserved, asserted by the new ENOENT regression).
  - Installed mirror `.claude/ukit/index/lib/index-core.mjs` confirmed gitignored (`git check-ignore` positive) and byte-identical to committed `templates/.claude/ukit/index/lib/index-core.mjs` (`diff -q` silent).
  - New regression "propagates a stalled symlink stat as a typed stat-symlink timeout in source and mirror" stalls `fs.stat` on the link path past a 50ms deadline and asserts `outcome.kind === 'rejected'` with `error instanceof IndexDiscoveryTimeoutError` and `phase === 'stat-symlink'` — it verifies the typed timeout surfaces rather than silently truncated output, for both source and mirror.
VERIFICATION_NOTES: Re-ran on current main — `yarn vitest run tests/index/indexDiscoveryLiveness.test.js tests/index/indexCoreParity.test.js` → 38/38 pass (20 liveness + 18 parity). Model isolation OK (opus reviewer vs sonnet executor).
NEXT_STATUS_FOR_INDEX: approved
