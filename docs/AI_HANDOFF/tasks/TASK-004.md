# TASK-004 — Config merge defaults←user←project

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006 (src half), §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`inspectRuntimeConfig`/`loadRuntimeConfig` merge the user-level config
(`~/.ukit/storage/config.json`) between built-in defaults and the project config:
`buildDefaultRuntimeConfig(mergeObjects(stripProjectManagedKeys(userRaw), projectRaw))`.
Project wins every key; user supplies personal defaults.

## Target Files

- `src/core/runtimeConfig.js` —
  - `inspectRuntimeConfig(projectRoot, { homeDir } = {})`: read
    `buildUserPaths({homeDir}).configPath`; on parse error set `user.parseError` and
    ignore the user layer (project config still applies — no total fallback).
  - `stripProjectManagedKeys(userRaw)`: remove `version` and `agent`; `console.warn`
    once per process per stripped key.
  - Return shape gains `user: { exists, parseError }`; `config` = merged result;
    `valid`/`errors` semantics for the project file unchanged.
  - New export `readMergedRuntimeConfig(projectRoot, { homeDir } = {})` → raw merged
    object (pre-validation) for consumers that only need key values (router).
  - `loadRuntimeConfig(projectRoot, { homeDir } = {})` — signature extended, behavior
    unchanged for absent user layer.
- `src/index/taskRouting.js` — `deriveTaskRoute`: replace the raw
  `readJsonFile('.ukit/storage/config.json')` fallback (line ~433) with
  `readMergedRuntimeConfig(absoluteRoot)` so the router sees user defaults.
- `tests/core/runtimeConfig.test.js` — extend with merge cases.

## Progress
- 2026-09-23T12:11:03+0700 · milestone: config-merge · last-green: 78/78 runtimeConfig suites + 104/104 taskRouting suites · files: src/core/runtimeConfig.js, src/index/taskRouting.js, tests/core/runtimeConfig.test.js · drift: none
- 2026-09-23T13:08:00+0700 · milestone: fix-round-1 · last-green: 79/79 runtimeConfig suites + 108/108 router suites · files: src/core/runtimeConfig.js, tests/core/runtimeConfig.test.js, docs/AI_HANDOFF/tasks/TASK-004.md · drift: task file carries Reviewer Verdict copied from main checkout for copy-back fidelity

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | user default applies | user config `{modelRoles:{judgment:'code'}}`, no project key → merged `modelRoles.judgment === 'code'` | tmp home + tmp project |
| 2 | edge (precedence) | project wins per key | user `judgment:'code'` + project `judgment:'smart'` → `'smart'`; user-only sibling keys survive | tmp home + tmp project |
| 3 | edge (malformed input) | malformed user config | `~/.ukit/storage/config.json` = `{bad json` → `user.parseError` set, project config still applied, no throw | tmp home + tmp project |
| 4 | edge (managed keys) | user version/agent stripped | user config `{version:'0.0.0', agent:'codex'}` → merged `version` = package version, `agent` = project/default value; warn emitted once | tmp home + tmp project |
| 5 | edge (missing layer) | no ~/.ukit | `user.exists === false`; config identical to today's project-only behavior | tmp project only |

## Test Files

- `tests/core/runtimeConfig.test.js` — extend.

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `mergeObjects` semantics and `BLOCKED_MERGE_KEYS` unchanged.
- [ ] Invalid merged config still warns + falls back to defaults (existing behavior).
- [ ] No regression in runtimeConfig suites.

## Dependencies

- TASK-001 (`buildUserPaths`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); existing `mergeObjects`,
  `buildDefaultRuntimeConfig`, `validateRuntimeConfig`.
- Produces: `readMergedRuntimeConfig(projectRoot,{homeDir?}={}) → object` (consumed by
  TASK-007 router); `inspectRuntimeConfig` return gains `user:{exists,parseError}`
  (consumed by TASK-008 doctor).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`deriveTaskRoute` reads the raw project config file, not `loadRuntimeConfig` — the
`readMergedRuntimeConfig` helper exists precisely so the router gets the merged view
without pulling validation/warn semantics into the hot path. The mirror-side merged
read is TASK-007's job (route-task.mjs cannot import src/).


## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT004
SUMMARY: inspectRuntimeConfig/loadRuntimeConfig now merge ~/.ukit/storage/config.json between built-in defaults and the project config (project wins per key); version/agent stripped from the user layer with once-per-process warns; new readMergedRuntimeConfig export serves the router; deriveTaskRoute reads the merged view.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented plus a readMergedRuntimeConfig raw-merge case
FILES_CHANGED:
  - src/core/runtimeConfig.js: +readUserConfig, +stripProjectManagedKeys (warn-once), +readMergedRuntimeConfig; inspectRuntimeConfig gains {homeDir} + user:{exists,parseError}; loadRuntimeConfig forwards {homeDir}
  - src/index/taskRouting.js: deriveTaskRoute fallback now readMergedRuntimeConfig(absoluteRoot); dead readJsonFile helper removed
  - tests/core/runtimeConfig.test.js: +describe 'user-level config merge (TASK-004)' (6 tests)
TESTS_ADDED:
  - tests/core/runtimeConfig.test.js: user default applies; project wins per key + user siblings survive; malformed user config ignored (user.parseError, project still applied); version/agent stripped + warn once; no ~/.ukit → user.exists=false + project-only parity; readMergedRuntimeConfig raw merge
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
  result: 78 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/consistency/runtimeConfigParity.test.js (3 tests)
    ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests)
    ✓ tests/core/runtimeConfig.test.js (57 tests)
    ✓ tests/core/runtimeConfigMergeSafety.test.js (6 tests)
    ✓ tests/core/runtimeConfigVersion.test.js (5 tests)
    Test Files  5 passed (5) — Tests 78 passed (78)
  extra: tests/index/taskRouting.test.js + resolvedRouteContract.test.js → 104 passed (router regression check)
