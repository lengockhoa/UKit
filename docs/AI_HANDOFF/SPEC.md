# SPEC — User-Level .ukit Layer (~/.ukit)

<!--
Cycle C46. Contract for executors: exact paths, module/API names, schemas, merge rules,
migration behavior, test expectations. Nothing here is optional to read.
-->

## 1. Problem and context

UKit today has exactly one layer: the **project layer** at `<project>/.ukit/`
(`src/core/runtimePaths.js` → `buildRuntimePaths(projectRoot)`), seeded from
`templates/ukit/` via `manifests/platform.full.yaml` + `buildInstallPlan` +
`applyDiffResults`. Everything a user wants to keep across projects — personal workflow
policies ("playbooks"), cross-project memory, personal model/config defaults — has
nowhere to live. It either gets duplicated into every project's `.ukit/storage/` or is
lost.

The user asked for a second, **User-Level** layer at `~/.ukit/` (resolved via
`os.homedir()` — never a hardcoded `/home` or `~` string) with these properties:

- **Immutable-by-update**: `ukit update` re-runs `ukit install`
  (`src/cli/commands/update.js` → `runInstallAfterUpdate`), so user files must be
  seed-once (`mergeStrategy: skip` semantics) — install creates what is missing and
  never overwrites, merges, or deletes what exists.
- **Standard data in/out**: one canonical read/write/merge API in `src/core/`; no
  consumer may `fs.readFile` user files ad hoc.
- **Content**: user playbooks (personal workflow policies — the two shipped policies in
  `src/index/taskRouting.js` `WORKFLOW_POLICIES`, derived from
  `docs/pstack/SPEC-playbook-todo.md`, are the seed candidates), user memory/learning
  (cross-project records), user model/config defaults (`modelRoles`, `autonomy`,
  `compact`, `tokenPipeline`, `router`, `routing`, `handoff`, `subagents`, `learning`,
  `safePatch`, `memory`, `memoryV2`, `validation`, `orchestration`, `codeIntel`).
- **Merge-per-key precedence**: project wins config keys AND playbook id
  collisions (project is the most specific context); user wins only memory record
  id collisions (ids are random — near-impossible). Deep-merge semantics identical
  to `mergeObjects` in `src/core/runtimeConfig.js` (plain-object recursion,
  arrays/scalars replaced, `__proto__`/`constructor`/`prototype` blocked).
- **Templates classified**: the shipped template set must be split so it is obvious
  which files install to `~/.ukit/` vs `<project>/`. Project templates stay at
  `templates/` root; user templates live under `templates/user/` with their own
  manifest `manifests/platform.user.yaml`.

Existing shapes to mirror (all verified in source):

- `buildRuntimePaths(projectRoot)` → `{runtimeRoot, storageRoot, cacheRoot, memoryRoot,
  memoryV2Dir, memoryV2RecordsPath, configPath, userMemoryPath, projectsDir,
  sessionsDir, …}` under `<project>/.ukit/`.
- `mergeObjects(base, override)` in `runtimeConfig.js` — the deep-merge to reuse.
- `inspectRuntimeConfig(projectRoot)` / `loadRuntimeConfig(projectRoot)` — read
  `.ukit/storage/config.json`, merge over `buildDefaultRuntimeConfig`, validate,
  warn-and-default on invalid.
- Memory v2 store (`src/core/memory/storeV2.js`): single JSON doc
  `{schemaVersion: 2, records: [...]}` at `memoryV2RecordsPath`, atomic writes via
  `fileOps.writeJson`, tolerant reads via `normalizeRecord`. Record schema in
  `records.js` already includes scope `'user'`.
- Workflow policies: `WORKFLOW_POLICIES` + `WORKFLOW_POLICY_BY_MODE` in
  `taskRouting.js`, emitted on `find-cause`/`local-build`/`shared-edit`/`map-impact`;
  mirrored literally in `templates/.claude/ukit/index/route-task.mjs` (a standalone
  shipped CLI that cannot import `src/`).
- `os.homedir()` injection pattern already used: `runDoctor({homeDir})`,
  `repairBrokenHooks({homeDir})`, `gatewayProbe`/`gatewayResilienceEnv` defaults.

## 2. Goals

- `ukit install` seeds `~/.ukit/` (README, `storage/config.json`, `playbooks/`)
  on every run — including the reinstall that `ukit update` triggers — and never
  modifies an existing user file.
