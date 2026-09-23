# PLAN — User-Level .ukit Layer (~/.ukit)

Cycle C46 · Base: `main` · Spec: `docs/AI_HANDOFF/SPEC.md`

## §1 Intent

Add a second, **User-Level** `.ukit` layer at `~/.ukit/` alongside the existing
project layer. It holds personal data that must survive across projects and across
`ukit update`: user playbooks, user memory, user model/config defaults.

P0 answers (resolved with the user before planning — treated as verbatim user words):

- Location: `~/.ukit/` via `os.homedir()` — correct on Windows/Linux/macOS; never
  hardcode `/home` or `~`.
- `ukit update` never changes user data — update writes project templates only; user
  files are seed-once (`mergeStrategy: skip`).
- One canonical read/write/merge API in `src/core/`; no ad-hoc fs reads by consumers.
- Content: playbooks + memory/learning + model/config defaults.
- Precedence: merge per key — project wins config keys AND playbook id
  collisions; user wins only memory record id collisions.
- Templates physically split: `templates/user/` + `manifests/platform.user.yaml` for
  UserLevel; existing `templates/` + `manifests/platform.full.yaml` stay ProjectLevel.

Success looks like: `ukit install` seeds `~/.ukit/` once; every project's
`loadRuntimeConfig` sees `defaults ← user ← project`; `ukit memory --user` and
`ukit playbook` operate on the user store; the router emits user/project playbook
bodies over built-ins; `ukit update` leaves every existing user file byte-identical.

## §2 Scope

In scope:

- `src/core/userPaths.js` (new) — `buildUserPaths({homeDir})`.
- Manifest schema `level` field + `manifests/platform.user.yaml` + `templates/user/**`.
- User-layer seeding pass inside `runInstallPipeline` (advisory, never fails install).
- Config merge `defaults ← user ← project` in `runtimeConfig.js` + all raw config
  read sites (`taskRouting.js`, `route-task.mjs` mirror).
- `recordStore.js` extraction + `userMemory.js` (user CRUD + `loadMergedRecords`).
- `userPlaybooks.js` (load/resolve) + router emission + mirror twin.
- CLI: `ukit memory --user`, `ukit playbook list|show`, doctor `User layer:` section.
- Docs: `templates/ukit/README.md` layer classification, `templates/user/README.md`.

Out of scope (SPEC §3): uninstall of `~/.ukit`, sync/encryption, per-engine user
layers, migration of project `user.json`, user-template refresh on update.

CONSTRAINT honored: no two same-wave tasks share a target file (see wave plan in
§3 and per-task Dependencies).

## §3 Approach

Mirror the project layer's proven shapes at the home directory:

1. **Paths** — `buildUserPaths({homeDir = os.homedir()})` mirrors
   `buildRuntimePaths(projectRoot)`; `homeDir` injectable for tests (existing pattern:
   `runDoctor`, `repairBrokenHooks`).
2. **Manifest** — additive `level: 'project'|'user'` field; user manifests enforce
   `mergeStrategy: skip` + no `link` items at validation time, so immutability is a
   schema guarantee, not a convention.
3. **Seeding** — `runInstallPipeline` runs a second plan/diff/apply pass with
   `projectRoot = userPaths.userRoot` and the user manifest. Reuses
   `buildInstallPlan`/`diffInstallPlan`/`applyDiffResults` unchanged; `skip` entries
   already do lstat-existence checks (`resolveSkipEntryAction`). Failures are caught
   → warning + `result.userLayer.error`; project install never blocked. User writes
   are not tracked in project `install.json` → pruning can't touch them.
4. **Config merge** — `inspectRuntimeConfig` reads user config, strips
   `version`/`agent` (project-managed), deep-merges `user ← project` via the existing
   `mergeObjects`, then `buildDefaultRuntimeConfig(merged)`. New
   `readMergedRuntimeConfig` helper serves the router; `route-task.mjs` gets a
   self-contained twin (it cannot import `src/`).
5. **Memory** — extract doc read/write from `storeV2.js` into `recordStore.js`
   (public API unchanged); `userMemory.js` wraps it at `~/.ukit/storage/memory/v2/`
   with no v1 migration. `loadMergedRecords` = project ++ user (user wins id
   collision).
6. **Playbooks** — `playbooks/<id>.md` + optional frontmatter; precedence
   builtin < user < project. Router resolves per emission; mirror implements the same
   lookup self-contained. `workflowPolicySource` added to routeSummary only when a
   policy is emitted (stage-off shape preserved).

Alternatives rejected:

- `level` items inside `platform.full.yaml` — mixes two target roots in one plan;
  separate manifest keeps the project plan untouched and makes classification
  physical.
- Refactoring `storeV2` to take a root param — ripples into `ensureMigrated` and every
  caller; extracting the doc layer is smaller and keeps signatures stable.
- JSON playbooks — prose-native markdown is what users write; frontmatter parse is ~20
  lines and mirror-safe.

