# C92 audit — group C (CLI entry, install pipeline, context/bug detection)

Scope: `bin/ukit`, `src/cli/{index,adapters,deadline}.js`,
`src/context/{detectProjectContext,detectProviders}.js`, `src/bug/triageBug.js`,
`src/core/{runInstallPipeline,buildPlan,status,packageManager,runtimePaths,paths,userPaths,ensureGitignore,repairBrokenHooks}.js`.

Dedupe base: `REPORT-C90-bug-sweep.md`, `REPORT-C91-bug-sweep-addendum.md`,
`tasks/TASK-C91-012.md`, `tasks/TASK-C91-024.md`. C91 explicitly records
(`REPORT-C91:213-217`) that `bin/ukit`, `src/cli/{index,adapters,deadline}.js`,
`src/context/`, `src/bug/` were never audited — those are covered here for the
first time.

All four findings below were reproduced live against scratch dirs under `/tmp`
with a sandboxed `HOME`. No install/update/uninstall was run against this repo.

---

### C92-C-01 — `ukit install` silently deletes every `.gitignore` line after a UKit block whose end marker is missing

- Severity: high
- Location: `src/core/ensureGitignore.js:82-98` (`locateBlock`), `:115-125` (splice), `:151` (write, no backup); caller `src/core/runInstallPipeline.js:438`
- Trigger: a project `.gitignore` that contains the exact line
  `# UKit generated (do not edit)` with **no** later `# /UKit` line and **no**
  second start marker — e.g. the user deleted the closing marker (it reads as a
  stray comment), a merge-conflict resolution dropped it, or the user moved the
  UKit entries and kept the header. Any subsequent `ukit install` / `ukit update`
  destroys all user rules below the header.
- Execution trace: `runInstall` → `runInstallPipeline` (`:438`) →
  `ensureGitignore(projectRoot)` → `locateBlock(lines)` finds `startIdx`; no
  second `MARKER_START`, so `bound = lines.length` (`:87`); the end-marker scan
  (`:92-94`) leaves `endIdx = -1`, so `:97` returns
  `endIdx: bound - 1` = **last line of the file** → the splice at `:121-125`
  keeps `lines.slice(0, startIdx)` and `lines.slice(block.endIdx + 1)` (empty)
  and drops everything in between → `writeFileAtomic` at `:151` replaces the
  file in place with no `.bak`.
- Root cause: for an unterminated block `locateBlock` widens the excision
  boundary to EOF, so "repair" consumes arbitrary user content that merely sits
  *after* the header instead of stopping at the block UKit actually wrote.
- Evidence: live repro (`/tmp/probe-gitignore.mjs`, `ensureGitignore` called
  directly on a scratch dir):

  ```
  --- BEFORE (end marker "# /UKit" absent) ---
  node_modules/

  # UKit generated (do not edit)
  /.claude/
  /.ukit/

  # my team rules — added by hand
  coverage/
  .env.local
  dist/

  --- AFTER ukit install ---
  node_modules/

  # UKit generated (do not edit)
  /.cache/
  ... (13 canonical entries) ...
  .codex/settings.local.json
  # /UKit
  ```

  Control matrix (same helper, three fixtures):

  ```
  A well-formed block, user rules after : user lines lost = none
  B end marker missing                  : user lines lost = ["coverage/",".env.local","dist/"]
  C end marker above user rules         : user lines lost = none
  ```

  No backup is produced — after the run the project root contains only
  `[ '.gitignore' ]`.

  `src/core/ensureGitignore.js:96-97`:
  ```js
  const terminated = endIdx !== -1;
  return { startIdx, endIdx: terminated ? endIdx : bound - 1, terminated };
  ```

  The existing suite never exercises this: every unterminated-block fixture in
  `tests/core/ensureGitignore.test.js` (`:284-288`, `:311-315`, `:530-533`) puts
  the damaged marker **last**, with nothing after it, and `:332` only asserts
  that lines *preceding* the marker survive.
