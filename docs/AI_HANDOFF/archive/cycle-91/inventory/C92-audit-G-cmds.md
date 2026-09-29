# C92 audit — group G (`src/cli/commands/`)

Scope: `install.js`, `update.js`, `uninstall.js`, `diff.js`, `status.js`,
`indexTools.js`, `indexArgs.js`, `code.js`, `feedback.js`, `metrics.js`,
`playbook.js`, `selfImprove.js`.
Deduped against `REPORT-C90-bug-sweep.md`, `REPORT-C91-bug-sweep-addendum.md`,
`TASK-C91-012`, `TASK-C91-024`, `TASK-C91-020`.

---

### C92-G-01 — adapter deselect prune deletes UNTRACKED user files: the tracked-path guard is computed then discarded
- Severity: critical
- Location: `src/cli/commands/install.js:215` (removal loop) vs `src/cli/commands/install.js:177-180` (guard it ignores)
- Trigger: interactive TTY. Project installed with the codex adapter, user owns
  `.codex/settings.local.json` (manifest `mergeStrategy: skip`, so it is never
  written by UKit and therefore never tracked in `install.json`). User runs
  `ukit install --tools=claude` (or `--tools=omp`) and answers `y` to
  "OpenAI Codex is deselected … Remove now?".
- Execution trace: `bin/ukit` → `runCli` → `runInstall` (`install.js:270`) →
  `pruneDeselectedAdapters` → `loadTrackedManagedPathSet` (:73) reads
  `install.json` → per-adapter filter at :177-180 narrows the adapter's paths to
  the ones covered by `install.json` (`existingManagedPaths`) → prompt at :204 →
  on `y` the removal loop at **:215 iterates `adapter.managedPaths`, not
  `existingManagedPaths`** → `removeFileOrLinkOnly` (:217) →
  `fs.unlink` (`src/core/fileOps.js:324`) on every managed path that exists,
  tracked or not → user file gone, no backup written.
- Root cause: the removal loop iterates the adapter's full static
  `managedPaths` list instead of the tracked-path–filtered `existingManagedPaths`
  computed immediately above, so the "only touch what UKit installed" guard has
  no effect on what is actually deleted.
- Evidence:
  ```js
  // install.js:177-180  — guard computed …
  const existingManagedPaths = (await getExistingManagedPaths(projectRoot, adapter))
    .filter((relativePath) =>
      [...trackedManagedPathSet].some((trackedPath) => isSameOrDescendantPath(trackedPath, relativePath)),
    );
  ...
  // install.js:214-217  — … then ignored
  let removedCount = 0;
  for (const relativePath of adapter.managedPaths) {
    const absolutePath = path.join(projectRoot, relativePath);
    const removed = await removeFileOrLinkOnly(absolutePath);
  ```
  `removeFileOrLinkOnly` unlinks regular files, not just symlinks
  (`src/core/fileOps.js:318-329`: refuses only real directories).

  Real run (throwaway fixture `/tmp/c92g/proj3`, `install.json` tracking only
  `.codex/settings.json` + `.codex/README.md`; `pruneDeselectedAdapters` invoked
  with a stubbed TTY answering `y`):
  ```
  [UKit] Removed 3 OpenAI Codex path(s).
  settings.local.json still there? false
  backups dir? false
  install.json now: { "tool": "ukit", "version": "3.4.1", "files": [] }
  ```
  A second fixture (`/tmp/c92g/proj`, omp deselected, only
  `.omp/agents/bug-debugger.md` tracked) deleted hand-written `.omp/RULES.md`
  and `.omp/config.yml` the same way.
- Impact: user-owned files at adapter-managed paths are permanently deleted with
  no `.bak` and no backup dir. `.codex/settings.local.json` is the sharpest case:
  the manifest marks it `mergeStrategy: skip` (`manifests/platform.full.yaml:2227`)
  and `ensureGitignore.js:24` git-ignores it — i.e. UKit itself classifies it as
  local, user-owned and unrecoverable — yet the deselect prune unlinks it. The
  same loop also deletes any `applyPlan`-skipped path (`applyPlan.js:105`,
  `:194` warn "possible user content. Remove it manually if intended.") because
  skipped writes never enter `install.json`.
- Confidence: CONFIRMED

---

### C92-G-02 — `ukit code`: `--flag=value` form is silently reparsed as a positional, producing a wrong answer with exit 0
- Severity: medium
- Location: `src/cli/commands/code.js:12-25` (`extractFlag`), callers at `:91`, `:113`, `:136-137`, `:157`
- Trigger: `ukit code peek --lines=1-5 src/cli/commands/diff.js`
  (also `ukit code search --limit=2 <q>`, `code context --mode=targeted`,
  `code impact --depth=2`).
- Execution trace: `runCli` → `runCode` → `extractFlag(withoutJson, '--lines')`
  uses `args.indexOf('--lines')`, which never matches the token `--lines=1-5`
  → returns `{value:null, rest:args}` unchanged → `filePath = args[0]` is now the
  **flag token** `'--lines=1-5'` (`:92`) → `compileContext(..., {prompt:'--lines=1-5',
  filesHinted:['--lines=1-5']}, {mode:'peek'})` → a packet about a nonexistent
  path is printed as a normal result and the process exits 0. The file the user
  actually named is never read.
- Root cause: `extractFlag` only recognises the space-separated `--flag value`
  form, so `--flag=value` falls through the flag branch and is consumed as
  positional input (the file path / query text).