Wave plan (from task Dependencies):

- wave 1: TASK-001 (userPaths), TASK-002 (manifest `level` schema), TASK-009 (user
  manifest + templates) — parallel. TASK-009's TASK-002 dependency is informational
  only: `validateManifest` ignores unknown fields and `loadManifest` returns raw
  YAML, so the manifest loads and its tests pass without the `level` schema; the
  runtime never reads `level` (immutability comes from per-item
  `mergeStrategy: skip`). TASK-002 still lands in the same wave, so the schema
  guard is never absent from a merged tree.
- wave 2: TASK-003 (install seeding), TASK-004 (config merge), TASK-005 (memory
  store), TASK-006 (playbook store) — all parallel, disjoint files
- wave 3: TASK-007 (router+mirror), TASK-008 (playbook CLI), TASK-010 (memory
  --user + doctor + README) — parallel

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | buildUserPaths joins under homeDir | `/tmp/h/.ukit/storage/config.json` etc. |
| happy | install seeds user layer | files created under tmp home; summary line printed |
| happy | config merge applies user default | `modelRoles.judgment` from user config |
| happy | `memory --user add` + `loadMergedRecords` | record visible in merged set |
| happy | router emits user playbook body | `workflowPolicy` = user body, source `user` |
| edge (malformed input) | malformed user config.json | ignored + `user.parseError`; project config still applies |
| edge (boundary/precedence) | project playbook overrides user same-id | project body emitted, source `project` |
| edge (missing data) | no `~/.ukit` at all | every read tolerates ENOENT; builtin policy emitted |
| edge (immutability) | reinstall over user-edited file | content byte-identical (skip) |
| edge (failure isolation) | unwritable homeDir | install succeeds, `userLayer.error` set, warning printed |
| edge (dry-run) | `dryRun: true` lists user seeds | user-layer rows present in diff output; nothing written under tmp home |
| edge (schema guard) | user manifest item with `overwrite_with_backup` | manifest validation error |
| regression | project-only config behavior unchanged | existing runtimeConfig/memoryV2/install tests stay green |

## §5 Verification

Exact commands executors run (per task, narrowed per RULES.md test selection):

```bash
yarn test tests/core/userPaths.test.js
yarn test tests/manifest/validateManifest.test.js tests/manifest/selectItems.test.js
yarn test tests/core/userLayerInstall.test.js tests/integration/installPipeline.test.js tests/cli/installCommand.test.js
yarn test tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/consistency/runtimeConfigParity.test.js
yarn test tests/core/userMemory.test.js tests/core/memoryV2.test.js tests/core/memoryMigration.test.js
yarn test tests/core/userPlaybooks.test.js
yarn test tests/index/taskRouting.test.js tests/index/routeTaskUserLayer.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
yarn test tests/cli/memoryCommand.test.js tests/cli/playbookCommand.test.js tests/cli/doctorCommand.test.js tests/cli/index.test.js
yarn test:release-core   # wave-boundary regression net
```

Lint/typecheck: **none exists** — `package.json` scripts define `test`,
`test:release-core`, `test:liveness`, `docs:render:check`, etc., but no lint or
typecheck script. Stated explicitly per RULES.md §5.

## §6 Acceptance

- [ ] `buildUserPaths({homeDir:'/tmp/h'}).userRoot === '/tmp/h/.ukit'` (SPEC §12).
- [ ] Fresh install seeds `~/.ukit/`; second install leaves user-edited files
  byte-identical.
- [ ] `loadRuntimeConfig` merges user ← project per key; user `version`/`agent`
  stripped.
- [ ] `ukit memory --user` CRUD works; `loadMergedRecords` unions stores.
- [ ] `ukit playbook list/show` resolves builtin < user < project.
- [ ] Router + mirror emit user/project playbook bodies; `workflowPolicySource` set.
- [ ] `ukit doctor` prints `User layer:` section; `ukit diff` lists pending seeds.
- [ ] `yarn test` + `yarn test:release-core` green.

## §7 Global Constraints

- Node >= 20, ESM (`"type": "module"`); no new dependencies (only `yaml` exists —
  playbook frontmatter is parsed by hand, do NOT add a frontmatter dep).
- `os.homedir()` only — never literal `~`, `/home`, or `%USERPROFILE%` strings.
- User-layer manifest items: `mergeStrategy: skip`, no `link` — enforced in validator.
- `route-task.mjs` is standalone: no imports from `src/`; parity-locked tables
  (`contracts`, `policyByMode`) must stay byte-identical.