- Impact: unrecoverable loss of arbitrary user `.gitignore` rules (no `.bak`, no
  warning, `changed` is reported only as a boolean). Losing ignore rules such as
  `.env.local` / `coverage/` means the next `git add .` stages files the project
  deliberately excluded — including secrets.
- Confidence: CONFIRMED

---

### C92-C-02 — pack-gated `.claude/skills/**` files are deleted with no backup and no output when a heuristic pack signal flips off

- Severity: high
- Location: `src/core/runInstallPipeline.js:23-29` (`AUTO_PRUNE_OBSOLETE_PREFIXES`), `:79-82` (`shouldAutoPruneObsoletePath`), `:214-248` (prune loop), `:228` (`removeFileOrLinkOnly`), `:231` (`cleanupEmptyParents`), `:238-247` (warn only for real directories), call site `:454-459`
- Trigger: an ordinary source refactor that flips a pack heuristic off. The
  `backend-api` pack is keyed on nothing but the existence of `src/api`
  (`src/stack/detectStack.js:161` → `:176` → `:183` → `:199`), so renaming
  `src/api` → `src/routes` removes the pack. Same class for `frontend`
  (`src/pages`), `postgres` (`prisma/schema.prisma`) and `duraone`
  (depth-bounded directory scan).
- Execution trace: `runInstall` → `runInstallPipeline` → `buildInstallPlan` with
  `detectedPacks` now lacking `backend-api` → `selectManifestItems` filters out
  `backend-api-pack-skill` → its target is absent from `managedRelativePaths` →
  `pruneObsoleteManagedPaths` (`:454`) walks the previous `install.json` `files`
  list, `shouldAutoPruneObsoletePath('.claude/skills/backend-api/SKILL.md')` is
  true via the `.claude/skills/` prefix (`:81`) → `removeFileOrLinkOnly`
  unlinks the file (`:228`) → `cleanupEmptyParents` removes the now-empty
  directory (`:231`) → `removedCount` is returned but **no caller prints it**
  (`src/cli/commands/install.js:306-348` never mentions prune), and the
  `console.warn` at `:241` fires only when the path is a *real directory*.
- Root cause: the obsolete-path prune deletes tracked `.claude/skills/**` files
  outright, while every other write path for the same files goes through
  `overwrite_with_backup` — so an update is backed up but a prune is not, and it
  is not reported at all.
- Evidence: live repro, two real installs in `/tmp/ukitprune.V7Es/proj` with
  `HOME` sandboxed.

  Install #1 (`src/api` present):
  ```
  [UKit] Detected packs: core, backend-api
  [UKit] Summary: create=314, update=0, unchanged=0, skip=0 (user files, not overwritten)
  tracked in install.json? [ '.claude/skills/backend-api/SKILL.md' ]
  ```
  Then `.claude/skills/backend-api/SKILL.md` was appended with
  `# TEAM CUSTOMIZATION ROUND 2`, and `src/api` renamed to `src/api-renamed`.

  Install #2 — full stdout+stderr, unfiltered:
  ```
  [UKit] Project: probe-proj
  [UKit] Manifest: ukit-full-platform (v1)
  [UKit] Detected packs: core
  [UKit] Tools selected: Claude Code, OpenAI Codex, Oh My Pi (omp)
  [UKit] Summary: create=0, update=6, unchanged=305, skip=2 (user files, not overwritten)
  [UKit] User layer: seeded=0 kept=27 (/tmp/ukitprune.V7Es/home/.ukit)
  ...
  [UKit] Install completed.
  ```
  ```
  ===== skill after:
  ls: .claude/skills/backend-api/: No such file or directory
  ```
  The same run *did* write `.bak` files for the 6 files it updated
  (`backups/CLAUDE.md.*.bak`, `backups/.claude/skills/delivery/SKILL.md.*.bak`, …) —
  only the pruned file got none.
