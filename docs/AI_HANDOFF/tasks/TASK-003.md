# TASK-003 — Install pipeline user-layer seeding pass

- Status: `ready`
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

---
