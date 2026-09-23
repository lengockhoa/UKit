# TASK-003 — Install pipeline user-layer seeding pass

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (approach 3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, §6 Integration, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit install` (and therefore `ukit update`, which re-runs install) seeds `~/.ukit/`
from `manifests/platform.user.yaml` — missing files created, existing files never
touched — as an advisory post-pass that can never fail the project install.

## Target Files

- `src/core/paths.js` — `buildPathConfig` gains `userManifestPath:
  path.join(packageRoot, 'manifests', 'platform.user.yaml')`.
- `src/core/runInstallPipeline.js` — after the project apply block (and in dry-run
  after the project diff), run the user pass: `buildUserPaths()` →
  `loadManifest(pathConfig.userManifestPath)` → `buildInstallPlan({manifest,
  stackContext, templatesRoot, variables, projectRoot: userPaths.userRoot,
  selectedAdapterItemIds})` → `diffInstallPlan` → (non-dry-run) `applyDiffResults`
  with `backupRoot: path.join(userPaths.userRoot, 'backups')`. Wrap the whole pass in
  try/catch → on error `console.warn('[UKit] Warning: user-layer seeding skipped — …')`
  and set `userLayer.error`. Write `~/.ukit/install.json` marker
  `{tool:'ukit', version: packageVersion, seededAt: <ISO>}` via `writeJson` when the
  pass ran (UKit-managed file, not user data). Return `result.userLayer =
  {seeded, kept, skipped, error}` (counts from the user diff summary:
  seeded=create, kept=skip+unchanged, skipped=skipped-by-action).
- `src/cli/commands/install.js` — print `[UKit] User layer: seeded=N kept=M (<userRoot>)`
  after the summary line when `result.userLayer` is present; print the warning line
  when `userLayer.error` is set.

## Progress

- 2026-09-23T12:13:00 · milestone: user-layer-seeding-green · last-green: tests/core/userLayerInstall.test.js 4/4, installPipeline 140/140, installCommand 5/5 · files: src/core/paths.js, src/core/runInstallPipeline.js, src/cli/commands/install.js, src/cli/commands/diff.js, tests/core/userLayerInstall.test.js · drift: src/cli/commands/diff.js — needed to satisfy acceptance "ukit diff shows user-layer rows" (absolute path for layer:'user' rows)


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | seeds missing user files | run pipeline with tmp projectRoot + tmp homeDir → `~/.ukit/storage/config.json`, `~/.ukit/README.md`, `~/.ukit/playbooks/bug-fix.md` exist; `result.userLayer.seeded ≥ 4` | tmp dirs; inject homeDir (see Discussion) |
| 2 | edge (immutability) | reinstall keeps user-edited file | edit seeded `~/.ukit/storage/config.json`, re-run → file bytes unchanged, `userLayer.seeded === 0` | state from test 1 |
| 3 | edge (failure isolation) | unwritable/missing manifest | force user pass to throw (e.g. userManifestPath pointing at missing file) → project result still returned, `userLayer.error` set, warning emitted | tmp project |
| 4 | edge (dry-run) | dryRun lists but does not write | `dryRun: true` → no files under tmp home; user rows present in `rows` | tmp dirs |

## Test Files

- `tests/core/userLayerInstall.test.js` — (new).
- `tests/integration/installPipeline.test.js` — regression (existing suite must stay green).

## Verification Commands

```bash
yarn test tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] User-layer writes are NOT tracked in project `install.json` and are invisible to
  `pruneObsoleteManagedPaths`.
- [ ] `ukit diff` (dryRun) shows user-layer rows without writing.
- [ ] No regression in install suites.

## Dependencies

- TASK-001 (`buildUserPaths`), TASK-009 (`platform.user.yaml` + `templates/user/`)

## Interfaces

- Consumes: `buildUserPaths({homeDir?}={})` (TASK-001); `manifests/platform.user.yaml`
  (TASK-009); existing `buildInstallPlan`, `diffInstallPlan`, `applyDiffResults`,
  `loadManifest`, `writeJson`.
- Produces: `runInstallPipeline` result gains `userLayer: {seeded, kept, skipped,
  error|null}` — consumed by `install.js` output and `ukit diff` rows.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
`runInstallPipeline` currently has no `homeDir` param — add an optional
`homeDir = os.homedir()` option (or accept `userPaths` override) so tests can inject a
tmp home; thread it from `runInstall` unchanged (default). `buildInstallPlan` is reused
with `projectRoot = userPaths.userRoot`: `safeResolve` then confines targets to the
user root, and `isSelfInstall` checks `<userRoot>/templates` which never exists —
both verified safe. Do NOT pass user entries through `writeInstallMetadata` or
`buildManagedRelativePathSet` — those are project-scoped.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecT003
SUMMARY: runInstallPipeline gained an advisory user-layer pass (buildUserPaths → loadManifest(platform.user.yaml) → buildInstallPlan/diffInstallPlan/applyDiffResults rooted at ~/.ukit, try/catch → userLayer.error + console.warn); result gains userLayer={seeded,kept,skipped,error,userRoot} and user rows tagged layer:'user'; ~/.ukit/install.json marker written on real runs; install.js prints `[UKit] User layer: seeded=N kept=M (<userRoot>)` and the warning on error; diff.js prints absolute paths for user rows.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 (happy, immutability, failure isolation, dry-run)
FILES_CHANGED:
  - src/core/paths.js: added userManifestPath
  - src/core/runInstallPipeline.js: homeDir param (default os.homedir()), runUserLayerPass helper, userLayer in both return shapes, user rows appended to rows
  - src/cli/commands/install.js: user-layer summary/warning lines
  - src/cli/commands/diff.js: absolute path display for layer:'user' rows
