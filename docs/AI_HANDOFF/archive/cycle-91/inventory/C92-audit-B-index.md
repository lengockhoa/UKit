# C92 — Read-only bug audit, group B (index build + context resolution)

Scope audited: `template_project/.claude/ukit/index/{build-index,resolve-context,cross-check-matrix,query-index,refresh-index,cache-utils}.mjs`, `src/index/{buildIndex,resolveContext,crossCheckMatrix,queryIndex,importResolution,impactCatalog,relatedTests,paths}.js`, plus the `template_project` ↔ installed `.claude` twins and `template_project/.claude/ukit/index/lib/index-core.mjs` (the hand-maintained mirror of `src/index/*`).

Dedupe baseline: `docs/AI_HANDOFF/REPORT-C90-bug-sweep.md`, `docs/AI_HANDOFF/REPORT-C91-bug-sweep-addendum.md`, `docs/AI_HANDOFF/REPORT-C80-bug-sweep.md`. 8 already-reported issues touching these files were dropped (C80-01 unprotected top-level await class, C80-02 cache-utils, C90-17 git-hook refresh, and the C90/C91 index entries). C91 explicitly records that `buildIndex.mjs`, `resolve-context.mjs` and `cross-check-matrix.mjs` sub-audits "died on model rate limit — those files remain unaudited", so this group is genuinely new ground.

Repro scratch dir (never inside the repo): `/tmp/c92b-scratch-74622`.

---

### C92-B-01 — Index build lock is one-sided: unlocked `buildCodeIndex` callers interleave `writeArtifact` renames and publish a torn artifact set

- Severity: high
- Location: `template_project/.claude/ukit/index/refresh-index.mjs:23` and `:56`; `template_project/.claude/ukit/index/build-index.mjs:7`; `src/cli/commands/indexTools.js:45,409`; `src/cli/commands/install.js:397`; `scripts/index/{build,refresh,query}-index.mjs`. Lock that they bypass: `template_project/.claude/ukit/index/lib/index-core.mjs:4543-4610` (`ensureIndexFresh`). Missing src-side twin: `src/index/buildIndex.js` (no `ensureIndexFresh` anywhere in `src/` or `scripts/`).
- Trigger: any two index producers overlapping in time on the same repo — e.g. the managed git hook (`src/index/gitHooks.js:70-79` installs `post-commit`/`post-merge`/`post-checkout` running `node .claude/ukit/index/refresh-index.mjs`) firing while a Claude Code hook or CLI runs `query-index.mjs` / `resolve-context.mjs` against a stale index. `git commit` plus any agent index query in the same second is enough.
- Execution trace: `refresh-index.mjs:56` → `buildCodeIndex({rootDir})` **without** taking `.cache/index/index-build.lock` → concurrently `query-index.mjs:114` → `indexCore.ensureIndexFresh` → `withFileLock('<indexDir>/index-build.lock')` → `buildCodeIndex` → both processes enumerate the repo and both reach the publish block (`src/index/buildIndex.js:414-501`), each calling `writeArtifact` (`src/index/buildIndex.js:2244-2260`) → per-file `tmp+rename` is atomic but there is no cross-artifact transaction, and each build only rewrites the artifacts it did not reuse (`if (!canReuseX)`) → the renames interleave → `.cache/index/` ends up holding `files.json` from build A and `relations.json`/`meta.json` from build B, with `meta.artifactItemCounts` describing neither.
- Root cause: the cross-process `index-build.lock` exists only inside `ensureIndexFresh` in the installed mirror, so every other `buildCodeIndex` entry point — including the git-hook-driven `refresh-index.mjs` and the entire `src/index` side, which has no `ensureIndexFresh` at all — writes the shared artifact directory unserialized.
- Evidence:

  `index-core.mjs:4543-4553` documents precisely this failure, then only guards its own callers:

  ```
   * Shared freshness gate for all index CLIs/hooks. The stale check + rebuild runs
   * inside a cross-process file lock (withAsyncLock under withFileLock): without
   * it, two processes that both observe a stale index enumerate the repository
   * twice and interleave writeArtifact renames, so a reader starting mid-race can
   * consume files.json from build A and symbols.json from build B.
  ```

  `refresh-index.mjs` never mentions the gate — it imports and calls the builder directly:

  ```js
  // template_project/.claude/ukit/index/refresh-index.mjs:3-5
  import {
    buildCodeIndex,
    inspectIndexStaleness,
  // :23
    const summary = await buildCodeIndex({ rootDir, changedFiles });
  // :56
    const summary = await buildCodeIndex({
  ```

  `build-index.mjs` likewise (5 lines of logic, no gate, no try/catch):

  ```js
  // template_project/.claude/ukit/index/build-index.mjs:5-7
  const args = process.argv.slice(2);
  const rootDir = getRootDir(args);
  const summary = await buildCodeIndex({ rootDir });
  ```

  Lock-acquisition asymmetry, proven with a 1 ms-poll watcher on `.cache/index/index-build.lock.lock` in the scratch repo:

  ```
  --- run A: refresh-index.mjs --force ---
  [ukit:index:refresh] completed
  mode: full
  lock-observed=false
  --- run B: query-index.mjs (stale index) ---
  [ukit:index:query] stale index refreshed (last=2026-09-28T11:10:22.717Z)
  lock-observed=true
  ```

  Torn artifact set reproduced (2 of 3 rounds; process A = style-only change so it reuses `files/symbols/calls`, process B = new `.js` file so it rewrites them — asymmetric write sets are what expose the tear):

  ```
  round=2 distinct-generatedAt=2 meta-vs-actual-mismatch=[files.json]
    meta.counts: {"files.json":3001,"symbols.json":3000,"imports.json":1500,"calls.json":7500,"relations.json":3001}
    actual    : {"files.json":3002,"symbols.json":3000,"imports.json":1500,"calls.json":7500,"relations.json":3001}
    generatedAt: {"files.json":"2026-09-28T11:11:01.126Z","symbols.json":"...01.126Z","imports.json":"...01.126Z","calls.json":"...01.126Z","relations.json":"2026-09-28T11:11:01.580Z","meta.json":"...01.580Z","analogs.json":"...01.580Z","archetypes.json":"...01.126Z"}
  ```

  (round 3 same shape: `meta` `files.json`=3002 vs actual 3003, split across `…03.553Z` / `…04.310Z`.)
