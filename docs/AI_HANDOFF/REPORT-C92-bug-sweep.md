# REPORT-C92 — full-project bug sweep (read-only)

Scope: whole-project sweep of the surface left unaudited by REPORT-C90 and
REPORT-C91-addendum. Eight parallel audit groups, each read-only.

- **Found: 33 bugs** — 3 critical, 17 high, 13 medium.
- Per group: A(routing) 1 · B(index build) 3 · C(CLI/install/context) 5 ·
  D(index helper scripts) 3 · E(agentRuntime) 3 · F(codeintel) 11 · G(cli/commands) 2 ·
  H(compact/learning/render/diagnostics) 5.
- Every entry is CONFIRMED by a real run unless its Confidence line says otherwise
  (one HIGH: C92-C-05; one split verdict: C92-H-03).
- **No source, test, or config file was modified by this sweep.** All harnesses live
  under `/tmp/c92{a..h}/`. Deliverables are this report, the eight
  `inventory/C92-audit-*.md` evidence files, and `tasks/TASK-C92-001..013.md`.
- Per-bug evidence in full (harness sources, unedited stdout, twin diffs) is in
  `docs/AI_HANDOFF/inventory/C92-audit-{A..H}-*.md`.

Ordered severity-first.

---

## CRITICAL

### C92-E-01 — `killGroup` signals the ukit CLI's own process group when `op.pgid` is still null