- `loadRuntimeConfig(projectRoot)` returns `defaults ← user config ← project config`
  (deep-merge per key; project wins). All existing callers get the merged view with
  no breaking change — the only signature delta is an additive optional `{homeDir}`
  param forwarded to `inspectRuntimeConfig` (see FR-005).
- `ukit memory --user …` reads/writes user-scope records at
  `~/.ukit/storage/memory/v2/records.json` through the canonical store API.
- `ukit playbook list|show` resolves playbooks with precedence
  built-in → user → project (project id wins on collision).
- Router (`taskRouting.js` + `route-task.mjs` mirror) emits a user/project playbook
  body in place of the built-in policy when a playbook `id` matches the lane's policy
  name, and reads the merged (user+project) config.
- `ukit doctor` reports user-layer health; `ukit diff` shows pending user-layer seeds.
- Works identically on Claude Code, Codex, omp installs (the layer is engine-agnostic
  data + the shipped mirror script).

## 3. Non-goals

- No encryption, sync, or remote backup of `~/.ukit/`.
- No `ukit uninstall` removal of `~/.ukit/` — uninstall stays project-scoped.
- No GUI/TUI editor for playbooks or memory; CLI + files only.
- No per-engine user layers (no `~/.claude/ukit` vs `~/.codex/ukit` split) — one shared
  `~/.ukit/`.
- No migration of existing project `.ukit/storage/memory/user.json` content into the
  user layer (the v1 `user.json` file stays project-scoped; the new layer starts empty).
- No changes to `mergeObjects` semantics, record schema, or the manifest format beyond
  the additive `level` field.
- No auto-refresh of user templates on update — seed-once is the whole point.

## 4. User journeys

- **First install**: user runs `ukit install` in a project → project files install as
  today → user layer seeds `~/.ukit/` (missing files only) → output line reports
  `user-layer: seeded=N, kept=M`.
- **Update**: `ukit update` → npm upgrade → `ukit install` re-runs → user files that
  exist are untouched (skip); files the user deleted are re-seeded.
- **Personal default**: user edits `~/.ukit/storage/config.json`
  (`modelRoles.judgment: "code"`) → every project's `loadRuntimeConfig` picks it up;
  a project `config.json` setting `modelRoles.judgment` overrides it for that project.
- **Personal playbook**: user writes `~/.ukit/playbooks/bug-fix.md` → router emits the
  user's body instead of the built-in `bug-fix` policy on `find-cause` lanes; a project
  `.ukit/playbooks/bug-fix.md` overrides the user's for that project only.
- **Cross-project memory**: `ukit memory --user add …` writes a record visible via
  `loadMergedRecords` in every project.
- **Unhappy paths**: malformed `~/.ukit/storage/config.json` → warn + ignore user layer
  (project config still applies); `~/.ukit` unwritable → install warns, project install
  still succeeds; playbook file with bad frontmatter → skipped with warning, built-in
  policy still emitted.

## 5. Functional requirements

- FR-001: `buildUserPaths({ homeDir = os.homedir() } = {})` in **new**
  `src/core/userPaths.js` returns `{ homeDir, userRoot, storageRoot, configPath,
  playbooksDir, memoryRoot, memoryV2Dir, memoryV2RecordsPath, installMetaPath }` where
  `userRoot = path.join(homeDir, '.ukit')`. Pure path joins — no `~` or `/home`
  literals, no fs access.
  - Given: `homeDir = '/Users/x'` (or `C:\Users\x`)
  - Then: `userRoot` ends with `.ukit` under that dir; all other paths nest under it.
- FR-002: `validateManifest` accepts optional `item.level` ∈ `{'project','user'}`
  (default `'project'`). In a manifest whose root has `level: 'user'` (or where
  `item.level === 'user'`), every item MUST have `mergeStrategy: 'skip'` and MUST NOT
  be `type: 'link'` — violations are validation errors. `selectManifestItems` is
  unchanged (user items carry `packs: ['core']`, `enabledByDefault: true`).
- FR-003: `manifests/platform.user.yaml` (new) declares the user seed set; every
  `sourceTemplate` lives under `templates/user/`; every `targetPath` is relative to the
  user layer root (e.g. `README.md`, `storage/config.json`, `playbooks/bug-fix.md`).