- Impact: `.cache/index/` can be left internally inconsistent — `meta.artifactItemCounts` disagrees with the artifacts it describes, and artifacts from different enumerations coexist. Readers (`query-index.mjs`, `resolve-context.mjs`, `triage.mjs`, `impact-context.mjs`, `verify-context.mjs`, `route-task.mjs`) trust this set with no validation, so symbol/relation lookups resolve against a file list from a different commit: stale or missing hits with no warning, on exactly the artifact the index-first workflow in `CLAUDE.md` depends on. It also wastes a full repo enumeration per collision.
- Confidence: CONFIRMED

---

### C92-B-02 — A torn artifact set permanently downgrades every later incremental refresh to a full rebuild

- Severity: medium
- Location: `src/index/buildIndex.js:664-670` (`artifactItemCountsMatch`) gating `tryIncrementalIndexUpdate` (`src/index/buildIndex.js:764-1176`); reached via `template_project/.claude/ukit/index/refresh-index.mjs:23`.
- Trigger: any `.cache/index/` where `meta.artifactItemCounts` no longer equals the real artifact lengths — i.e. the exact state C92-B-01 produces. Then run `refresh-index.mjs --changed <file>`.
- Execution trace: git hook or agent runs `refresh-index.mjs --changed src/mod3.js` → `normalizeChangedFileHints` → `buildCodeIndex({rootDir, changedFiles})` → `tryIncrementalIndexUpdate` → `artifactItemCountsMatch(metaArtifact, artifactItemCounts)` returns `false` because `meta` claims `files.json`=3001 while the file holds 3002 → the incremental path bails and returns `mode: 'full'` → every subsequent hinted refresh re-enumerates the whole repo, and keeps doing so because a full rebuild is the only thing that repairs the count, which the same race can break again.
- Root cause: the incremental gate treats a count mismatch as "index untrustworthy → rebuild everything" but nothing ever reports or logs the corruption, so the repo silently loses incremental refresh.
- Evidence: same scratch repo, same hint shape, only the index state differs:

  ```
  === incremental refresh on the TORN index ===
  [ukit:index:refresh] completed
  mode: full
  changed-files-hint: src/mod3.js
  === now a clean full rebuild, then the same incremental ===
  [ukit:index:refresh] completed
  mode: incremental
  changed-files-hint: src/mod4.js
  ```
- Impact: TASK-023's incremental refresh is silently disabled — every `post-commit`/`post-merge`/`post-checkout` hook pays a full repo enumeration instead of a hinted delta, with no log line saying why. On a large repo that turns a sub-second hook into a multi-second one on every commit, and the only diagnostic is the absence of `mode: incremental`.
- Confidence: CONFIRMED

---

### C92-B-03 — Staleness gate ignores `INDEX_SCHEMA_VERSION`: an old-schema index is served as fresh and `outline:` silently disappears