- Impact: user customizations to a pack-gated skill file, plus the containing
  directory, are destroyed by a normal `ukit install` after an unrelated source
  rename. No `.bak`, no warning, no line in the summary — the run reports
  "Install completed."
- Confidence: CONFIRMED

---

### C92-C-03 — read-only commands (`ukit diff`, `ukit status`, `ukit memory …`) mint a project identity; a run from a subdirectory permanently poisons the alias index

- Severity: high
- Location: `src/context/detectProjectContext.js:22` (`resolveProjectIdentity(projectRoot, { homeDir })` — `mint` defaults to `true`); reached from `src/core/runInstallPipeline.js:354` (dry-run path included) and `src/core/status.js:141`; mint site `src/core/memory/projectIdentity.js:219-241`
- Trigger: any invocation of a command documented as read-only. `ukit diff`
  ("Preview install actions without writing any files",
  `src/cli/index.js:135`), `ukit status`, `ukit memory list/recall`,
  `ukit self-improve`. Worst case: running one of them from a **subdirectory** of
  a repo (`mono/packages/app`, `repo/src`).
- Execution trace: `bin/ukit:43` passes `projectRoot: process.cwd()` with no
  repo-root resolution → `runDiff` → `runInstallPipeline({ dryRun: true })` →
  `detectProjectContext(pathConfig.projectRoot)` (`:354`, outside every
  `if (!dryRun)` guard) → `resolveProjectIdentity(root, {})` → no root / git
  common-dir / alias hit → `mint` branch (`projectIdentity.js:222-241`) →
  `writeJson(regPath, fresh)` creates/updates
  `~/.ukit/storage/projects/registry.json` and calls `indexAliases`, binding the
  **directory basename** as an alias. A later genuine project whose basename or
  `package.json.name` equals that basename hits `findByAlias`
  (`projectIdentity.js:213-216`) and returns `{ projectId: null, ambiguous: true }`
  forever — `indexAliases` never un-ambiguates (`:157`).
- Root cause: `detectProjectContext` always calls the minting resolver;
  the resolver's existing read-only mode (`mint: false`, used by
  `src/core/memory/migrate.js:171`, and mirrored by
  `template_project/.claude/ukit/runtime/memory-policy.mjs:238-244`
  "READ-ONLY by contract … NEVER mints") is never used by the CLI read paths.
- Evidence: live. `ukit diff` in a bare scratch project with `HOME` sandboxed —
  the only filesystem change in the whole tree:
  ```
  --- files created under /tmp/ukitdry.wWMb after 'ukit diff':
  /tmp/ukitdry.wWMb/home/.ukit
  /tmp/ukitdry.wWMb/home/.ukit/storage
  /tmp/ukitdry.wWMb/home/.ukit/storage/projects
  /tmp/ukitdry.wWMb/home/.ukit/storage/projects/registry.json
  ```
  Subdirectory run — `ukit diff` at the repo root, then in `repo/src`:
  ```json
  "prj_4251df51a097e8f2": { "roots": ["/private/tmp/.../repo"],
                            "aliases": ["repo", "acme-app"] },
  "prj_b7e752d7ae4140b3": { "roots": ["/private/tmp/.../repo/src"],
                            "gitCommonDirs": [], "aliases": ["src"] }
  ```
  Full poisoning chain — one `ukit diff` inside `mono/packages/app`, then an
  unrelated real project whose `package.json.name` is `app`:
  ```
  ### read-only 'ukit diff' from monorepo subdir packages/app
  standalone project named "app" -> {"root":".../standalone-app","name":"app","id":null,"aliases":[]}
  ### aliasIndex now:
  { "repo": [...], "acme-app": [...], "src": [...], "app": ["prj_06b4c457ce597887"] }
  ```
  Same mechanism for two checkouts of one repo: the second resolves to
  `{"name":"acme-app","id":null,"aliases":[]}`.
- Impact: (a) a documented no-write command mutates user-global state; (b) a
  single read-only invocation from a subdirectory registers a bogus project and
  claims a generic alias (`src`, `app`, `packages`), after which the real project
  with that name resolves to `projectId: null` — every identity-gated memory
  feature denies for it permanently, with no CLI surface to repair the registry.