- FR-004: `runInstallPipeline` gains a user-layer pass **after** the project apply:
  load `pathConfig.userManifestPath` (new field in `buildPathConfig` →
  `<packageRoot>/manifests/platform.user.yaml`), `buildInstallPlan` with
  `projectRoot = userPaths.userRoot`, `diffInstallPlan` + `applyDiffResults` with
  `backupRoot = path.join(userRoot, 'backups')`. All user items are `skip` → existing
  files untouched, missing files created. Result surfaced as
  `result.userLayer = { seeded: n, kept: n, skipped: n, error: null|string }`.
  - Error case: any failure in the user pass (unwritable home, missing manifest) is
    caught, logged `[UKit] Warning: user-layer seeding skipped — <msg>`, and reported
    via `userLayer.error`; the project install result is unaffected.
  - `dryRun: true` (ukit diff) runs the same plan/diff and reports user rows; nothing
    is written.
  - User-layer writes are NOT tracked in the project `install.json` and are invisible
    to `pruneObsoleteManagedPaths` (which stays project-scoped). A marker file
    `~/.ukit/install.json` `{tool:'ukit', version, seededAt}` is written/updated only
    when the pass ran (it is UKit-managed, not user data).
- FR-005: `inspectRuntimeConfig(projectRoot, { homeDir } = {})` additionally reads
  `userPaths.configPath`. Merge order: `buildDefaultRuntimeConfig(mergeObjects(
  stripProjectManagedKeys(userRaw), projectRaw))`. `stripProjectManagedKeys` removes
  `version` and `agent` from the user object (warn once per process per key) — those
  are project-managed. Return shape gains `user: { exists, parseError }`; `config` is
  the merged result; `valid`/`errors` semantics for the project file unchanged.
  - Invalid user JSON → `user.parseError` set, user layer ignored, project config
    still applied (no total fallback to defaults).
  - `loadRuntimeConfig(projectRoot, { homeDir } = {})` — additive optional param
    forwarded to `inspectRuntimeConfig`; existing callers unaffected, tests inject
    a tmp home via `{homeDir}` instead of stubbing `os.homedir()`. Warns on invalid
    merged config as today.
- FR-006: `deriveTaskRoute` (taskRouting.js:433) and `route-task.mjs` (4 raw
  `readJson('.ukit/storage/config.json')` sites: ~lines 588, 862, 1113, 1247) read the
  **merged** config. src side: replace the raw `readJsonFile` with a shared
  `readMergedRuntimeConfig(rootDir, { homeDir })` exported from `runtimeConfig.js`
  (returns the raw merged object pre-validation — the router only needs key values).
  Mirror side: a self-contained `readMergedConfig(rootDir)` helper (deep-merge +
  strip + `os.homedir()`, no imports from src/).
- FR-007: New `src/core/memory/recordStore.js` exports
  `readRecordStore(recordsPath)` → `{records, invalidSkipped}` and
  `writeRecordStore(recordsPath, records)` (normalize + atomic `{schemaVersion:2,
  records}` write). `storeV2.js` internals delegate to it (public API unchanged —
  `loadRecords/saveRecords/addRecord/updateRecord/getRecord/queryRecords/stats` keep
  `(projectRoot, …)` signatures and lazy migration).
- FR-008: New `src/core/memory/userMemory.js` exports
  `loadUserRecords({homeDir}={})`, `saveUserRecords(records,{homeDir}={})`,
  `addUserRecord(input,{homeDir}={})`, `updateUserRecord(id,patch,{homeDir}={})`,
  `getUserRecord(id,{homeDir}={})`, `queryUserRecords(filter,{homeDir}={})`,
  `userMemoryStats({homeDir}={})`, and
  `loadMergedRecords(projectRoot,{homeDir}={})` → project records ++ user records
  (user wins on id collision). No v1→v2 migration in the user store (it starts at v2).
- FR-009: New `src/core/userPlaybooks.js` exports
  `loadPlaybooks(dir)` → `Map<id, {id, lanes, body, sourcePath}>` and
  `resolvePlaybook(policyName, { projectRoot, homeDir } = {})` →
  `{id, body, source: 'builtin'|'user'|'project'}`. Playbook file format:
  `playbooks/<id>.md`, frontmatter `---\nid: <id>\nlanes: [a, b]\n---` then the body.
  Parse rule: frontmatter optional; missing `id` → filename stem; missing `lanes` →
  `[]`. Malformed file (unreadable, no body) → skipped. Precedence:
  `WORKFLOW_POLICIES` (builtin) < user `~/.ukit/playbooks/` < project
  `.ukit/playbooks/`.
