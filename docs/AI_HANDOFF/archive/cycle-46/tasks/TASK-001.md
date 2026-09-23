# TASK-001 — User-layer path resolution (userPaths.js)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `src/core/userPaths.js` exporting `buildUserPaths({ homeDir = os.homedir() } = {})`
— the single source of truth for every `~/.ukit/` path, mirroring
`buildRuntimePaths(projectRoot)` in `src/core/runtimePaths.js`.

## Target Files

- `src/core/userPaths.js` — (new) `buildUserPaths` returning `{ homeDir, userRoot,
  storageRoot, configPath, playbooksDir, memoryRoot, memoryV2Dir,
  memoryV2RecordsPath, installMetaPath }`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | joins all paths under homeDir | `buildUserPaths({homeDir:'/tmp/h'})` → `userRoot='/tmp/h/.ukit'`, `configPath='/tmp/h/.ukit/storage/config.json'`, `playbooksDir='/tmp/h/.ukit/playbooks'`, `memoryV2RecordsPath='/tmp/h/.ukit/storage/memory/v2/records.json'`, `installMetaPath='/tmp/h/.ukit/install.json'` | homeDir='/tmp/h' |
| 2 | edge (platform path) | Windows-style homeDir | `buildUserPaths({homeDir:'C:\\Users\\x'})` → `userRoot` ends with `.ukit` under that dir via `path.join` (no literal `~`/`/home` in source — assert `userRoot === path.join('C:\\Users\\x', '.ukit')`) | homeDir='C:\\Users\\x' |
| 3 | edge (no fs access) | pure function | calling with a nonexistent homeDir returns paths without throwing and performs no fs I/O (assert no ENOENT throw; function is sync) | homeDir='/nonexistent/xyz' |

## Test Files

- `tests/core/userPaths.test.js` — (new) contains the tests above.

## Verification Commands

```bash
yarn test tests/core/userPaths.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] No literal `~`, `/home`, or `%USERPROFILE%` in `src/core/userPaths.js`.
- [ ] `homeDir` defaults to `os.homedir()` and is injectable.
- [ ] No regression in related suites.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `buildUserPaths({homeDir?}={}) → {homeDir,userRoot,storageRoot,configPath,playbooksDir,memoryRoot,memoryV2Dir,memoryV2RecordsPath,installMetaPath}` — consumed by TASK-003, TASK-004, TASK-005, TASK-006, TASK-008.

---

## Discussion

(chưa có comment)

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT001
SUMMARY: Created src/core/userPaths.js exporting buildUserPaths({homeDir = os.homedir()} = {}) — single source of truth for all ~/.ukit/ paths, mirroring buildRuntimePaths in src/core/runtimePaths.js. Pure sync function, no fs I/O, homeDir injectable.
TEST_PLAN_FOLLOWED: task §Test Cases (3 cases) + 1 extra default-homeDir case
FILES_CHANGED:
  - src/core/userPaths.js: new — buildUserPaths returning {homeDir,userRoot,storageRoot,configPath,playbooksDir,memoryRoot,memoryV2Dir,memoryV2RecordsPath,installMetaPath}
  - tests/core/userPaths.test.js: new — 4 vitest cases
TESTS_ADDED:
  - tests/core/userPaths.test.js: joins all paths under homeDir; Windows-style homeDir via path.join; pure sync no-fs on nonexistent homeDir; defaults homeDir to os.homedir()
RED_OUTPUT: |
  FAIL tests/core/userPaths.test.js
  Error: Failed to load url ../../src/core/userPaths.js ... Does the file exist?
  Test Files 1 failed (1) — module did not exist (expected RED)
VERIFICATION:
  command: yarn test tests/core/userPaths.test.js
  result: 4 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/userPaths.test.js (4 tests) 2ms
    Test Files  1 passed (1)
    Tests  4 passed (4)
  acceptance_checks: |
    - grep '~|/home|%USERPROFILE%' src/core/userPaths.js → no matches
    - homeDir defaults to os.homedir(), injectable via options arg
    - regression probe: runtimeConfigMergeSafety.test.js 6/6 pass;
      runtimeConfig.test.js 1 pre-existing fail (ENOENT .ukit/storage/config.json —
      gitignored local state absent in fresh worktree; unrelated, new file has no callers)
ISSUES: none
HANDOFF_TO_REVIEWER: no — wave-1 batch execution; reviewer phase handled by orchestrator
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; gateway binds all tiers to one model — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: yarn test tests/core/userPaths.test.js
  result: 4 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 3 required cases (joins under homeDir, Windows-style homeDir, pure sync no-fs) + 1 extra default-homeDir case; RED_OUTPUT shows real module-not-found failure before implementation
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/userPaths.js:4 — signature takes an options object while sibling buildRuntimePaths takes a positional arg; per spec FR-001, intentional for homeDir injectability — no action needed
NEXT_STATUS_FOR_INDEX: approved
NOTES: executor model unverified — human, please confirm before merge (same-model gateway). Return shape matches SPEC FR-001 exactly; no callers yet so zero regression surface; no literal ~//home/%USERPROFILE% in source (grep verified).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