- Confidence: CONFIRMED

---

### C92-C-04 — `runInstallPipeline`'s `homeDir` parameter is ignored by the identity write, so a sandboxed caller still mutates the real `$HOME` registry

- Severity: medium
- Location: `src/core/runInstallPipeline.js:330` (`homeDir = os.homedir()` param), `:354` (`detectProjectContext(pathConfig.projectRoot)` — `homeDir` not threaded); `src/context/detectProjectContext.js:14,22` accepts and forwards `{ homeDir }`
- Trigger: any caller that passes an explicit `homeDir` to isolate the user
  layer — the documented purpose of the parameter (`:261-283`,
  `runUserLayerPass` threads it to `buildUserPaths`).
- Execution trace: `runInstallPipeline({ homeDir: sandbox })` →
  `runUserLayerPass` honours `homeDir` and seeds `<sandbox>/.ukit` → but
  `detectProjectContext(pathConfig.projectRoot)` at `:354` is called with one
  argument, so `detectProjectContext`'s `{ homeDir } = {}` default leaves it
  `undefined` → `resolveProjectIdentity(root, { homeDir: undefined })` →
  `registryPathFor(undefined)` → `buildUserPaths({})` →
  `os.homedir()` → mint writes to the **real** home registry.
- Root cause: the `homeDir` parameter is threaded to the user-layer pass but not
  to the identity resolution on the same code path.
- Evidence: live, `/tmp/probe-identity.mjs` calling
  `runInstallPipeline({ dryRun: true, homeDir: '<paramhome>' })` with
  `HOME=<envhome>`:
  ```
  env HOME      = /tmp/ukithome.gJYW/envhome
  os.homedir()  = /tmp/ukithome.gJYW/envhome
  homeDir param = /tmp/ukithome.gJYW/paramhome
  /tmp/ukithome.gJYW/envhome/.ukit/storage/projects/registry.json exists=true
  /tmp/ukithome.gJYW/paramhome/.ukit/storage/projects/registry.json exists=false
  ```
- Impact: `homeDir` isolation is incomplete — tests, fixtures and any
  programmatic embedder that sandboxes the user layer still write project
  entries and alias bindings into the developer's real
  `~/.ukit/storage/projects/registry.json`, which is exactly the state
  C92-C-03 shows to be unrepairable once an alias is claimed.
- Confidence: CONFIRMED

---

### C92-C-05 — `~/.claude/settings.json` is rewritten non-atomically during every install

- Severity: medium
- Location: `src/core/repairBrokenHooks.js:201-202`; candidate list `:172-176`; caller `src/core/runInstallPipeline.js:444`
- Trigger: any `ukit install` / `ukit update` in any project where at least one
  registered hook matches `hasBrokenHookShape` — the write targets the
  **user-global** `~/.claude/settings.json` as well as the two project files.
- Execution trace: `runInstallPipeline:444` → `repairBrokenHooks` →
  `stripBrokenHooks` finds ≥1 removal → `fs.writeFile(backupPathFor(...))`
  then `fs.writeFile(settingsPath, JSON.stringify(settings, null, 2))`
  (`:201-202`). This is a truncate-then-write, not a temp-file rename: a
  concurrent reader (Claude Code re-reads `settings.json` on change) can observe
  a zero-length or half-written file, and any process death in that window —
  including the `bin/ukit:25-28` watchdog calling `process.exit(1)` at the CLI
  deadline — leaves the file truncated on disk.
- Root cause: this module writes with bare `fs.writeFile` while the rest of the
  install pipeline uses `writeFileAtomic` from `src/core/fileOps.js` (e.g.
  `src/core/ensureGitignore.js:3,151`); `repairBrokenHooks.js:1-3` does not
  import it at all.