- **Severity**: critical
- **Location**: `src/core/agentRuntime/supervisor.js:344` (guard `:337-342`, field init `:578`, assignment `:644`, default impl `:79`)
- **Trigger**: any cancel/timeout/close reaching `killGroup(op, sig)` before
  `op.pgid = proc.pid` has run — the pre-spawn `queued`/`starting` window, or after a
  spawn failure left the op non-terminal (C92-E-02 makes this deterministic). Reached
  in production via `supervisor.cancel()` → `performCancel()` and via
  `supervisor.close()` (`shadowRun.js:697` calls `close()` in `runLivePlan`'s `finally`).
- **Execution trace**: `cancel(opId)` (`:707`) → `performCancel` → `killGroup(op, SIGTERM)`
  (`:344`) → `op.pgid` is `null` → `-op.pgid` is `-0`, coerced by Node to `0` →
  `killImpl(signal, 0)` → `defaultKillImpl = (signal, target) => process.kill(target, signal)`
  (`:79`) → `process.kill(0, 'SIGTERM')` → POSIX `kill(0, sig)` signals **every process in
  the caller's own process group**. The `catch` at `:345` swallows nothing: the call succeeds.
- **Root cause**: `killGroup` negates `op.pgid` without checking a pgid was ever assigned,
  and `-null` is a valid `process.kill` target (`0`) rather than an error. The same file
  handles the null case correctly 12 lines earlier (`:332 const pid = op.proc?.pid ?? op.pgid;`).
- **Evidence**: `/tmp/c92e/h1.mjs` — `cancel()` during the pre-spawn window with an
  injected recording `killImpl`:
  `killCalls after cancel: [{"signal":"SIGTERM","target":0,"targetIsZero":true}]`;
  `-op.pgid` with `pgid=null` → `-0`, `Object.is(-null,-0): true`.
  `/tmp/c92e/h2.mjs` proves delivery (run inside a `detached: true` child so the signal
  could not reach the audit shell): `CHILD: received SIGTERM from process.kill(-0)`.
  `/tmp/c92e/h5.mjs` isolates the null case: `-undefined` → `NaN` → throws
  `ERR_INVALID_ARG_TYPE` (caught); only `-null` is lethal.
- **Impact**: a cancel or `supervisor.close()` in the pre-spawn window sends SIGTERM (and
  SIGKILL, from `close()` at `:763`) to the ukit CLI's entire process group — the CLI and,
  on an interactive invocation, the shell pipeline it belongs to. The child that was meant
  to be killed is not signalled at all, so the cancel is a no-op while an unrelated set of
  processes dies. Direct inversion of the module's stated ownership invariant
  ("owned children only", `adapters.js:351-356`).
- **Confidence**: CONFIRMED

### C92-G-01 — adapter deselect prune deletes UNTRACKED user files: the tracked-path guard is computed then discarded

- **Severity**: critical
- **Location**: `src/cli/commands/install.js:215` (removal loop) vs `:177-180` (the guard it ignores)
- **Trigger**: interactive TTY. Project installed with the codex adapter; user owns
  `.codex/settings.local.json` (manifest `mergeStrategy: skip`, so UKit never writes it and
  it is never tracked in `install.json`). User runs `ukit install --tools=claude` (or
  `--tools=omp`) and answers `y` to "OpenAI Codex is deselected … Remove now?".
- **Execution trace**: `bin/ukit` → `runCli` → `runInstall` (`:270`) →
  `pruneDeselectedAdapters` → `loadTrackedManagedPathSet` (`:73`) reads `install.json` →
  per-adapter filter at `:177-180` narrows the adapter's paths to those covered by
  `install.json` → prompt at `:204` → on `y` the removal loop at **`:215` iterates
  `adapter.managedPaths`, not `existingManagedPaths`** → `removeFileOrLinkOnly` (`:217`) →
  `fs.unlink` (`src/core/fileOps.js:324`) on every managed path that exists, tracked or not.
- **Root cause**: the removal loop iterates the adapter's full static `managedPaths` list
  instead of the tracked-path-filtered `existingManagedPaths` computed immediately above, so
  the "only touch what UKit installed" guard has no effect on what is deleted.
  `removeFileOrLinkOnly` unlinks regular files, not just symlinks (`fileOps.js:318-329`
  refuses only real directories).
- **Evidence**: real run against throwaway fixture `/tmp/c92g/proj3` (`install.json` tracking
  only `.codex/settings.json` + `.codex/README.md`, stubbed TTY answering `y`):
  ```
  [UKit] Removed 3 OpenAI Codex path(s).
  settings.local.json still there? false
  backups dir? false
  ```
  A second fixture (omp deselected, only `.omp/agents/bug-debugger.md` tracked) deleted
  hand-written `.omp/RULES.md` and `.omp/config.yml` the same way.
- **Impact**: user-owned files at adapter-managed paths are permanently deleted with no
  `.bak` and no backup dir. `.codex/settings.local.json` is the sharpest case: the manifest
  marks it `mergeStrategy: skip` (`manifests/platform.full.yaml:2227`) and
  `ensureGitignore.js:24` git-ignores it — UKit itself classifies it as local, user-owned and
  unrecoverable — yet the deselect prune unlinks it. The same loop deletes any
  `applyPlan`-skipped path (`applyPlan.js:105`, `:194` warn "possible user content. Remove it
  manually if intended.") because skipped writes never enter `install.json`.
- **Confidence**: CONFIRMED

### C92-H-01 — explicit `compact.tokenThreshold` is never clamped to the negotiated cap, so both compact advisories sit ABOVE the hard cap on every default install

- **Severity**: critical
- **Location**: `src/core/compact/threshold.js:465,469-477`
- **Trigger**: any install using the shipped `.ukit/storage/config.json`
  (`compact.tokenThreshold: 150000`, `hardCapTokens: 500000`) on a project where
  `context-capacity` has negotiated a verified Claude model — the default state of every install.
- **Execution trace**: `context-capacity.mjs` publishes the capacity record →
  `buildCompactThresholds` (`:460`) → `readNegotiatedCapacity` (`:450`) →
  `resolveContextCapTokens` returns `capTokens = capacityTokens * 0.5` →
  `hardCapTokens = min(500000, negotiated.capTokens)` collapses to 100 000, but
  `softThreshold` takes the **explicit** branch at `:474` and stays at 150 000, and
  `hardThreshold = round(soft * 1.6)` = 240 000. `resolveCompactPhase` compares the estimate
  against those two numbers only, so it still answers `monitor` at 100 000 tokens. Meanwhile
  `template_project/.claude/hooks/context-hardcap-gate.sh:291,409,423` compares
  `state.estimatedTotalTokens >= thresholds.hardCapTokens` and hard-blocks `Edit`/`Write`/`Bash`
  from 100 000 on.
- **Root cause**: the explicit-operator branch at `:474-476` honours `compact.tokenThreshold`
  verbatim instead of also clamping it under the negotiated `hardCapTokens`, and the shipped
  config always sets that key — so the protective derived branch is dead code on every
  default install. The runtime twin
  `template_project/.claude/ukit/runtime/compact-threshold.mjs:500-506` carries the same code
  plus a comment naming exactly this failure ("150k of advisory over a negotiated 100k cap
  would simply never fire").
- **Evidence**: `/tmp/c92h/t1.mjs` (shipped `compact` block + capacity record for
  `claude-sonnet-4-5-20250929`):
  ```
  thresholds = {"softThreshold":150000,"hardThreshold":240000,"hardCapTokens":100000,...}
  soft > cap?  150000 > 100000 => true
  hard > cap?  240000 > 100000 => true
  est=100000 atOrOverCap=true phase= monitor
  est=149999 atOrOverCap=true phase= monitor
  ```
- **Impact**: the entire soft/hard compaction advisory is unreachable on a default install.
  The session crosses the absolute ceiling while UKit still reports `monitor`, so the first
  signal the user gets is `context-hardcap-gate.sh` refusing every `Edit`/`Write`/`Bash` — and
  the gate's own message ("those were apparently not followed") blames advisories that were
  never emitted. The session is unrecoverable without a manual compact, and 50 000 tokens of
  work happen past the point where compaction should have been advised. This is the
  over-compaction/quality failure `PROJECT_IMPORTANT.md §2.1` ranks above token savings.
- **Confidence**: CONFIRMED

---

## HIGH

### C92-A-01 — route state persistence drops `riskFloor`, so a cached route silently downgrades fix-loop verification from `escalate` to `runnable`

- **Severity**: high
- **Location**: `template_project/.claude/ukit/index/route-task.mjs:5400-5501` (`compactRouteSummary`),
  reached via `:5321` (`compactRouteState`), consumed at `:1306` and
  `template_project/.claude/ukit/index/fix-loop-escalation.mjs:167,204`
- **Trigger**: any route whose resolver emits `riskFloor.floor === 'high-risk'` (security-sensitive
  or shared-impact target) that is re-emitted from persisted state — the route-cache rescue path
  (`main()` `:1260`) or the reusable-state fast path (`:1233`) — while
  `historySignals.fixLoopCount >= debugLoopThreshold`. Also triggered **unconditionally on the
  Codex/omp engines**, which only ever have the helper writer.
- **Execution trace**: `main()` `:1348-1403` → `finalizeTaskRoute()` `:2097` → `buildRouteSummary()`
  `:3610` emits `routeSummary.riskFloor = {floor:'high-risk', codes:[…]}` (`:3805`) →
  `compactRouteState()` `:5321` → `compactRouteSummary()` `:5400` writes
  `.claude/ukit/skill-router-state.json` and (via `compactRouteCacheState` `:5325` →
  `writeRecentCacheEntry` `:1395`) `.claude/ukit/route-cache.json` **with `riskFloor` absent from
  the whitelist** → next prompt, same `requestKey`: `readRecentCacheEntry` `:1220` →
  `reuseSharedRouteState` `:1224` → `cachedRouteState` `:1260` → `rescuedRouteSummary` spread
  `:1261-1270` (no `riskFloor`) → `isFixLoopEscalationDue` `:1297` true → `applyFixLoopEscalation`
  `:1306` → `resolveEscalationVerificationDepth` (`fix-loop-escalation.mjs:167`) receives
  `riskFloor: null` → `normalizeRisk` (`cross-check-matrix.mjs:159`) returns `'low'` →
  `CROSS_CHECK_MATRIX` (`:68-76`) has no `risk:'high'` row to hit → residual depth `'runnable'`
  instead of `'escalate'`; in the same call `buildFixLoopStatePacket` (`:204`) emits `riskSignals: []`.
- **Root cause**: `compactRouteSummary` whitelists route-state fields and omits the six
  shared-resolver fields (`riskFloor`, `fastPath`, `rigor`, `resumable`, `escalationTriggers`,
  `decisionShadow`), while the hook twin
  `template_project/.claude/hooks/skill-router.sh:2892-2899` persists all six and documents them
  as "identical to what route-task.mjs / taskRouting.js routeSummary emits on the helper path".
- **Evidence**: `/tmp/c92a/prove1.mjs`, importing the real shipped modules:
  ```
  keys dropped by route-task.mjs compactRouteSummary:
    [ 'riskFloor', 'fastPath', 'rigor', 'resumable', 'escalationTriggers', 'decisionShadow' ]
  live  -> escalatedVerificationDepth = escalate
  cached-> escalatedVerificationDepth = runnable
  live  -> statePacket.riskSignals = ["security-sensitive","shared-impact"]
  cached-> statePacket.riskSignals = []
  ```
  Why the parity suite is blind: `tests/audit/mirrorPayload.test.js:175-176` compacts **both**
  sides through the same lossy `compactRouteSummary`, so a symmetric drop stays invisible. No test
  in `tests/` asserts `riskFloor` survives route-state persistence.
- **Impact**: a high-risk route re-emitted from cache runs fix-loop escalation at `runnable`
  depth instead of `escalate` — the deeper verification the risk floor exists to force is
  skipped — and the `unic-decision` batch for the escalation decision is asked with
  `riskSignals: []`, i.e. the model is told the task carries no risk codes at all. A fail-open on
  a gate designed to fail closed. It also produces a real cross-engine split: on Claude Code the
  hook writes the six fields; on Codex and omp only `route-task.mjs` writes route state, so
  `riskFloor` is never present and the downgrade applies to every high-risk route, not just
  cached ones.
- **Confidence**: CONFIRMED
  (Scope note from the auditor: the other five dropped fields share the root cause but have no
  located consumer reading them back off persisted state, so their loss is state-shape/telemetry
  divergence. `riskEscalation` *is* whitelisted and merges monotonically (`:4679-4687`), and
  `execution.rigor` survives via `compactResolvedRoute` (`route-resolver.mjs:879-894`) — which is
  why the run above isolates the depth change to `riskFloor` alone.)

### C92-B-01 — index build lock is one-sided: unlocked `buildCodeIndex` callers interleave `writeArtifact` renames and publish a torn artifact set

- **Severity**: high
- **Location**: `template_project/.claude/ukit/index/refresh-index.mjs:23,56`;
  `build-index.mjs:7`; `src/cli/commands/indexTools.js:45,409`; `src/cli/commands/install.js:397`;
  `scripts/index/{build,refresh,query}-index.mjs`. Lock they bypass:
  `template_project/.claude/ukit/index/lib/index-core.mjs:4543-4610` (`ensureIndexFresh`).
  Missing src-side twin: `src/index/buildIndex.js` has no `ensureIndexFresh` anywhere in `src/`
  or `scripts/`.
- **Trigger**: any two index producers overlapping in time on the same repo — e.g. the managed
  git hook (`src/index/gitHooks.js:70-79` installs `post-commit`/`post-merge`/`post-checkout`
  running `node .claude/ukit/index/refresh-index.mjs`) firing while a Claude Code hook or CLI
  runs `query-index.mjs` / `resolve-context.mjs` against a stale index. `git commit` plus any
  agent index query in the same second is enough.
- **Execution trace**: `refresh-index.mjs:56` → `buildCodeIndex({rootDir})` **without** taking
  `.cache/index/index-build.lock` → concurrently `query-index.mjs:114` →
  `indexCore.ensureIndexFresh` → `withFileLock('<indexDir>/index-build.lock')` → `buildCodeIndex`
  → both processes enumerate the repo and both reach the publish block
  (`src/index/buildIndex.js:414-501`), each calling `writeArtifact` (`:2244-2260`) → per-file
  `tmp+rename` is atomic but there is no cross-artifact transaction, and each build only rewrites
  the artifacts it did not reuse (`if (!canReuseX)`) → the renames interleave → `.cache/index/`
  holds `files.json` from build A and `relations.json`/`meta.json` from build B, with
  `meta.artifactItemCounts` describing neither.
- **Root cause**: the cross-process `index-build.lock` exists only inside `ensureIndexFresh` in
  the installed mirror, so every other `buildCodeIndex` entry point — including the
  git-hook-driven `refresh-index.mjs` and the entire `src/index` side — writes the shared
  artifact directory unserialized. `index-core.mjs:4543-4553` documents precisely this failure,
  then guards only its own callers.
- **Evidence**: lock-acquisition asymmetry, 1 ms-poll watcher on
  `.cache/index/index-build.lock.lock` in a scratch repo:
  ```
  --- run A: refresh-index.mjs --force ---   lock-observed=false
  --- run B: query-index.mjs (stale index) --- lock-observed=true
  ```
  Torn artifact set reproduced in 2 of 3 rounds (A = style-only change so it reuses
  `files/symbols/calls`; B = new `.js` file so it rewrites them — asymmetric write sets expose
  the tear):
  ```
  round=2 distinct-generatedAt=2 meta-vs-actual-mismatch=[files.json]
    meta.counts : {"files.json":3001,...}
    actual      : {"files.json":3002,...}
    generatedAt : files/symbols/imports/calls @…01.126Z, relations/meta/analogs @…01.580Z
  ```
- **Impact**: `.cache/index/` can be left internally inconsistent — `meta.artifactItemCounts`
  disagrees with the artifacts it describes, and artifacts from different enumerations coexist.
  Readers (`query-index.mjs`, `resolve-context.mjs`, `triage.mjs`, `impact-context.mjs`,
  `verify-context.mjs`, `route-task.mjs`) trust this set with no validation, so symbol/relation
  lookups resolve against a file list from a different commit: stale or missing hits with no
  warning, on exactly the artifact the index-first workflow in `CLAUDE.md` depends on. Also
  wastes a full repo enumeration per collision.
- **Confidence**: CONFIRMED

### C92-B-03 — staleness gate ignores `INDEX_SCHEMA_VERSION`: an old-schema index is served as fresh and `outline:` silently disappears

- **Severity**: high
- **Location**: `src/index/buildIndex.js:2860-2892` (`evaluateIndexStaleness`); asymmetric
  consumers `src/index/queryIndex.js:170-173` (`getFileOutline`) vs `:37-142` (`queryCodeIndex`);
  schema constant `src/index/paths.js:18`
- **Trigger**: any `.cache/index/` written by a different `INDEX_SCHEMA_VERSION` that is still
  within `DEFAULT_INDEX_CACHE_MAX_AGE_MS` (24 h) and whose `sourceFingerprint` still matches —
  i.e. upgrade or downgrade `@ngockhoale/ukit`, or switch branches across a schema bump, without
  touching any tracked source file, then run any index query.
- **Execution trace**: `query-index.mjs:114` → `ensureIndexFresh` → `evaluateIndexStaleness`
  compares only `effectiveGeneratedAtMs` vs `maxAgeMs` and the presence of
  `meta.sourceFingerprint`; it never compares `metaArtifact.schemaVersion` to
  `INDEX_SCHEMA_VERSION` → verdict "fresh", no rebuild → `queryCodeIndex` also skips the schema
  check and scores the old-schema artifacts → but `getFileOutline` **does** check and returns
  `Object.freeze([])` → `query-index.mjs:92-94` (`if (outline.length === 0) return;`) suppresses
  the whole block → results print with no `outline:` and no warning.
- **Root cause**: `evaluateIndexStaleness` defines staleness as age + source fingerprint only, so
  a schema-version mismatch — the one condition that makes artifacts structurally unreadable —
  never triggers a rebuild.
- **Evidence**: scratch repo, rewriting `schemaVersion` 8 → 7 in every `.cache/index/*.json`
  and changing nothing else:
  ```
  === fresh index, with outline ===
  1. src/mod7.js (score=6)   outline:  2: export function fn7(x)
  === downgrade every artifact schemaVersion 8 -> 7 ===
  1. src/mod7.js (score=6)   reasons: symbol_token:fn7:fn7, ...
  --- meta schemaVersion after the run --- 7
  ```
  The second run triggered no rebuild (`meta.schemaVersion` still 7 afterwards) and emitted no
  warning; the `outline:` block is simply gone.
- **Impact**: after a UKit upgrade that bumps the schema, index queries keep answering for up to
  24 h from artifacts the reader considers invalid. File ranking still works, so the output looks
  healthy, but the `outline:` payload the index-first loop relies on ("`outline:` jumps to
  `Read(file, offset=<line>)`") is silently empty — agents lose symbol line numbers and fall back
  to reading whole files, with nothing indicating the index needs rebuilding.
- **Confidence**: CONFIRMED

### C92-C-01 — `ukit install` silently deletes every `.gitignore` line after a UKit block whose end marker is missing

- **Severity**: high
- **Location**: `src/core/ensureGitignore.js:82-98` (`locateBlock`), `:115-125` (splice),
  `:151` (write, no backup); caller `src/core/runInstallPipeline.js:438`
- **Trigger**: a project `.gitignore` containing the exact line `# UKit generated (do not edit)`
  with **no** later `# /UKit` line and **no** second start marker — the user deleted the closing
  marker (it reads as a stray comment), a merge-conflict resolution dropped it, or the user moved
  the UKit entries and kept the header. Any subsequent `ukit install` / `ukit update` destroys all
  user rules below the header.
- **Execution trace**: `runInstall` → `runInstallPipeline` (`:438`) → `ensureGitignore(projectRoot)`
  → `locateBlock(lines)` finds `startIdx`; no second `MARKER_START`, so `bound = lines.length`
  (`:87`); the end-marker scan (`:92-94`) leaves `endIdx = -1`, so `:97` returns
  `endIdx: bound - 1` = **last line of the file** → the splice at `:121-125` keeps
  `lines.slice(0, startIdx)` and `lines.slice(block.endIdx + 1)` (empty) and drops everything in
  between → `writeFileAtomic` at `:151` replaces the file in place with no `.bak`.
- **Root cause**: for an unterminated block `locateBlock` widens the excision boundary to EOF, so
  "repair" consumes arbitrary user content that merely sits *after* the header instead of stopping
  at the block UKit actually wrote:
  `return { startIdx, endIdx: terminated ? endIdx : bound - 1, terminated };` (`:96-97`).
- **Evidence**: live repro (`/tmp/probe-gitignore.mjs`, `ensureGitignore` on a scratch dir),
  control matrix over three fixtures:
  ```
  A well-formed block, user rules after : user lines lost = none
  B end marker missing                  : user lines lost = ["coverage/",".env.local","dist/"]
  C end marker above user rules         : user lines lost = none
  ```
  No backup is produced — after the run the project root contains only `[ '.gitignore' ]`.
  The existing suite never exercises this: every unterminated-block fixture in
  `tests/core/ensureGitignore.test.js` (`:284-288`, `:311-315`, `:530-533`) puts the damaged
  marker **last**, with nothing after it, and `:332` only asserts that lines *preceding* the
  marker survive.
- **Impact**: unrecoverable loss of arbitrary user `.gitignore` rules (no `.bak`, no warning;
  `changed` is reported only as a boolean). Losing ignore rules such as `.env.local` /
  `coverage/` means the next `git add .` stages files the project deliberately excluded —
  including secrets.
- **Confidence**: CONFIRMED

### C92-C-02 — pack-gated `.claude/skills/**` files are deleted with no backup and no output when a heuristic pack signal flips off

- **Severity**: high
- **Location**: `src/core/runInstallPipeline.js:23-29` (`AUTO_PRUNE_OBSOLETE_PREFIXES`), `:79-82`
  (`shouldAutoPruneObsoletePath`), `:214-248` (prune loop), `:228` (`removeFileOrLinkOnly`),
  `:231` (`cleanupEmptyParents`), `:238-247` (warn only for real directories), call site `:454-459`
- **Trigger**: an ordinary source refactor that flips a pack heuristic off. The `backend-api` pack
  is keyed on nothing but the existence of `src/api` (`src/stack/detectStack.js:161` → `:176` →
  `:183` → `:199`), so renaming `src/api` → `src/routes` removes the pack. Same class for
  `frontend` (`src/pages`), `postgres` (`prisma/schema.prisma`) and `duraone`.
- **Execution trace**: `runInstall` → `runInstallPipeline` → `buildInstallPlan` with
  `detectedPacks` now lacking `backend-api` → `selectManifestItems` filters out
  `backend-api-pack-skill` → its target is absent from `managedRelativePaths` →
  `pruneObsoleteManagedPaths` (`:454`) walks the previous `install.json` `files` list,
  `shouldAutoPruneObsoletePath('.claude/skills/backend-api/SKILL.md')` is true via the
  `.claude/skills/` prefix (`:81`) → `removeFileOrLinkOnly` unlinks the file (`:228`) →
  `cleanupEmptyParents` removes the now-empty directory (`:231`) → `removedCount` is returned but
  **no caller prints it** (`src/cli/commands/install.js:306-348` never mentions prune), and the
  `console.warn` at `:241` fires only when the path is a *real directory*.
- **Root cause**: the obsolete-path prune deletes tracked `.claude/skills/**` files outright,
  while every other write path for the same files goes through `overwrite_with_backup` — so an
  update is backed up but a prune is not, and it is not reported at all.
- **Evidence**: two real installs in `/tmp/ukitprune.V7Es/proj` with `HOME` sandboxed. Install #1
  (`src/api` present) tracks `.claude/skills/backend-api/SKILL.md`; the file is then customized and
  `src/api` renamed. Install #2, full unfiltered stdout:
  ```
  [UKit] Detected packs: core
  [UKit] Summary: create=0, update=6, unchanged=305, skip=2 (user files, not overwritten)
  [UKit] Install completed.
  ===== skill after:
  ls: .claude/skills/backend-api/: No such file or directory
  ```
  The same run *did* write `.bak` files for the 6 files it updated — only the pruned file got none.
- **Impact**: user customizations to a pack-gated skill file, plus the containing directory, are
  destroyed by a normal `ukit install` after an unrelated source rename. No `.bak`, no warning, no
  line in the summary — the run reports "Install completed."
- **Confidence**: CONFIRMED

### C92-C-03 — read-only commands mint a project identity; a run from a subdirectory permanently poisons the alias index

- **Severity**: high
- **Location**: `src/context/detectProjectContext.js:22` (`resolveProjectIdentity(projectRoot,
  { homeDir })` — `mint` defaults to `true`); reached from `src/core/runInstallPipeline.js:354`
  (dry-run path included) and `src/core/status.js:141`; mint site
  `src/core/memory/projectIdentity.js:219-241`
- **Trigger**: any invocation of a command documented as read-only — `ukit diff` ("Preview install
  actions without writing any files", `src/cli/index.js:135`), `ukit status`,
  `ukit memory list/recall`, `ukit self-improve`. Worst case: running one from a **subdirectory**
  of a repo (`mono/packages/app`, `repo/src`).
- **Execution trace**: `bin/ukit:43` passes `projectRoot: process.cwd()` with no repo-root
  resolution → `runDiff` → `runInstallPipeline({ dryRun: true })` →
  `detectProjectContext(pathConfig.projectRoot)` (`:354`, **outside** every `if (!dryRun)` guard)
  → `resolveProjectIdentity(root, {})` → no root / git common-dir / alias hit → `mint` branch
  (`projectIdentity.js:222-241`) → `writeJson(regPath, fresh)` creates/updates
  `~/.ukit/storage/projects/registry.json` and calls `indexAliases`, binding the **directory
  basename** as an alias. A later genuine project whose basename or `package.json.name` equals
  that basename hits `findByAlias` (`:213-216`) and returns `{ projectId: null, ambiguous: true }`
  forever — `indexAliases` never un-ambiguates (`:157`).
- **Root cause**: `detectProjectContext` always calls the minting resolver; the resolver's
  existing read-only mode (`mint: false`, used by `src/core/memory/migrate.js:171` and mirrored by
  `template_project/.claude/ukit/runtime/memory-policy.mjs:238-244` "READ-ONLY by contract … NEVER
  mints") is never used by the CLI read paths.
- **Evidence**: live, `HOME` sandboxed. `ukit diff` in a bare scratch project — the only
  filesystem change in the whole tree is `home/.ukit/storage/projects/registry.json`.
  Subdirectory run (`ukit diff` at repo root, then in `repo/src`):
  ```json
  "prj_4251df51a097e8f2": { "roots": [".../repo"],     "aliases": ["repo","acme-app"] },
  "prj_b7e752d7ae4140b3": { "roots": [".../repo/src"], "aliases": ["src"] }
  ```
  Full poisoning chain — one `ukit diff` inside `mono/packages/app`, then an unrelated real
  project whose `package.json.name` is `app`:
  ```
  standalone project named "app" -> {"name":"app","id":null,"aliases":[]}
  aliasIndex now: { "repo":[…], "acme-app":[…], "src":[…], "app":["prj_06b4c457ce597887"] }
  ```
  Same mechanism for two checkouts of one repo: the second resolves to `{"id":null}`.
- **Impact**: (a) a documented no-write command mutates user-global state; (b) a single read-only
  invocation from a subdirectory registers a bogus project and claims a generic alias (`src`,
  `app`, `packages`), after which the real project with that name resolves to `projectId: null` —
  every identity-gated memory feature denies for it permanently, with no CLI surface to repair the
  registry.
- **Confidence**: CONFIRMED

### C92-D-03 — `post-edit-verify` diffs against a stale, never-consumed pre-edit backup → false `BLOCKED` (exit 2) and a rollback pointer to two-generations-old content

- **Severity**: high
- **Location**: `template_project/.claude/ukit/index/post-edit-verify.mjs:77-89`
  (`findLatestBackup`), `:181-208`, `:249`; interacts with `pre-edit-backup.mjs:55-56`
- **Trigger**: a file whose `risk.strict` classification oscillates — `pre-edit-backup` skips
  (`reason: 'low-risk'`) for an edit, but the *resulting* file is strict, so `post-edit-verify`
  runs the delta gate and picks up an earlier, still-unconsumed pre-edit entry for the same path.
  Reachable with zero failures on a non-shared-risk file that crosses `largeFileLineThreshold`
  (800) / `largeFileByteThreshold` (200 000) downward then back up; also whenever
  `pre-edit-backup` exits early (its `UKIT_HOOK_DEADLINE_MS` `process.exit(0)` at `:10-13`, or a
  `copyFile`/`appendFile` failure) while the edit itself lands.
- **Execution trace**: PostToolUse `Edit|Write` → `post-edit-verify.mjs main()` →
  `verifyPostEdit` → `findLatestBackup` scans manifests newest-date-first and returns the last
  entry matching `entry.file === relativePath && entry.rollbackPath && !entry.afterHash` (`:83`)
  — the pre-edit entry is **never marked consumed**, so it keeps matching forever →
  `beforeBuffer = await fs.readFile(rollbackPath)` (`:177`) loads content from two generations
  back → `diffLineStats` (`:181-183`) reports the accumulated delta, not this edit's →
  `overChangedLines` (`:185`) → `status = 'blocked'` (`:188`) → stderr + `systemMessage` +
  `process.exit(2)` (`:237-249`).
- **Root cause**: a pre-edit manifest entry is never invalidated after the post-edit pass consumes
  it, so `findLatestBackup` cannot distinguish "the backup for this edit" from "some older backup
  of this path".
- **Evidence**: real run against scratch project `/tmp/c92d/sp` (repo untouched; only
  `CLAUDE_PROJECT_DIR` redirected), file `lib/big.js`, default config
  (`deltaMaxChangedLines=120`, `deltaMaxHunks=3`). Step 1: 900-line file, backup taken
  (`…5c1a-before`). Step 2: edit 1 deletes 200 lines; post-edit passes with
  `{"delta":{"changedLines":200,"hunkCount":1},"status":"ok"}` and does **not** consume the entry.
  Step 3: `pre-edit-backup` correctly skips for edit 2 (700 lines, not strict) — manifest still
  has 2 lines, one blob on disk. Step 4: edit 2 appends 110 lines (→810, now `large-file` ⇒
  strict). True delta is `changedLines=110, hunks=1`, inside budget. Actual:
  ```
  [ukit-safe-patch] BLOCKED: 'lib/big.js' exceeded Safe Patch delta budget
    (changedLines=310/120, hunks=1/3). Review diff or restore from …c6aa6dfb…5c1a-before.
  post-edit exit=2
  ```
  (`310` = 200 from edit 1 + 110 from edit 2, i.e. the diff against the two-generations-old backup.)
- **Impact**: two losses. (1) The gate blocks a legitimate in-budget edit with a fabricated delta
  and exits 2, stalling the tool call. (2) The remediation text names `…5c1a-before` as the restore
  target — that blob predates edit 1, so following the hook's own instruction silently discards
  edit 1's 200-line change. The bogus `delta`/`beforeHash` is also appended to `manifest.jsonl`
  (`:201`) as the audit record for this edit.
- **Confidence**: CONFIRMED

### C92-E-02 — `starting → failed` is not a legal contract edge, so a spawn failure strands the operation non-terminal forever

- **Severity**: high
- **Location**: `src/core/agentRuntime/contract.js` `TRANSITIONS.starting`; consumed at
  `src/core/agentRuntime/supervisor.js:624` and `:304-320`
- **Trigger**: `spawnImpl` throws synchronously inside `start()`. Real production causes, all
  verified by spawning for real in `/tmp/c92e/h6.mjs`: a NUL byte in any `spec.argv` element
  (`ERR_INVALID_ARG_VALUE args[1]`), a NUL in `spec.command`, a NUL in any `spec.env` value, or a
  non-string `spec.cwd`. `shadowRun.js`'s `liveLaunchSpec` forwards `spec.command`, `spec.argv`
  and `spec.env` from the plan artifact without validating them, so plan-supplied data reaches
  `spawnImpl` unchecked.
- **Execution trace**: `start(spec)` → `spawnImpl(...)` throws (`:623`) →
  `await transition(op, 'failed', {error:{code:'spawn_failed',…}})` (`:624`) → `transition()`
  calls `validateTransition('starting','failed',…)` (`:306`) → the legal-edge table has no
  `starting → failed` entry → verdict `{ok:false, code:'invalid_transition'}` → `transition`
  **returns the verdict and returns early at `:307`**, so `op.state` is never updated, no journal
  event is appended, and no state file is written → `start()` returns
  `{ok:false, code:'spawn_failed'}` (`:640`) but leaves the op in `operations` with
  `state:'starting'`, `exited:false` → the next `supervisor.close()` sees
  `!op.exited && !isTerminal(op.state)` (`:761`) and calls `killGroup(op, SIGKILL)` with
  `op.pgid` still `null` → **C92-E-01 fires deterministically**.
- **Root cause**: the frozen transition table omits the `starting → failed` edge (and
  `starting → cancelled`), so the only failure path out of `starting` is silently rejected by the
  very validator the supervisor routes it through — and `transition` treats an invalid edge as a
  return value, not as an error to handle.
- **Evidence**: `/tmp/c92e/h3.mjs` — real supervisor, real journal dir, `spawnImpl` throwing as
  Node itself does for a NUL-bearing argv:
  ```
  validateTransition(starting -> failed): {"ok":false,"code":"invalid_transition"}
  validateTransition(starting -> running): {"ok":true}
  start() -> {"ok":false,"code":"spawn_failed"}
  journal events: [{"seq":1,"type":"operation.transition","payload":{"from":"queued","to":"starting",…}}]
  state file: {"operationId":"op-spawnfail","state":"starting","fencingEpoch":1,…}
  killCalls from close(): [{"signal":"SIGKILL","target":0}]
  ```
- **Impact**: three losses. (1) The failure is never recorded — the journal's last word on the
  operation is `starting`, so replay/diagnostics classify it as an unresolved start window rather
  than a failed spawn, and `recovery.js` later calls it `orphan_possible`/`exited_unconfirmed` for
  a child that never existed. (2) The op is never removed from the live set and never reaches a
  terminal state, so `close()` treats it as a live child. (3) That `close()` path is the
  deterministic trigger for C92-E-01's `process.kill(0, SIGKILL)`. Distinct from TASK-C91-010,
  which covers the *journal-append-failure* gate before spawn (C90-08); this is the contract edge
  on the *spawn-throw* recovery path and is unaffected by that fix.
- **Confidence**: CONFIRMED

### C92-E-03 — the supervisor never persists pid/processStartTime, so restart reconciliation cannot see a live owned child and declares it exited

- **Severity**: high
- **Location**: `src/core/agentRuntime/supervisor.js:313-317`, `:371-375`, `:487` (writers) vs
  `src/core/agentRuntime/recovery.js:219-226`, `:234-248`, `:251-258`, `:262-265` (readers)
- **Trigger**: the owner process dies (crash, SIGKILL, `kill -9` on the CLI) while an operation is
  `running`. Its child was spawned `detached` into its own process group, so it survives. A later
  owner calls `supervisor.reconcile()` (`:716`) → `reconcileOwnedOperations`.
- **Execution trace**: `transition(op,'running')` → `writeOperationState(runtimeDir, op.id,
  {state, fencingEpoch, ownerEpoch})` (`:313-317`) → `eventStore.writeOperationState` writes
  exactly `{operationId, ...state, contractVersion}` and adds nothing
  (`eventStore.js:384-389`), overwriting the file wholesale each time → the on-disk record has no
  `pid`, no `processStartTime`, no `spawned`, no `exitStatus` → owner dies → new owner
  `reconcile()` → `recovery.js` reads the record, `pid` is `undefined` → the liveness fence at
  `:234-248` cannot run, the crash-window branch at `:219-226`
  (`stateRec?.spawned === true || Number.isInteger(stateRec?.pid)`) is false → falls through to
  the tail at `:262-265`, where `effectiveState` is `running` (not `starting`) so `tailCode` is
  `exited_unconfirmed` → the still-running child is reported as gone.
- **Root cause**: every `writeOperationState` call site passes only
  `{state, fencingEpoch, ownerEpoch}`, so the launch metadata `recovery.js` is built to fence on
  is never written to the state cache at all.
- **Evidence**: `/tmp/c92e/h7.mjs` — real supervisor, real `sleep 60` child, then
  `reconcileOwnedOperations` run as a fresh owner with a process table that *does* prove the pid
  alive:
  ```
  start -> {"operationId":"op-live","pid":4130,"state":"running"}
  PERSISTED STATE FILE: {"operationId":"op-live","state":"running","fencingEpoch":1,…}
  has pid field? false
  reconcile -> [{"operationId":"op-live","resolution":"recovery_required","code":"exited_unconfirmed"}]
  child pid 4130 still alive after reconcile: true
  ```
- **Impact**: the documented restart invariants are unenforceable in production.
  `recovery.js`'s `resumed`/`alive_owned` and `live_mismatch` branches and its `exitStatus`
  terminal backfill are dead code — no execution path can reach them, because the fields they key
  on are never written. Concretely: a detached child that is still running and still writing to
  its artifacts is reported as `exited_unconfirmed`, so the new owner both (a) asserts a process
  is gone while it is alive and mutating the workspace, and (b) has no pid with which to reap it —
  the child is orphaned for the rest of its natural life. The `processStartTime` half of the
  ownership fence ("never kill a PID not provably ours") also has no input.
- **Confidence**: CONFIRMED

### C92-F-01 — non-git overlay hash stops at 2000 files; every edit past the cap is invisible and the guard reports fresh

- **Severity**: high
- **Location**: `src/core/codeintel/freshness.js:9` (`NON_GIT_MANIFEST_CAP = 2000`), `:134`
- **Trigger**: a non-git project (or any repo where the `git status` spawn fails or exceeds
  `GIT_TIMEOUT_MS = 3000`) whose `files.json` holds more than 2000 entries. Edit any file whose
  position in `files.json` is ≥ 2000.
- **Execution trace**: `ukit code <any>` → `compileContext` (`compiler.js:151`) → `guardLevel` →
  `computeIdentity` → `computeOverlayEntries`; `headSha === 'nogit'` (or `runGit` returned null) so
  it falls to `overlayEntriesManifest` → `items.slice(0, NON_GIT_MANIFEST_CAP)`
  (`freshness.js:134`) drops every file past index 1999 from `manifestPaths` → those paths never
  reach `statEntry` → `hashEntries` ignores them → `identity` is unchanged → `guardLevel` returns
  `stale: false`, `recommendedLevel: 'L0'` → no refresh is suggested and `retrieve` serves the
  pre-edit index.
- **Root cause**: the overlay hash is computed over a truncated slice of the manifest, so files
  past the cap contribute nothing to repo identity and can never invalidate it.
- **Evidence**: `/tmp/c92f/h1.mjs` against a 2100-file non-git scratch repo:
  ```
  headSha: nogit | overlayEntries counted: 2000
  after editing file #100  -> stale: true  level: L1
  re-snapshot stale: false
  after editing file #2050 -> stale: false level: L0    <== EXPECTED stale:true
  ```
- **Impact**: on any non-git project over 2000 indexed files, the tail of the tree is permanently
  outside freshness. Stale anchors, excerpts and symbol lines are served as current with
  `stale: false`, and the index-first loop has no signal that a refresh is needed. The dirty-set
  escape hatch (`freshness.js:159-164`) only covers this if something wrote `dirty.json` —
  nothing in production does (see C92-F-05).
- **Confidence**: CONFIRMED

### C92-F-02 — `compileContext` clamps the reported repair level to L0, so a stale packet advertises "repair level L0"

- **Severity**: high
- **Location**: `src/core/codeintel/compiler.js:151`, `:165`, `:172`;
  `src/core/codeintel/freshness.js:271-275`, `:296`
- **Trigger**: any staleness at all, most visibly a `configHash` drift (config edit or
  `INDEX_SCHEMA_VERSION` bump) which `repairLevel` classifies as `L4` — a full rebuild.
- **Execution trace**: `ukit code context "<task>"` → `compileContext` →
  `guardLevel(rootDir, { maxLevel: 'L0' })` (`compiler.js:151`) → `guardLevel` computes
  `repairLevel(snapshot, identity)` = `'L4'`, then runs it through `clampLevel('L4','L0')`
  (`freshness.js:296`), whose cap logic (`levelIndex(level) > cap ? maxLevel : level`) rewrites it
  to `'L0'` → `packet.freshness.level = 'L0'` with `stale: true`, and `packet.next_actions` prints
  `repair level L0`.
- **Root cause**: `maxLevel` is used by the caller to mean "this call performs no repair" but
  `clampLevel` interprets it as a ceiling on the *reported* repair level, so the severity of the
  staleness is overwritten with the one value that means "nothing to do".
- **Evidence**: `/tmp/c92f/h2.mjs` (same repo, same staleness, two `maxLevel` values):
  ```
  guardLevel(maxLevel L4): stale=true recommendedLevel=L4
  guardLevel(maxLevel L0): stale=true recommendedLevel=L0   <-- what compiler.js:151 uses
  packet.freshness  = {"level":"L0",…,"stale":true}
  packet.next_actions = ["ukit index refresh — snapshot stale (repair level L0)"]
  ```
- **Impact**: the packet's freshness block is self-contradictory (`level: 'L0'` = fresh,
  `stale: true`) and the one user/agent-facing instruction is wrong: it names L0 for a case that
  needs a full L4 rebuild. `indexTools.js:274` gets this right with `maxLevel: 'L4'`, so the
  correct level is reachable — the compiler path throws it away. The `?? 'L2'` fallback on
  `:172` is dead: `recommendedLevel` is always a string here.
- **Confidence**: CONFIRMED

### C92-F-03 — compiler `readExcerpt` has no path-containment guard; out-of-tree file contents land in the packet

- **Severity**: high
- **Location**: `src/core/codeintel/compiler.js:91-99` (compare `summaries.js:19-28`)
- **Trigger**: any evidence/anchor path containing `../` reaching the read lane — reachable
  whenever the retriever's path gate is down (C92-F-04), i.e. `files.json` missing or
  schema-mismatched while `symbols.json` is current. `ukit code context "<q>"` with routed
  depth ≥ 2, or any `--read`/`opts.read` call.
- **Execution trace**: `compileContext` → `retrieve` → `symbolLane` accepts
  `sym.filePath = '../OUTSIDE_SECRET.txt'` because `fileSet.size === 0` (`retriever.js:126`) →
  anchor + evidence carry that path → `compiler.js:320` `readExcerpt(rootDir, item.path)` →
  `path.join(rootDir, '../OUTSIDE_SECRET.txt')` resolves above the project root →
  `fs.readFile` succeeds → contents attached as `evidence[].excerpt` and printed by
  `packetToText`/`--json`.
- **Root cause**: `readExcerpt` joins an untrusted relative path onto the project root with no
  containment check, while the sibling summary lane in the same feature uses the guarded
  `resolveProjectRelativePath` (`fileOps.js:77-100`, which rejects absolute paths and anything
  whose `path.relative` starts with `..`).
- **Evidence**: the divergence, same lane, same wave —
  `compiler.js:93 const content = await fs.readFile(path.join(rootDir, relPath), 'utf8');` vs
  `summaries.js:21-22 const abs = resolveProjectRelativePath(rootDir, relPath); if (!abs) return null;`.
  `/tmp/c92f/h4.mjs`, secret file placed one level above the scratch project root:
  ```
  retriever anchors  : [{"path":"../OUTSIDE_SECRET.txt","symbol":"gadget","line":1}]
  summaries.js guard : null  <-- refuses (resolveProjectRelativePath)
  compiler evidence excerpt: "TOP-SECRET-CONTENT-LINE-1\nline2\n"  <-- readExcerpt has NO guard
  ```
- **Impact**: file contents from outside the project root are read and embedded in the Context
  Packet, which is printed to stdout and fed to the model as authoritative index evidence. The
  guard exists in this codebase and is simply not applied here.
- **Confidence**: CONFIRMED

### C92-F-04 — a half-stale index empties `fileSet`, silently disabling every lane's path-validation gate, and the retrieval is still reported as successful

- **Severity**: high
- **Location**: `src/core/codeintel/retriever.js:359-366`, `:126`, `:192`, `:225`
- **Trigger**: `files.json` absent or carrying a non-current `schemaVersion` while `symbols.json`
  is current — the ordinary partial/interrupted-refresh and schema-bump states
  (`readArtifact:28-30` returns `null` on a schema mismatch).
- **Execution trace**: `retrieve` → `readArtifact(files)` → `null`; `readArtifact(symbols)` →
  object → the `!filesArtifact && !symbolsArtifact` early return at `:359` does **not** fire →
  `fileItems = []` → `fileSet = new Set([])` → every downstream containment test is written as
  "empty set means no filter": `symbolLane` `if (fileSet.size === 0 || fileSet.has(sym.filePath))`
  (`:126`), `semanticLane` `if (fileSet.size > 0 && !fileSet.has(rel)) continue` (`:192`),
  `vectorLane` same at `:225` → any path any provider emits is accepted verbatim →
  anchors/evidence returned with **no** `omitted` entry naming the missing artifact, so
  `compileContext` and the caller treat the result as a complete, validated retrieval.
- **Root cause**: `fileSet` doubles as both "the indexed universe" and "the path allow-list", and
  an empty universe is interpreted as "allow everything" instead of "gate unavailable". The three
  gates do not even agree with each other (`:126` uses the empty-set bypass; `:192`/`:225` use
  `size > 0`).
- **Evidence**: `/tmp/c92f/h4.mjs` with `files.json` at `schemaVersion: 7` and `symbols.json` at
  `8`: the retriever returned `[{"path":"../OUTSIDE_SECRET.txt",…}]` as an anchor, and `omitted`
  carried only `semantic-lane/unavailable` — nothing about `files.json`.
- **Impact**: (a) the only path-validation gate in the retrieval lane silently turns off in a
  routine partial-index state, which is what makes C92-F-03 reachable; (b) the packet claims a
  healthy retrieval while `files.json` is unusable, so neither the caller nor the model learns the
  index needs a refresh.
- **Confidence**: CONFIRMED

### C92-F-05 — `notifyEdit` drops the `saturated` flag on the next merge, so truncated-away paths are treated as unchanged

- **Severity**: high
- **Location**: `src/core/codeintel/invalidation.js:97-98`
- **Trigger**: one `notifyEdit` batch pushes the dirty set past `DIRTY_MAX_PATHS` (5000) — a
  rebase, branch switch, codegen run or `yarn build` over a large tree — followed by any later
  `notifyEdit`.
- **Execution trace**: `notifyEdit` → `mergeOnce`: `merged.size = 5001` → `saturated = true`,
  `paths = [...merged].sort().slice(0, 5000)` permanently discards the sorted tail → written with
  `saturated: true`. Next `notifyEdit(['src/a000000.js'])` → `mergeOnce` recomputes `saturated`
  from `merged.size` **only**, ignoring `current.saturated` → `5000 > 5000` is false →
  `saturated: false` written while a real edit is still missing from `paths`. Consumer side:
  `freshness.js:89` `readDirtySet` → `{paths, saturated:false}` → `overlayEntriesManifest` sets
  `canReuse = true` (`:145`) → `!dirtyPaths.has('zzz-victim.js')` → reuses the stored pre-edit
  entry (`:151-152`) → `overlayHash` unchanged → `guardLevel` says `stale: false`.
- **Root cause**: `saturated` is recomputed from the current merge size instead of being latched
  (`current.saturated || merged.size > DIRTY_MAX_PATHS`), so the "this set is incomplete" marker is
  cleared while the set is still incomplete. `drainDirty` also resets `saturated` to `false`
  (`:151`) after handing it to the caller, so the marker survives exactly one read.
- **Evidence**: `/tmp/c92f/h8.mjs`:
  ```
  after saturating write: paths=5000 saturated=true  victim present=false
  after next notifyEdit:  paths=5000 saturated=false victim present=false  <== flag LOST
  after a REAL edit to the dropped path -> stale:false level:L0  <== EXPECTED stale:true
  ```
- **Impact**: incremental freshness trusts `dirty.json` as a complete change log, so a path
  silently dropped by saturation is reported unchanged forever — stale content served as fresh with
  no signal.
- **Reachability bound (stated honestly)**: `notifyEdit`/`drainDirty` currently have **no
  production caller** (only `tests/core/invalidation.test.js`, `tests/audit/codeintel.test.js`).
  The *consumer* half is live (`freshness.js:89` on every `ukit code`, `readDirty` in
  `compiler.js:361`), so the bug fires against any `dirty.json` in this state, but today that state
  is produced only by the exported API, not by a wired-up edit hook. The defect is in the shipped
  exported contract; the blast radius is gated on wiring it up.
- **Confidence**: CONFIRMED (mechanism and consequence both reproduced end to end)

### C92-H-02 — a persisted pressure record pins soft/hard thresholds above a later negotiated cap forever

- **Severity**: high
- **Location**: `src/core/compact/threshold.js:671-677`
- **Trigger**: a project whose `compact` config has **no** explicit `tokenThreshold` (the branch
  C92-H-01 says is safe) and whose pressure record was written before the capacity record existed —
  any project installed before H22 capacity negotiation landed, or any session that ran once before
  the model was verified.
- **Execution trace**: `buildCompactPressureState` (`:666`) → `buildCompactThresholds` correctly
  derives `soft = 30 000` from the negotiated 100 000 cap → the block at `:671` sees no explicit
  `config.compact.tokenThreshold` and a non-zero `rawState.softThreshold`, so it **overwrites** the
  freshly derived values with the stale persisted ones →
  `resolveCompactPhase(estimatedTotalTokens, thresholds, rawState)` at `:717` is handed the stale pair.
- **Root cause**: the stickiness branch restores persisted thresholds without re-clamping them
  against the `hardCapTokens` that `buildCompactThresholds` just negotiated.
- **Evidence**: `/tmp/c92h/t2.mjs` — identical estimate, one stale record vs one fresh record:
  ```
  derived now = {"softThreshold":30000,"hardThreshold":48000,"hardCapTokens":100000,…}
  state soft/hard = 150000 240000  phase@est 117000 = monitor
  fresh soft/hard =  30000  48000  phase             = hard
  ```
- **Impact**: at 117 000 estimated tokens the stale-record session reports `monitor` where a fresh
  session reports `hard` — and 117 000 is already past the 100 000 `hardCapTokens` that
  `context-hardcap-gate.sh` enforces. The record is rewritten on every prompt, so the stale pair is
  re-persisted and never self-heals; the only recovery is deleting the pressure record.
- **Confidence**: CONFIRMED

### C92-H-03 — `compactContextBlock` silently drops forced anchors past `hardTokenCap` and still labels the result `forced-anchors`

- **Severity**: high
- **Location**: `src/core/compact/index.js:93-105` (mode set without re-validation) and `:193-200`
  (silent drop)
- **Trigger**: hard-phase threshold compaction where the six anchor lines exceed
  `hardTokenCap = 380` tokens (~1520 chars). `previousLine` and `outputLine` are built from
  free-form session text (`template_project/.claude/hooks/skill-router.sh:1344-1360`
  `buildPreviousContextSnippet` concatenates 2 decisions + 2 activeRules with no length cap;
  `:2818-2832` `compactPreviousContext` caps line count, not length), so two verbose entries alone
  reach that budget.
- **Execution trace**: `threshold.js:940` `resolveThresholdCompactBudget({phase:'hard'})` →
  `:582-586` returns `{maxTokens: 190, maxLines: 8}` → `threshold.js:1017-1029` calls
  `compactContextBlock` with 6 anchors (`thresholdLine`, `routeLine`, `previousLine`, `outputLine`,
  `memoryBridgeLine`, `askBeforeDropLine`) and `maxAnchors: 6` → the `anchor-first` attempt at
  `:76-91` still misses anchors → the final branch at `:93-103` re-runs
  `buildCompactedContextLines` over header+anchors only and assigns
  `validationMode = 'forced-anchors'` **without** calling `findMissingAnchors` on the result →
  inside `buildCompactedContextLines`, `hardTokenCap = Math.max(190, ceil(380)) = 380` (`:164`);
  once `usedTokens` reaches it, `hardTokenCap - usedTokens <= 0` makes `truncateToTokenBudget`
  return an empty string and `:198-200` `break`s out of the loop, dropping every remaining anchor.
- **Root cause**: the forced-anchor path treats "I asked for all anchors" as "all anchors are
  present" — it neither re-validates nor reports the shortfall — while the line-selection loop
  silently terminates on a forced line it cannot fit. The code's own comment at `:186-188` states
  the opposite intent: "dropping a forced anchor would silently break the anchor contract this
  function exists to enforce."
- **Evidence**: `/tmp/c92h/t3.mjs` — the real hard-phase budget (190 tokens / 8 lines) and the real
  six-anchor caller shape:
  ```
  validationMode = forced-anchors lines = 5
  anchors present: 4 / 6
    DROPPED -> - Memory bridge: …
    DROPPED -> - Ask-before-drop: if older decisions, rules, or unresolved …
  askBeforeDrop present? false
  ```
- **Impact**: the last anchors in the list are exactly the guardrails — the memory bridge and
  `askBeforeDropLine` ("confirm with the user before removing them"). Under hard pressure the block
  drops the instruction telling the model to ask before discarding decisions and unresolved
  failures, while reporting `validationMode: 'forced-anchors'`, so every downstream consumer and
  test reads the output as anchor-complete. This is the over-compaction failure
  `PROJECT_IMPORTANT.md §2.1` ranks above token savings, and it fails silently.
- **Confidence**: CONFIRMED for the mechanism (harness above). The real-world trigger is rated
  **HIGH** rather than CONFIRMED: this repo's live `skill-router-state.json` currently carries a
  short `previousContext`, so ~1520 chars of anchors is reachable but not currently present on disk
  here.

### C92-H-04 — one unreadable/corrupt `history.json` makes `skill:audit record` overwrite the entire audit history with a single entry

- **Severity**: high
- **Location**: `src/skill/auditSkill.js:57,66-67` and `:90-101`
- **Trigger**: `yarn skill:audit record <skill> < entry.json` (`package.json:58` →
  `scripts/skill/audit-skill.mjs:45`) when `docs/skill-audits/<skill>/history.json` cannot be
  parsed — a hand edit with a trailing comma, a tail truncated by a process killed mid-write (the
  write at `:67` is a plain non-atomic `fs.writeFile`, not tmp+rename), a top-level object instead
  of an array, or any read error such as `EACCES`.
- **Execution trace**: `recordAuditEntry` (`:45`) → `readHistory` (`:90`) →
  `fs.readFile(...).catch(() => null)` swallows every read error and the `try/JSON.parse` swallows
  every parse error, both returning `[]` → `history.push(record)` (`:66`) on that empty array →
  `fs.writeFile(historyPath, JSON.stringify(history))` (`:67`) replaces the whole file with
  `[record]`.
- **Root cause**: the failure-tolerant reader returns an empty array that is indistinguishable from
  "no history yet", and the writer then persists it as the complete history.
- **Evidence**: `/tmp/c92h/t4.mjs` — 12 recorded audit cycles, a truncated tail, one `record` call:
  ```
  before  entryCount = 12   openRationalizations = 12
  corrupt readHistory entryCount = 0
  after   entryCount = 1  [{"date":"2026-09-28","phase":"RED","complianceRate":null,…}]
  12 prior cycles recoverable from disk? false
  ```
- **Impact**: irreversible data loss of the skill-audit trail — every RED/GREEN cycle, every
  compliance rate, every open rationalization replaced by one fresh row, with no error, no backup
  and no warning. `statusSkillAudit` then reports `entryCount: 1` and zero open rationalizations, so
  the loss reads as a clean slate. The same non-atomic full-file rewrite also loses a concurrent
  writer's entry (the tmp+rename discipline used everywhere else in `src/learning/` and
  `src/diagnostics/` is absent here).
- **Confidence**: CONFIRMED