TESTS_ADDED:
  - tests/core/userLayerInstall.test.js: seeds missing user files; reinstall keeps user-edited file; failure isolation; dryRun lists without writing
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
  result: 149 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/installCommand.test.js (5 tests)
    ✓ tests/core/userLayerInstall.test.js (4 tests)
    ✓ tests/integration/installPipeline.test.js (140 tests) — 27.8s
ISSUES: Warning is emitted twice on failure (pipeline console.warn + install.js print) — both sites required by task spec; noted as cosmetic. INDEX.md status left to orchestrator (siblings edit it concurrently).
HANDOFF_TO_REVIEWER: yes — DONE with fresh green verification
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: yarn test tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
  result: 149 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 4/4 required cases (seed missing, immutability, failure isolation, dry-run) with real assertions; BUT Executor Report has no RED_OUTPUT field — no pasted failing-test output, so TDD red phase is unproven (TASK-001/002 reports both included it)
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-003.md (Executor Report) — missing RED_OUTPUT; re-run the 4 tests against pre-implementation code (or git stash) and paste real failure output, or justify N/A
  minor:
    - file: src/core/runInstallPipeline.js:273 — buildUserPaths({homeDir}) runs outside the try; a non-string homeDir would throw TypeError and fail the project install, weakening the "advisory, never fails" guarantee. Move inside try (default os.homedir() makes this unreachable in practice)
    - file: src/cli/commands/install.js:288 + runInstallPipeline.js:312 — warning emitted twice on user-pass failure (pipeline warn + CLI warn); executor flagged as cosmetic, both sites are spec-required — no action
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: executor model unverified — human, please confirm before merge (same-model gateway). Code itself is correct: user writes excluded from project install.json/prune, dry-run writes nothing, marker written via writeJson, rows tagged layer:'user' consumed only by diff.js. Sole blocker is the missing RED_OUTPUT evidence.
## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:FixT003
SUMMARY: Addressed reviewer findings: (1) reconstructed real RED evidence by checking out the 4 impl files at 8c81f19c^ (pre-TASK-003) and re-running the new test file — 4/4 fail as expected; (2) moved buildUserPaths({homeDir}) inside the try block in runUserLayerPass so a bad homeDir can never fail the project install (userLayer.userRoot now set inside try).
FINDINGS_FIXED:
  - important: missing RED_OUTPUT — reconstructed below (impl files reverted to 8c81f19c^, test file kept at HEAD)
  - minor: buildUserPaths outside try at runInstallPipeline.js:273 — moved inside try
RED_OUTPUT:
  command: git checkout 8c81f19c^ -- src/core/paths.js src/core/runInstallPipeline.js src/cli/commands/install.js src/cli/commands/diff.js && ../../node_modules/.bin/vitest run tests/core/userLayerInstall.test.js
  result: 4 failed / 4 total (pre-implementation state)
  output_excerpt: |
    ❯ tests/core/userLayerInstall.test.js (4 tests | 4 failed) 429ms
    × user-layer install seeding (TASK-003) > seeds missing user files under ~/.ukit 153ms
    × user-layer install seeding (TASK-003) > reinstall keeps user-edited files byte-identical 129ms
    × user-layer install seeding (TASK-003) > user-pass failure warns but never fails the project install 113ms
    × user-layer install seeding (TASK-003) > dryRun lists user rows without writing to ~/.ukit 34ms
    FAIL  ... > seeds missing user files under ~/.ukit
    AssertionError: expected false to be true // Object.is equality
     ❯ tests/core/userLayerInstall.test.js:49:77
    FAIL  ... > reinstall keeps user-edited files byte-identical
    Error: ENOENT: no such file or directory, open '.../ukit-user-layer-XXX/home/.ukit/storage/config.json'
     ❯ tests/core/userLayerInstall.test.js:84:5
    FAIL  ... > user-pass failure warns but never fails the project install
    TypeError: Cannot read properties of undefined (reading 'error')
     ❯ tests/core/userLayerInstall.test.js:112:31
    FAIL  ... > dryRun lists user rows without writing to ~/.ukit
    AssertionError: expected 0 to be greater than or equal to 4
     ❯ tests/core/userLayerInstall.test.js:134:29
FILES_CHANGED:
  - src/core/runInstallPipeline.js: buildUserPaths({homeDir}) moved inside try; userLayer.userRoot assigned inside try (null on early failure)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
  result: 149 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/installCommand.test.js (5 tests)
    ✓ tests/core/userLayerInstall.test.js (4 tests)
    ✓ tests/integration/installPipeline.test.js (140 tests)
    Test Files  3 passed (3) — Tests 149 passed (149) — 27.14s
ISSUES: none — double-warning finding was marked no-action by reviewer (both sites spec-required)
HANDOFF_TO_REVIEWER: yes — both actionable findings fixed, fresh green verification
NEXT: ready for re-review

---

## Reviewer Verdict (round 2)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — isolation unsatisfiable on this host)
VERIFICATION_RERUN:
  command: yarn test tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
  result: 149 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — RED_OUTPUT now real: impl files checked out at 8c81f19c^, 4/4 tests fail with genuine assertion/ENOENT/TypeError output pasted
FINDINGS:
  critical: none
  important: none — both round-1 findings resolved
  minor: none
RESOLVED:
  - RED_OUTPUT: real failing output pasted (4/4 fail pre-implementation)
  - runInstallPipeline.js:275 — buildUserPaths({homeDir}) now inside try; userRoot=null on early failure is safe (install.js:288 prints userRoot only in the non-error branch)
NEXT_STATUS_FOR_INDEX: approved
NOTES: executor model unverified — human, please confirm before merge (same-model gateway).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists, so the reviewer-tier contract is unsatisfiable. Approved by the operator for cycle C46 (same authorization as the PLAN.md override).