- Evidence: real runs in the repo:
  ```
  $ node bin/ukit code peek --lines=1-5 src/cli/commands/diff.js
  ## Context Packet
  task_type: peek
  ## Evidence
  - [L0/index] tests/core/memoryFlags.test.js — bm25 match (score 0.95)
  - [L0/index] tests/cli/uninstall.test.js — bm25 match (score 1.11)
  ...
  EXIT=0
  ```
  (versus `node bin/ukit code peek src/cli/commands/diff.js`, which resolves the
  real file). And for `search`:
  ```
  $ node bin/ukit code search --limit=2 runDiff
  ## Evidence   ← limit stayed at the default 20; query text was "--limit=2 runDiff"
  ```
  The same `extractFlag` already guards the *other* misparse it was written for
  (`code.js:16-20`: "A missing value — or the next flag swallowed as the value —
  used to pass silently"), but the `=` form is unhandled. Sibling parsers in this
  package do accept it: `indexArgs.js:39-42` and `adapters.js:90-92`.
- Impact: the command answers about the flag string instead of the requested
  file/query, with no warning and a success exit code — the caller (human or
  agent) acts on context for a path that does not exist, and `--limit` /
  `--mode` / `--budget` / `--depth` are silently dropped.
- Confidence: CONFIRMED

---

## Dropped

- **Corrupt `install.json` crashes `pruneDeselectedAdapters`** —
  `install.js:75` `readJsonIfExists` is unguarded, so `{invalid` aborts
  `ukit install` before any write. Same class/root cause as W2-C2
  (TASK-C91-012), whose acceptance criterion is "typed error at *every* read
  site". **Deduped, but flagged for the executor:** TASK-C91-012's Target Files
  list only `runInstallPipeline.js:336` and `metadata.js:46` — `install.js:75`
  is a third read site, hit *earlier* than both (during prune, before the
  pipeline), and would be missed by a file-list-driven fix.
- **`update.js` markers / `INSTALLED_MARKERS`** — W2-C1 / TASK-C91-012.
- **`uninstall.js` recursive-rm + `diffPlan` ENOENT split** — TASK-C91-024.
- **`query-index.mjs` flag parse / template await guards** — TASK-C91-020
  (and those files are outside `src/cli/commands/`).
- **Untrack-without-remove (`install.js:225-233`)** — when
  `removeFileOrLinkOnly` returns false the path is dropped from `install.json`
  anyway, and the message ("because it is not a symlink") is wrong for an
  EACCES failure. Dropped: the only reachable non-removable states are real
  directories (which are never tracked, because `applyPlan` skips them) or a
  read-only parent dir; for an untracked path the metadata call is a no-op.
  Thin evidence, no concrete loss.
- **`ukit install` 120s watchdog vs a long index build** —
  `deadline.js:11` + `bin/ukit:26` `process.exit(1)` could fire mid-run on a
  very large repo after the managed files already landed, printing a misleading
  "wedged filesystem". No measurement showing a real repo crossing 120s, and
  `UKIT_CLI_DEADLINE_MS` overrides it. Speculative.
- **`ukit update` total budget (10min watchdog vs 10min `npm install -g` +
  10min child install)** — investigated and rejected: both children run under
  `spawnSync`, which blocks the event loop, and the `clearTimeout` in
  `bin/ukit`'s `finally` runs as a microtask before any expired timer, so the
  watchdog cannot produce a false failure here.
- **`ukit update` does not forward `--tools` to the child `ukit install`**
  (`update.js:41` → `update.js`/`runInstallAfterUpdate` spawns bare
  `ukit install`), so deselected adapters are re-created. Dropped: adapter
  selection is not persisted anywhere (`runInstallPipeline` takes it per
  invocation only), so plain `ukit install` behaves identically — a design gap,
  not a deviation from the code's intent.
- **Declined-prune entries dropped from `install.json`** —
  `metadata.js:79-82` matches `retainedManagedPathSet` by exact path while
  `retainedManagedPaths` carries adapter-level entries. Dropped: no current
  adapter tracks a path *strictly under* one of its `managedPaths`
  (`adapters.js:44-55` enumerates `.omp/agents/*.md` file-by-file precisely to
  avoid this), so there is no reachable mismatch.
- **`--limit` accepting negative values** (`indexTools.js:67-73`,
  `indexArgs.js:48-60`) — `queryCodeIndex` guards `limit <= 0`
  (`src/index/queryIndex.js:42`). Not a bug.
- **`ukit index build --anything` ignores extra args** (`indexTools.js:44-56`) —
  no value is misrouted into a result; cosmetic.
- **`metrics.js` null-deref candidates** (`printSkills` `low.accuracy.toFixed`,
  `printLaneStats` `bucket.avgWeight.toFixed`) — sources guarantee numbers
  (`skillAccuracy.js` only pushes `accuracy !== null`; `laneStats.js:102-103`
  always assigns numerics). Not reachable.
- **`diff.js:50` unguarded `providers[name].supported`** (install.js uses `?.`)
  — `detectProviders` returns a static `{unic:{supported:true}}`. Not reachable.
- **`uninstall.js:43` `path.relative` for out-of-project paths** —
  `src/core/uninstall.js` never returns user-layer (`~/.ukit`) paths, so the
  `../../…` noise `diff.js:41` guards against cannot occur here.
- **`buildDerivedIndexArtifacts` unguarded in `indexTools.js:48`** — the
  function swallows everything internally (`buildIndex.js:1201-1203`).
- **`ukit install` from a subdirectory scaffolds there** (`bin/ukit`
  `projectRoot: process.cwd()`) — cwd-as-project-root is the documented
  contract; no guard was ever intended. Not a bug.

## Coverage

All 12 in-scope files read end to end. `install.js` prune path verified by
execution against throwaway fixtures in `/tmp/c92g/`; `code.js` parsing verified
by real `node bin/ukit code …` runs. No repo file was modified (the only writes
were `/tmp/c92g/**` fixtures and this report).