- Evidence: `src/core/repairBrokenHooks.js:200-202`
  ```js
  // Keep a restore point before touching a file the user did not ask us to edit.
  await fs.writeFile(backupPathFor(settingsPath), raw, 'utf8');
  await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  ```
  vs `src/core/ensureGitignore.js:151` `await writeFileAtomic(gitignorePath, next);`.
  This repo carries the artefact of a past repair run
  (`.claude/settings.json.ukit-backup`), so the branch is live in practice.
- Impact: a torn `~/.claude/settings.json` is global, not project-scoped — every
  Claude Code session on the machine loses its permissions and hook
  registrations until the user notices and restores `*.ukit-backup` by hand.
- Confidence: HIGH

---

## Deduped (already owned by C91 tasks — not re-reported)

- Corrupt `install.json` → unguarded `readJsonIfExists` throw at
  `runInstallPipeline.js:336` — W2-C2 / TASK-C91-012.
- `update.js` `INSTALLED_MARKERS` treating any Claude Code repo as installed —
  W2-C1 / TASK-C91-012.
- `diffPlan` EACCES-as-absent → `create` → backup-less overwrite, and the `wx`
  variant — W2-C4 / W2-C6 / TASK-C91-024.
- `applyPlan` post-write `chmod` aborting a mid-install — W2-C8 / TASK-C91-024.
- `triageBug.js:16-17` `a.filePath.startsWith(...)` on a corrupt `files.json`
  row — crashes earlier inside `queryIndex.js:70` (W3-QI1).

## Checked and cleared (no finding)

- `src/cli/index.js` routing / exit codes: unknown command, `--tools` with a
  missing value, `--version`, `status` without a runtime all exit 1/0 correctly
  (verified live). `parseToolsArg`'s `index += 1` + `continue` does not skip a
  value (the `for` update expression makes it +2, which is correct).
- `src/cli/deadline.js`: `update` gets the 10-minute budget, all other commands
  120 s; `UKIT_CLI_DEADLINE_MS` rejects `0`/`NaN` correctly.
- `src/core/status.js`: robust against a corrupt `config.json`,
  `package.json` and `compact-history.json` (all three probed live — full report
  still renders).
- `src/core/buildPlan.js`: the `path.dirname` widening of `excludedSourceDirs`
  (`:165`) cannot reach `template_project/` itself — every root-level
  `sourceTemplate` (`.gitignore`, `AGENTS.md`, `CLAUDE.md`,
  `PROJECT_IMPORTANT.md`) is `packs: [core]` and `core` is unconditional
  (`detectStack.js:197`). The unbounded `Promise.all` file reads are 420 files
  against `ulimit -n` 1048576 — no EMFILE.
- `src/core/repairBrokenHooks.js` detection: probed `hasBrokenHookShape` against
  every script resolved from this repo's real user/project/local settings —
  zero false positives; the shipped hooks keep `hookEventName` 23 chars from
  `hookSpecificOutput` (window is 400).
- `manifests/platform.user.yaml`: every item is `mergeStrategy: skip`, so the
  user-layer pass cannot overwrite user files.
- `src/context/detectProviders.js`, `src/core/{paths,userPaths,runtimePaths}.js`,
  `src/core/packageManager.js`: no reachable defect found.
- `src/bug/triageBug.js`: `relatedArtifacts?.analogsMap.get(...)` (`:52`) is
  safe — `buildRelatedTestLookups` always returns both maps and `readArtifact`
  degrades corrupt artifacts to `{ items: [] }` (`relatedTests.js:219-222`).
  `ukit index triage` with no index at all exits cleanly (verified live).
- `.claude/**` vs `template_project/.claude/**` divergence: the 6 differing
  files all have the **template** side ahead (W2-D01, W2-D02, W2-D07,
  BUG-C90-04, BUG-C90-01 fixes present in `template_project/`, absent in the
  locally-installed `.claude/`). That is a stale local install, not a missing
  source-side fix — no twin bug to report.

## Coverage

Full for every file listed in the group-C scope.
