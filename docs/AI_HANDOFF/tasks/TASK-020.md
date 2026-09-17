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