ISSUES: worktree lacked gitignored .ukit/storage/config.json → seeded from main checkout to satisfy the repo-local parity test (environment fix, not a code change)
HANDOFF_TO_REVIEWER: yes — handoff.reviewer.enabled=true; status set to pending_review in INDEX.md
NEXT: ready for review
```
---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; equals reviewer model — gateway binds all tiers, isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
  result: 78 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 required cases + readMergedRuntimeConfig raw-merge case, all with real assertions; executor report has no RED_OUTPUT field (TDD red-phase evidence absent — paste real failing output on resubmit)
FINDINGS:
  critical: none
  important:
    - file: src/core/runtimeConfig.js:888 — `loadRuntimeConfig` gates warn+fallback on `inspection.exists` (project file only). With no project config and an invalid user layer, the invalid merged config is returned silently — verified: user `{autonomy.level:'bogus', compact.tokenThreshold:-5}` + no project file → `loadRuntimeConfig` returns those values, zero warns. Violates SPEC.md:287 contract ("falls back to defaults on invalid") and acceptance criterion "invalid merged config still warns + falls back". Fix: gate on `inspection.errors.length > 0` (equivalent for all existing cases; adds user-only-invalid coverage). Do NOT change `valid` itself — spec keeps it project-file-scoped.
  minor:
    - file: src/core/runtimeConfig.js:141 — `readUserConfig` maps non-ENOENT read errors (e.g. EACCES) to `parseError`; acceptable conflation but the field name misleads — consider `error` or a comment noting it covers read failures too.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Executor model == reviewer model (devin/swe-2) — treated as executor-model-unverified per R2 'unknown' row; human please confirm before merge. Merge order, strip-keys warn-once, and router swap to readMergedRuntimeConfig all verified correct; `{}` vs `null` return is equivalent for resolveRouteSchemaStage.

## Executor Report (fix round 1)

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:FixT004
SUMMARY: loadRuntimeConfig now gates warn+fallback on inspection.errors.length>0 (was inspection.exists && !valid), so a user-only invalid merged config warns and falls back to defaults per SPEC.md:287; readUserConfig comment notes parseError also covers non-ENOENT read failures; regression test added.
RED_OUTPUT: |
  Reconstructed by checking out pre-implementation impl files (git checkout 8c81f19c^ --
  src/core/runtimeConfig.js src/index/taskRouting.js) and re-running the verification
  command — real failing output:
    Test Files  1 failed | 4 passed (5)
         Tests  7 failed | 72 passed (79)
    FAIL runtimeConfig.test.js > applies a user-level default … — expected undefined to deeply equal { exists: true, parseError: null }
    FAIL … > lets the project config win per key … — expected 'code' to be 'lite'
    FAIL … > ignores a malformed user config … — TypeError: Cannot read properties of undefined (reading 'exists')
    FAIL … > strips project-managed version/agent keys … — expected [] to have a length of 2 but got +0
    FAIL … > reports user.exists=false … — expected undefined to deeply equal { exists: false, parseError: null }
    FAIL … > readMergedRuntimeConfig returns the raw merged object … — TypeError: readMergedRuntimeConfig is not a function
  New regression test RED (against pre-fix impl): FAIL "warns and falls back to defaults
  when only the user layer exists and is invalid" — AssertionError: expected 'bogus' to
  be 'balanced'; warnSpy received 0 calls.
FILES_CHANGED:
  - src/core/runtimeConfig.js: loadRuntimeConfig gate → inspection.errors.length>0; readUserConfig parseError comment
  - tests/core/runtimeConfig.test.js: +1 regression test (user-only invalid → warn + defaults)
TESTS_ADDED:
  - tests/core/runtimeConfig.test.js: warns and falls back to defaults when only the user layer exists and is invalid
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
  result: 79 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/consistency/runtimeConfigParity.test.js (3 tests)
    ✓ tests/core/runtimeConfigCompactDefault.test.js (7 tests)
    ✓ tests/core/runtimeConfig.test.js (58 tests)
    ✓ tests/core/runtimeConfigMergeSafety.test.js (6 tests)
    ✓ tests/core/runtimeConfigVersion.test.js (5 tests)
    Test Files  5 passed (5) — Tests 79 passed (79)
  extra: tests/index/taskRouting.test.js + resolvedRouteContract.test.js → 108 passed (router regression check)
ISSUES: none — gate change is equivalent for all prior cases (errors non-empty ⟺ exists && !valid) and adds user-only-invalid coverage; `valid` left project-file-scoped per spec.
HANDOFF_TO_REVIEWER: yes — re-review of fix round 1
NEXT: ready for re-review
```

## Reviewer Verdict (round 2)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
  result: 79 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 required cases + readMergedRuntimeConfig case + new regression test; RED_OUTPUT now real (7 failed pre-implementation + regression test RED excerpt)
FINDINGS:
  critical: none
  important: none — both round-1 findings resolved
  minor: none
RESOLVED:
  - runtimeConfig.js:891 — gate now `inspection.errors.length > 0`; verified equivalent for all prior cases (errors non-empty ⟺ exists && !valid) and adds user-only-invalid coverage; `valid` stays project-file-scoped per spec
  - runtimeConfig.js:146-147 — parseError comment notes non-ENOENT read failures
  - tests/core/runtimeConfig.test.js:901 — regression test asserts defaults fallback + warn call; real assertions
NEXT_STATUS_FOR_INDEX: approved
NOTES: executor model unverified — human, please confirm before merge (same-model gateway).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