- FR-010: Router emission: when `workflowPolicyName` is set, resolve playbook via
  FR-009; if a user/project playbook supplies a body, `routeSummary.workflowPolicy`
  carries that body and `workflowPolicySource` ∈ `{'builtin','user','project'}` is
  added to the summary (additive key — stage-off route shape must not change, so emit
  `workflowPolicySource` only when a policy is emitted). Mirror `route-task.mjs`
  implements the same lookup self-contained (read `~/.ukit/playbooks/<name>.md` then
  `<root>/.ukit/playbooks/<name>.md`, first hit wins for project>user; body = file
  minus frontmatter). Parity-locked tables (`contracts`, `policyByMode`) unchanged.
- FR-011: CLI — `ukit memory` gains `--user` flag routing `v2` subcommands
  (list/add/get/update/forget/stats) to the user store; `ukit playbook list` (id,
  source, lanes) and `ukit playbook show <id>` (resolved body + source) added via
  `src/cli/commands/playbook.js` + dispatch in `src/cli/index.js`; `ukit doctor`
  prints a `User layer:` section (exists, config valid, playbooks count, records
  count) using its existing `homeDir` param.
- FR-012: `templates/ukit/README.md` documents both layers and the precedence rules;
  `templates/user/README.md` explains `~/.ukit/` ownership ("yours — ukit never
  overwrites").

## 6. Fullstack scope

### Backend
- New: `src/core/userPaths.js`, `src/core/userPlaybooks.js`,
  `src/core/memory/recordStore.js`, `src/core/memory/userMemory.js`,
  `src/cli/commands/playbook.js`.
- Modified: `src/core/paths.js` (`userManifestPath`), `src/core/buildPlan.js` (no
  signature change — user pass reuses `projectRoot` param as target root),
  `src/core/runInstallPipeline.js` (user pass + `result.userLayer`),
  `src/core/runtimeConfig.js` (user merge + `readMergedRuntimeConfig`),
  `src/core/memory/storeV2.js` (delegate to recordStore),
  `src/index/taskRouting.js` (playbook resolution + merged config read),
  `src/cli/index.js` (playbook dispatch), `src/cli/commands/memory.js` (`--user`),
  `src/cli/commands/doctor.js` (user section),
  `src/manifest/validateManifest.js` (`level` field + user rules),
  `templates/.claude/ukit/index/route-task.mjs` (mirror: merged config + playbook
  lookup).

### Database / schema / migrations
- User memory doc: `{schemaVersion: 2, records: []}` at
  `~/.ukit/storage/memory/v2/records.json` — same schema as project v2; no migration
  (store starts empty; `readRecordStore` tolerates missing file → `[]`).

### API contract
- Internal module APIs only — see FR-001/005/007/008/009 signatures. No HTTP.

### Frontend UI and state
- N/A — CLI output lines only (`user-layer: seeded=N kept=M`, doctor section,
  playbook list table).

### Integration
- Install pipeline ↔ user manifest; router ↔ playbook store + merged config;
  `ukit memory --user` ↔ userMemory store; doctor ↔ userPaths + inspect.

### Security and permissions
- `~/.ukit/` is outside the project root: `safeResolve` in buildPlan must still
  confine targets to `userRoot` (it resolves against the passed root — verify no
  escape via `targetPath` traversal; manifest validator already rejects `../`).
- User config `version`/`agent` stripped (FR-005) so a stale user file cannot pin a
  project to an old version or a removed agent.
- No user-layer path is ever written by `overwrite_with_backup` — enforced by
  manifest validation (FR-002), not by convention.

### Performance
- User-layer reads are two extra file reads per config load (memoization not added —
  config loads are already per-invocation); playbook resolution reads ≤2 small files
  per route emission. No index/scans of `~/.ukit`.

### Observability / logging
- `[UKit] User layer: seeded=N kept=M` on install; `[UKit] Warning: user-layer
  seeding skipped — …` on failure; doctor `User layer:` section; warn-once on stripped
  user config keys.

### Deployment and rollback
- Additive: projects without `~/.ukit` behave exactly as today (all reads tolerate
  ENOENT). Rollback = remove manifest + code paths; existing `~/.ukit` dirs are
  inert user data.

## 7. Data model

- `~/.ukit/storage/config.json` — subset of runtime config (all keys allowed except
  `version`, `agent`, which are stripped at load). Template ships
  `{modelRoles, autonomy, compact: {tokenThreshold, hardCapTokens}}` defaults.
- `~/.ukit/playbooks/<id>.md` — frontmatter `{id?, lanes?: string[]}` + markdown body.
- `~/.ukit/storage/memory/v2/records.json` — `{schemaVersion: 2, records: Record[]}`;
  Record = existing `records.js` schema (scope `'user'` expected but not enforced).
- `~/.ukit/install.json` — `{tool:'ukit', version, seededAt}` marker (UKit-managed).

## 8. API contract

| Function | Module | Signature |
|---|---|---|
| buildUserPaths | src/core/userPaths.js | `({homeDir=os.homedir()}={}) → {homeDir,userRoot,storageRoot,configPath,playbooksDir,memoryRoot,memoryV2Dir,memoryV2RecordsPath,installMetaPath}` |
| readMergedRuntimeConfig | src/core/runtimeConfig.js | `async (projectRoot,{homeDir}={}) → object` (raw merged, pre-validation) |
| inspectRuntimeConfig | src/core/runtimeConfig.js | `async (projectRoot,{homeDir}={}) → {exists,rawConfig,config,parseError,valid,errors,user:{exists,parseError}}` |
| readRecordStore / writeRecordStore | src/core/memory/recordStore.js | `async (recordsPath) → {records,invalidSkipped}` / `async (recordsPath, records) → void` |
| load/save/add/update/get/query/stats (user) | src/core/memory/userMemory.js | `({homeDir}={})` / `(records,{homeDir})` / `(input,{homeDir})` / `(id,patch,{homeDir})` / `(id,{homeDir})` / `(filter,{homeDir})` / `({homeDir})` |
| loadMergedRecords | src/core/memory/userMemory.js | `async (projectRoot,{homeDir}={}) → record[]` |
| loadPlaybooks / resolvePlaybook | src/core/userPlaybooks.js | `async (dir) → Map` / `async (policyName,{projectRoot,homeDir}={}) → {id,body,source}` |
| loadRuntimeConfig | src/core/runtimeConfig.js | `async (projectRoot,{homeDir}={}) → object` (merged, validated; falls back to defaults on invalid) |

## 9. UI behavior

- Install stdout: `[UKit] User layer: seeded=4 kept=0 (~/.ukit)` — actual home path
  printed, never a literal `~`.
- `ukit playbook list`: `id | source | lanes` rows; empty state prints
  `No playbooks found (built-ins: bug-fix, issue-implementation)`.
- `ukit playbook show <id>`: prints `source: user|project|builtin` then body; unknown
  id → exit 1 with `Unknown playbook: <id>`.
- `ukit doctor`: `User layer: present (<resolved homeDir>/.ukit) | config: ok|invalid|absent |
  playbooks: N | memory records: M`; absent → `User layer: not seeded (run ukit install)`.
  The path printed is the resolved `os.homedir()` result — never a literal `~`.

## 10. Edge cases

- `os.homedir()` returns a dir that is unwritable/nonexistent → user pass warns, project
  install unaffected (FR-004 error case).
- `~/.ukit/storage/config.json` malformed → ignored with `user.parseError`, project
  config still applies.
- User config sets `version`/`agent` → stripped + warn-once; cannot pin project.
- Playbook id collision across levels → project > user > builtin.
- Playbook file with empty body after frontmatter → skipped (falls through to next
  level).
- `~/.ukit/playbooks/` missing entirely → builtin policies only; zero reads fail.
- Concurrent `ukit install` in two projects → both seed missing files; `skip` +
  `writeFileExclusive` (`'wx'`) semantics mean the loser sees "exists" — no clobber.
- Windows: `os.homedir()` → `C:\Users\<name>`; all joins via `path.join`; tests assert
  with `path.win32` semantics where feasible (pure path fn is platform-agnostic).
- `ukit update` → reinstall → user files kept (skip), deleted files re-seeded.
- Project `.ukit/playbooks/` inside a project is user-authored content — install never
  writes there (no manifest item targets it), so it is never pruned (not tracked).

## 11. Test matrix

| Area | Cases | Test file |
|---|---|---|
| userPaths | joins under homeDir; win-style home; no fs access | tests/core/userPaths.test.js (new) |
| manifest level | user item non-skip → error; link → error; project default ok | tests/manifest/validateManifest.test.js (extend) |
| user seeding | seeds missing; keeps existing (content unchanged); failure → warning + project ok; dry-run lists | tests/integration/installPipeline.test.js (extend) or tests/core/userLayerInstall.test.js (new) |
| config merge | user default applies; project wins; user version/agent stripped; malformed user ignored | tests/core/runtimeConfig.test.js (extend) |
| recordStore/userMemory | CRUD on user path; merged records user-wins; missing file → [] | tests/core/userMemory.test.js (new) + memoryV2 regression |
| playbooks | load dir; precedence builtin<user<project; malformed skipped; empty body skipped | tests/core/userPlaybooks.test.js (new) |
| router emission | user playbook body emitted on find-cause; project wins; builtin fallback; workflowPolicySource key | tests/index/taskRouting.test.js (extend) |
| mirror | route-task.mjs merged-config + playbook lookup (import/exec smoke) | tests/index/routeTaskAtomicWrites.test.js pattern or new tests/index/routeTaskUserLayer.test.js |
| CLI | `memory --user` routes to user store; `playbook list/show`; doctor section | tests/cli/memoryCommand.test.js (extend), tests/cli/playbookCommand.test.js (new), tests/cli/doctorCommand.test.js (extend) |

## 12. Acceptance criteria

- [ ] `node -e "import('./src/core/userPaths.js').then(m=>console.log(m.buildUserPaths({homeDir:'/tmp/h'}).userRoot))"` prints `/tmp/h/.ukit`.
- [ ] Fresh `runInstallPipeline` against a tmp project + tmp home creates
  `~/.ukit/storage/config.json`, `~/.ukit/README.md`, `~/.ukit/playbooks/*.md`; a second
  run leaves user-edited content byte-identical.
- [ ] `loadRuntimeConfig` with user `modelRoles.judgment='code'` and no project key →
  merged `'code'`; with project `'smart'` → `'smart'`.
- [ ] `ukit memory --user add` then `loadMergedRecords` shows the record.
- [ ] Route on `find-cause` with `~/.ukit/playbooks/bug-fix.md` emits the user body and
  `workflowPolicySource: 'user'`.
- [ ] `yarn test` green; `yarn test:release-core` green.

## 13. Migration / upgrade steps

- Existing installs: next `ukit install`/`ukit update` seeds `~/.ukit/` (missing-only).
  No data migration; project `user.json` stays project-scoped (non-goal).
- No breaking change: all new config reads tolerate absent user layer.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|---|---|---|
| User manifest: separate file vs `level:` items in platform.full.yaml | Separate `manifests/platform.user.yaml` + `level` field | Physical split = the "clearly classified" requirement; separate manifest keeps project plan code untouched |
| User items refresh on update? | Never — `mergeStrategy: skip` enforced by validator | "User Level never changes on ukit update" |
| Playbook precedence | builtin < user < project | Project is the most specific context; user beats shipped default |
| Config precedence | defaults < user < project | "project wins config keys" |
| Memory precedence | user records appended, user wins id collision | "user wins personal data"; ids are random so collisions are near-impossible anyway |
| User config allowed keys | all except `version`, `agent` (stripped) | Simplest rule that protects project identity fields |
| Playbook format | `<id>.md` + optional frontmatter | Prose-native; trivially parseable in the standalone mirror without deps |
| Router reads merged config how | `readMergedRuntimeConfig` helper; mirror gets self-contained twin | Mirror cannot import src/ — parity is by convention + tests |
| `ukit memory --user` vs new command | Flag on existing command | Reuses v2 subcommand surface; `ukit playbook` is new because no playbook command exists |
| User store migration | none — starts at v2 | No legacy user data exists |

## 15. Review checklist

- [x] Every FR testable (Given/When/Then or command).
- [x] All layers covered or N/A with reason.
- [x] No vague instructions.
- [x] Dependencies between parts recorded (FR-004 needs FR-001/002/003; FR-010 needs
  FR-006/009; FR-011 needs FR-008/009).
- [x] Phase 0 sweep: INDEX empty, C45 archived, no stale tasks, no Ready-for-AI items
  consumed — nothing to fold in.