- `mergeObjects` semantics unchanged; `BLOCKED_MERGE_KEYS` honored in any new merge.
- Multi-engine: no engine-specific paths; the layer is data + the shipped mirror.
- Every task inherits these; do not restate inside task files.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: split TASK-002 → TASK-002+TASK-009 and TASK-008 →
TASK-008+TASK-010 (validator maxTargetFiles=3); moved test files out of Target
Files in TASK-003/005/007; re-pointed TASK-003 dependency to TASK-009; added
`readMergedRuntimeConfig` to TASK-004 so TASK-007 has a real interface; recorded
the core→index import-cycle risk in TASK-006 Discussion.
Known gaps: `ukit diff` user-row formatting is inherited from `toDiffRows` (paths
will render absolute under the home dir) — acceptable, noted for executor; the
mirror's merged-config helper is parity-by-convention (no lock test exists for
config reads) — mitigated by TASK-007's new mirror test file.

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - minor: SPEC §11 "dry-run lists" user-seed case has no explicit row in PLAN §4
    (nearest coverage is §6 `ukit diff` acceptance + TASK-003 verification); add a
    dry-run assertion to the seeding task's test plan.
CONSISTENCY:
  - PLAN §3 wave plan lists TASK-003 and TASK-009 as parallel in wave 2, but the
    Planner Self-Audit records a TASK-003 → TASK-009 dependency (seeding pass needs
    `manifests/platform.user.yaml`). If the dependency is hard, parallel wave
    execution can fail; if soft, the wave table is misleading. Resolve by moving
    TASK-009 to wave 1 or marking the dependency informational.
  - SPEC §1 summary says "user wins personal data (playbooks, memory)" but every
    detailed rule (FR-009/010, §4, §10, §14) gives project > user on playbook id
    collision. Reword §1 so an executor reading only the summary does not invert
    precedence.
CLARITY:
  - FR-005 keeps `loadRuntimeConfig` signature unchanged while
    `inspectRuntimeConfig` gains `{homeDir}`; state whether `loadRuntimeConfig`
    forwards an optional `{homeDir}` or tests must stub `os.homedir()` — tmp-home
    injection for the merged-config path is otherwise unspecified.
  - SPEC §9 doctor example prints literal `(~/.ukit)` while the install line
    mandates "never a literal ~"; clarify the doctor line also prints the resolved
    home path.
SCOPE:
  - none — every plan scope item traces to an FR; out-of-scope list honored.
YAGNI:
  - minor: `~/.ukit/storage/memory/{projects,sessions}/.gitkeep` skeleton dirs
    (SPEC §7) are "for future use" with no consuming FR; harmless but speculative.

NOTES: Verified `package.json` has no lint/typecheck script — PLAN §5's explicit
statement is accurate. All 12 FRs are testable; layers covered or N/A'd; spec
quality gate otherwise passes.

Round 1 findings resolved (2026-09-23, PlanReviser):
- Blocking (T003 ∥ T009): TASK-009 moved to wave 1; its TASK-002 dependency
  downgraded to informational (validator ignores unknown fields; `level` is a
  validation-time guard, never read at runtime). TASK-003 stays wave 2 — its
  TASK-009 dependency is hard (needs the manifest file on disk).
- Minor a: SPEC §1 precedence wording reconciled — project wins config keys AND
  playbook id collisions; user wins only memory record id collisions.
- Minor b: FR-005 now specifies `loadRuntimeConfig(projectRoot, {homeDir}={})`
  forwarding `{homeDir}` to `inspectRuntimeConfig` (additive, backward-compatible).
- Minor c: SPEC §9 doctor example prints the resolved home path, never literal `~`.
- Minor d: §4 gained the `dryRun: true` user-seed row (TASK-003 test 4).
- Minor e: `.gitkeep` skeleton dirs removed (SPEC §7/§2, TASK-009) — no consuming
  FR; `writeFileAtomic` creates parent dirs on first write.
quality gate otherwise passes.

### Round 2 — 2026-09-23 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - none — dry-run row now in §4 and TASK-003 test 4; all Round-1 gaps closed.
CONSISTENCY:
  - minor: TASK-002 and TASK-009 now share wave 1, but TASK-009's Test Files default
    to extending `tests/manifest/validateManifest.test.js` — a TASK-002 target file —
    with `tests/manifest/userManifest.test.js` only an executor option. Parallel
    wave-1 execution can write-conflict on that file. Fix: make
    `tests/manifest/userManifest.test.js` mandatory in TASK-009.
CLARITY:
  - none — FR-005 `{homeDir}` forwarding and doctor resolved-path wording now explicit.
SCOPE:
  - none.
YAGNI:
  - none — `.gitkeep` skeleton dirs removed from SPEC §7 and TASK-009.

NOTES: All six Round-1 findings verified resolved (T009→wave 1 + informational dep,
SPEC §1 precedence wording, FR-005 homeDir param, doctor resolved path, §4 dry-run
row, .gitkeep removal). Single remaining minor is the wave-1 test-file overlap above.

### Round 2 — findings applied without re-review
- TASK-009 test file made mandatory-new (`tests/manifest/userManifest.test.js`); TASK-002 keeps sole ownership of `validateManifest.test.js` in wave 1.
