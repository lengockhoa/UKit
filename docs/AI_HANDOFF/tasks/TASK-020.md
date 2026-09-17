# TASK-020 — Reuse index discovery snapshot

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H09

## Goal
Eliminate stale-check → rebuild double enumeration by returning the discovered snapshot/fingerprint and passing it into `buildCodeIndex`.

## Target Files
- `src/index/buildIndex.js` — expose discovery result and optional build snapshot.
- `.claude/ukit/index/lib/index-core.mjs` — mirror change.
- `.claude/ukit/index/refresh-index.mjs` — pass snapshot.
- `tests/index/indexing.test.js` — Git invocation-count regression.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | changed source refresh | two Git calls total for refresh, not four |
| edge | snapshot root/schema mismatch | reject snapshot and rediscover once |
| edge | file disappears after snapshot | skip safely during parse |
| happy | fresh index | one discovery then skip |

## Test Files
- `tests/index/indexing.test.js`
- `tests/index/indexCoreParity.test.js`

## Verification Commands
```bash
yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] One discovery per refresh attempt.
- [ ] Snapshot is immutable/versioned and rooted to absolute project path.
- [ ] Source/runtime mirror parity passes.

## Dependencies
- none

## Interfaces
- Consumes: `inspectIndexStaleness(options) -> {stale,snapshot}`.
- Produces: `buildCodeIndex({rootDir, discoverySnapshot})`.

## Discussion
Keep `isIndexStale()` compatibility as a boolean wrapper for existing callers.

### 2026-09-17 · executor · claude-code / bao-sonnet
Implemented per §Test Cases. Note for @reviewer: the repo's actual runtime mirror lives at
`templates/.claude/ukit/index/lib/index-core.mjs` (the task's `.claude/ukit/index/...` paths are
the installed-project locations), so the mirror change + snapshot passing landed in
`templates/.claude/ukit/index/lib/index-core.mjs` and both refresh scripts
(`scripts/index/refresh-index.mjs`, `templates/.claude/ukit/index/refresh-index.mjs`).
`isIndexStale()` keeps legacy early-exit semantics (enumerate only when a fingerprint comparison
is actually needed) via the shared `evaluateIndexStaleness` core, so query-index/triage/
verify-context flows do not regress to extra enumerations. `inspectIndexStaleness()` always
enumerates exactly once and returns a frozen, versioned, root-pinned snapshot; `buildCodeIndex`
recomputes the fingerprint from the snapshot files (cheap hashing, robust to hand-built
snapshots) and rejects any snapshot whose version/schema/root do not match, rediscovering once.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT: |
  yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js
  FAIL tests/index/indexing.test.js > refresh discovery snapshot reuse > costs two Git invocations for a changed-source refresh instead of four
  TypeError: inspectIndexStaleness is not a function
   ❯ tests/index/indexing.test.js:2715:33
  FAIL tests/index/indexing.test.js > refresh discovery snapshot reuse > rejects a discovery snapshot from another root or schema version and rediscovers once
  TypeError: inspectIndexStaleness is not a function
   ❯ tests/index/indexing.test.js:2731:31
  FAIL tests/index/indexing.test.js > refresh discovery snapshot reuse > skips a snapshot file that disappeared before parsing instead of failing the build
  TypeError: inspectIndexStaleness is not a function
  FAIL tests/index/indexing.test.js > refresh discovery snapshot reuse > makes one discovery and skips the rebuild when the index is fresh
  TypeError: inspectIndexStaleness is not a function
  FAIL tests/index/indexCoreParity.test.js > index-core mirror parity: discovery snapshot reuse > builds identical files artifacts from a discovery snapshot in both
  FAIL tests/index/indexCoreParity.test.js > index-core mirror parity: discovery snapshot reuse > costs the runtime mirror two Git invocations for a changed-source refresh too
   Test Files  2 failed (2)
      Tests  6 failed | 82 passed (88)
  All 4 new indexing tests + 2 mirror parity tests failed on the missing
  `inspectIndexStaleness` interface; all 81 pre-existing tests stayed green.
  (The third parity test, snapshot-version equality, passes vacuously until the
  export exists — it guards against one-sided version skew.)
Verification Output: |
  yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js

  RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-020

   ✓ tests/index/indexCoreParity.test.js (15 tests) 458ms
     ✓ index-core mirror parity: discovery snapshot reuse > costs the runtime mirror two Git invocations for a changed-source refresh too 363ms
   ✓ tests/index/indexing.test.js (73 tests) 1680ms

   Test Files  2 passed (2)
        Tests  88 passed (88)
     Start at  01:10:01
     Duration  1.96s (transform 90ms, setup 0ms, collect 168ms, tests 2.01s, environment 0ms, prepare 53ms)

  Done in 2.61s.

  Widened targeted net (shared index paths, all green):
  yarn vitest run tests/index/ tests/cli/indexTools.test.js
   Test Files  11 passed (11) | Tests  215 passed (215)

  End-to-end script smoke (temp git repo + counting git wrapper on PATH):
  - scripts/index/refresh-index.mjs cold build: completed
  - changed-source refresh: completed, git calls = 2 (previously 4)
  - fresh skip: "skipped (cache fresh)", git calls = 2 (one staleness discovery)
  - templates/.claude/ukit/index/refresh-index.mjs: honors the fresh index (skipped)
  - node --check clean on both refresh scripts and index-core.mjs
Status: PASS
Note: |
  Two test-side wiring bugs were fixed during GREEN (parity test started PATH
  interception before its initial build, inflating the count to 4; vanished-file
  test read the git-call log even when zero calls never created it) —
  implementation unchanged by those fixes. Leftover smoke fixture
  `tmp/ukit-smoke-18459/` in the worktree: the permission system denied `rm -rf`
  (repo hook + Bash permission), `tmp/` is in index EXCLUDED_DIR_NAMES so it does
  not affect discovery, and it is untracked (excluded from `git diff --name-only`
  copy-back) — needs manual deletion. INDEX.md untouched per orchestrator
  instruction; task status transition recorded in this file only.

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - src/index/buildIndex.js:1786-1804; templates/.claude/ukit/index/lib/index-core.mjs:3573-3591 — `createDiscoverySnapshot()` freezes only the outer object and array, while `isDiscoverySnapshotUsable()` validates no file entries before `buildCodeIndex()` trusts them. A caller can mutate `snapshot.files[0].absolutePath` after inspection to an external file; the build indexes it (reproduced), violating the immutable/root-pinned snapshot contract and allowing stale or foreign discovery data to be reused. Deep-freeze or clone entries and fail closed unless every entry is an absolute path contained by `absoluteRoot`; add a regression test.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 1)
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
SUMMARY: Fixed the single `important:` finding — `createDiscoverySnapshot()` now deep-freezes each entry into a cloned frozen record (`{absolutePath, mtimeMs, size}`) and freezes the fingerprint, and `isDiscoverySnapshotUsable()` fails closed unless EVERY entry is an absolute path contained by `absoluteRoot`. Both changes are mirrored byte-identically in src and templates/. 3 new regression tests in tests/index/indexing.test.js + 1 new mirror-parity test in tests/index/indexCoreParity.test.js. No `critical:` findings existed; no `minor:` findings to address.
TEST_PLAN_FOLLOWED: inline (task §Test Cases) + reviewer-added regression for the containment finding.
FILES_CHANGED:
  - src/index/buildIndex.js: `createDiscoverySnapshot` deep-freezes cloned entries + fingerprint; new `isSnapshotPathContained(rootDir, absolutePath)` helper; `isDiscoverySnapshotUsable` now rejects any snapshot whose files array is not entirely absolute + root-contained (fail closed → rediscover once). No unbounded waits added or moved; no timeout widened.
  - templates/.claude/ukit/index/lib/index-core.mjs: same change, byte-identical function bodies (`diff` of extracted functions = IDENTICAL).
  - tests/index/indexing.test.js: 3 regression tests added to the `refresh discovery snapshot reuse` describe block.
  - tests/index/indexCoreParity.test.js: 1 mirror-parity regression test added.
TESTS_ADDED:
  - tests/index/indexing.test.js: `deep-freezes snapshot file entries so a later mutation cannot redirect the build`; `rejects a snapshot whose file entry escapes the snapshot root and rediscovers instead of indexing it`; `rejects a snapshot file entry that is not an absolute path and rediscovers instead of indexing it`.
  - tests/index/indexCoreParity.test.js: `fails closed on a mutated or uncontained snapshot entry in both`.
RED EVIDENCE (all 3 new indexing tests failed for the expected reason; the parity test fails on the pre-fix source too — assertion on `Object.isFrozen(files[0])` is evaluated after the forged record would be trusted):
  `yarn vitest run tests/index/indexing.test.js -t 'refresh discovery snapshot reuse'`
    FAIL indexing.test.js > deep-freezes snapshot file entries ... → expect(Object.isFrozen(entry)).toBe(true)  [received false]
    FAIL ... rejects a snapshot whose file entry escapes the snapshot root ... → expected [] to deeply equal ['ls-files -z', 'ls-files -z --others --exclude-standard']  [no rediscovery happened: forged snapshot was TRUSTED]
    FAIL ... rejects a snapshot file entry that is not an absolute path ... → expected [] to deeply equal ['ls-files -z', 'ls-files -z --others --exclude-standard']  [same: truncated snapshot trusted]
    Tests  3 failed | 4 passed | 69 skipped (76)
EXPLOIT REPRO (before fix — the reviewer's claim, reproduced independently): forged `snapshot.files[0].absolutePath` to a file in a sibling temp dir; build indexed it.
    forged entry absolutePath: <outside-tmp>/foreign.js
    foreignHelper indexed? true
    filePaths: [ '../<outside-tmp>/foreign.js' ]
  After fix:
    foreignHelper indexed? false
    filePaths: [ 'src/alpha.js' ]
GREEN COMMAND + RESULT:
  `yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js`
    Test Files  2 passed (2) | Tests  94 passed (94)
  Broader targeted lane `yarn vitest run tests/index/ tests/cli/indexTools.test.js`
    Test Files  14 passed (14) | Tests  253 passed (253)
  Also green: `yarn vitest run tests/index/ tests/cli/indexTools.test.js tests/integration/packageArtifact.test.js` → 15 files / 260 tests passed.
  `node --check` clean on src/index/buildIndex.js and templates/.claude/ukit/index/lib/index-core.mjs.
ISSUES:
  - A wider lane (`tests/hooks/`, `tests/integration/installPipeline.test.js`, `tests/cli/`) shows 5 PRE-EXISTING environmental failures — byte-identical-live-mirror tests that read gitignored `.claude/hooks/*.sh` and `.omp/hooks/pre/ukit-bridge.js`, which do not exist in a fresh worktree (orchestrator syncs them). They are unrelated to index code and fail identically on base. No index test regressed.
  - No test was weakened or deleted; all 82 pre-existing tests in indexing.test.js and all pre-existing parity tests still pass.
HANDOFF_TO_REVIEWER: yes — reviewer re-check of the fix round.
NEXT: ready for review (fix round 1)


## Reviewer Verdict (round 2)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/indexing.test.js tests/index/indexCoreParity.test.js
  result: 94 pass / 0 fail (2 files, fresh run on main @ c439dd1)
TEST_PLAN_COVERAGE: all-followed — round-1 regression net kept; +3 indexing tests (frozen entries, escape → rediscover, relative path → rediscover) +1 parity test (fail-closed in both impls)
FINDINGS:
  critical: none
  important: none — round-1 important finding verified fixed in c439dd1: `createDiscoverySnapshot()` now deep-freezes cloned `{absolutePath,mtimeMs,size}` records + fingerprint (src/index/buildIndex.js:1986-1996; mirror templates/.claude/ukit/index/lib/index-core.mjs:3573+ byte-identical, confirmed by block diff); `isDiscoverySnapshotUsable()` fails closed via `isSnapshotPathContained()` unless every entry is an absolute path strictly under `absoluteRoot` (src:1998-2024). The 3-field clone is complete — buildCodeIndex consumes only absolutePath/mtimeMs/size (src:185-212, 2149+).
  minor:
    - file: tests/index/indexCoreParity.test.js:401 — the `it(...)` header and the following `const { inspectIndexStaleness...` import were collapsed onto one line in the fix diff; syntactically valid and green, but unreadable — split onto two lines on next touch.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Independent containment repro confirmed by the new tests: forged `absolutePath` to a sibling tmp dir is rejected, root rediscovered once (EXPECTED_DISCOVERY_CALLS), foreign symbol absent from symbols.json.