- Severity: high
- Location: `src/index/buildIndex.js:2860-2892` (`evaluateIndexStaleness`); asymmetric consumers `src/index/queryIndex.js:170-173` (`getFileOutline`) vs `src/index/queryIndex.js:37-142` (`queryCodeIndex`); schema constant `src/index/paths.js:18`.
- Trigger: any `.cache/index/` written by a different `INDEX_SCHEMA_VERSION` that is still within `DEFAULT_INDEX_CACHE_MAX_AGE_MS` (24 h) and whose `sourceFingerprint` still matches — i.e. upgrade or downgrade the `@ngockhoale/ukit` package (or switch branches across a schema bump) without touching any tracked source file, then run any index query.
- Execution trace: `query-index.mjs:114` → `ensureIndexFresh` → `evaluateIndexStaleness` compares only `effectiveGeneratedAtMs` vs `maxAgeMs` and the presence of `meta.sourceFingerprint`; it never compares `metaArtifact.schemaVersion` to `INDEX_SCHEMA_VERSION` → verdict "fresh", no rebuild → `queryCodeIndex` also skips the schema check and happily scores the old-schema artifacts → but `getFileOutline` does check, and returns an empty frozen array → `query-index.mjs:92-94` (`if (outline.length === 0) return;`) suppresses the whole block → results print with no `outline:` and no warning.
- Root cause: `evaluateIndexStaleness` defines staleness as age + source fingerprint only, so a schema-version mismatch — the one condition that makes artifacts structurally unreadable — never triggers a rebuild.
- Evidence:

  The only schema guard in the read path, in `getFileOutline`:

  ```js
  // src/index/queryIndex.js:170-173
  const safeSymbolsArtifact = ensureArtifact(symbolsArtifact);
  if (safeSymbolsArtifact.schemaVersion !== INDEX_SCHEMA_VERSION) {
    return Object.freeze([]);
  }
  ```

  `queryCodeIndex` (`src/index/queryIndex.js:37-142`) has no equivalent check, and `evaluateIndexStaleness` (`src/index/buildIndex.js:2860-2892`) computes `staleWithoutEnumeration` from `effectiveGeneratedAtMs`, `maxAgeMs` and `!metaArtifact?.sourceFingerprint` — `schemaVersion` appears nowhere in it.

  Live run in the scratch repo, rewriting `schemaVersion` 8 → 7 in every `.cache/index/*.json` and changing nothing else:

  ```
  === fresh index, with outline ===
  1. src/mod7.js (score=6)
     outline:
      2: export function fn7(x)
  === downgrade every artifact schemaVersion 8 -> 7 ===
  1. src/mod7.js (score=6)
     reasons: symbol_token:fn7:fn7, ...
  --- meta schemaVersion after the run ---
  7
  ```

  The second run triggered no rebuild (`meta.schemaVersion` is still 7 afterwards) and emitted no warning; the `outline:` block is simply gone.
- Impact: after a UKit upgrade that bumps the schema, index queries keep answering for up to 24 h from artifacts the reader considers invalid — file ranking still works, so the output looks healthy, but the `outline:` payload that `CLAUDE.md`'s index-first loop relies on ("`outline:` jumps to `Read(file, offset=<line>)`") is silently empty. Agents lose symbol line numbers and fall back to reading whole files, with nothing in the output indicating the index needs rebuilding.
- Confidence: CONFIRMED

---

## Investigated and rejected (evidence too thin — not reported as bugs)

- `src/index/resolveContext.js:129` unguarded `for (const absPath of rels[absType] ?? [])` vs the `Array.isArray` guards at :106/:112 — looked like a crash on a non-array `relations` entry, but `normalizeRelations` (`src/index/relatedTests.js:254-263`) coerces every consumed key through `safeArray`. Injected a corrupted `relations.json` in the scratch repo: exit 0, no throw. Dropped.
- `src/index/crossCheckMatrix.js` vs `template_project/.claude/ukit/index/cross-check-matrix.mjs` — `diff` shows only a 5-line header comment differing; logic parity intact.
- `template_project/.claude/ukit/index/cache-utils.mjs:63-87` — the C80-02 fix is present. Dedupe, not a new finding.
- Discovery symlink handling — both `collectFiles` (`src/index/buildIndex.js:1207-1352`) and `collectGitTrackedFiles` (`:2107-2188`) re-check `isDiscoveryPathContained` against `realpath` and track `visitedDirectoryRealPaths`; loops and escapes are handled.
- `INDEX_SCHEMA_VERSION` / `DISCOVERY_SNAPSHOT_VERSION` / `DEFAULT_INDEX_CACHE_MAX_AGE_MS` / `INDEX_ARTIFACTS` in `src/index/paths.js` + `src/index/buildIndex.js` vs `index-core.mjs:118,119,212` — all identical. No constant drift in the mirror.
- All 6 scoped `template_project/.claude/ukit/index/*.mjs` files are byte-identical to their installed `.claude/ukit/index/` twins.
- Unprotected top-level `await buildCodeIndex(...)` in `build-index.mjs:7` and `refresh-index.mjs:23,56` (unhandled rejection → bare stack trace, exit 1) — real, but the same class as C80-01. Noted here rather than counted as new.

## Coverage

Read in full: all 6 scoped `.mjs` files, `src/index/{resolveContext,crossCheckMatrix,importResolution,impactCatalog,relatedTests,paths}.js`, and the `src/index/buildIndex.js` / `src/index/queryIndex.js` regions that matter for the artifact lifecycle (discovery, incremental gate, publish/`writeArtifact`, staleness, query/outline read path).

Not fully read: `src/index/buildIndex.js` ~1355-1959 (language parsers/extractors, `buildTestsMap`, `buildHotspots`, `readBugIndexSnapshot`) and ~2370-2828 (`classifyArchetypes`, `buildRelations`, `buildAnalogs`, `buildResolvedImportMap`, `scoreTestMatch`); `src/index/queryIndex.js` ~280-560 (scoring helpers). These are pure in-memory transforms with no I/O or shared state, so the priority hunt list (races, torn writes, stale cache, traversal) does not apply to them — but they were not line-audited.
