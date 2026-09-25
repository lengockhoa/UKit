# SPEC — C79 second-sweep: 22 confirmed execution-path bugs

## 1. Problem and context

Second deep full-codebase sweep (`docs/AI_HANDOFF/inventory/c79-bug-inventory.md`, 4 scouts, deduped
against C78's 24 shipped fixes) confirmed 22 NEW bugs across memory restore, agentRuntime delivery,
index consumers, shipped `.claude`/template mirrors, hooks, and scripts. Bug classes: silent data
loss (C79-01 store wipe, C79-12/13/14 lost updates), in-memory/disk divergence (C79-02/03),
unmirrored C78 fixes (C79-04/05), unlocked state mutations (C79-10/11/12/19), sync-blocking calls
inside deadline-bounded code (C79-07/09/22), parser fragility (C79-16/17), and non-atomic publish
(C79-20). Four stale-test findings ride along (§5 ST rows). Every FR carries file:line + chosen fix.

## 2. Goals

- All 22 bugs fixed, each guarded by a regression test RED on pre-fix code.
- Shipped mirrors (`.claude/` live + `template_project/.claude/` template) receive the same fix as
  any `src/` twin — byte-identical twin pairs stay identical.
- Zero new runtime dependencies; happy-path behavior unchanged.
- The 4 stale tests updated to current contract (additive `generation`, config-version stamp, D8
  merge expectation) so `yarn test` ends green.

## 3. Non-goals

- No schema/version bumps; no new artifact formats; no perf work.
- No re-sweep of modules scouts cleared; no shipping pipeline steps in this cycle's tasks.
- No redesign of the locking layers — reuse `src/core/fileOps.js` `withFileLock` and
  `.claude/ukit/runtime/async-lock.mjs` `withAsyncLock` exactly as their current contracts specify.

## 4. User journeys

- Operator re-runs memory v1→v2 migration on a repo whose records all dedupe → today: the whole v2
  store is WIPED (C79-01); after: no-op restore returns without writing, store byte-identical.
- VM event routed by classifyFn to a running node whose continuation was never registered → today:
  journal append + `unknown_continuation` throw = disk/memory divergence (C79-02); after: escalation
  happens BEFORE journaling, no divergence.
- `ukit update` on a slow network → today: CLI watchdog kills `npm install -g` at 120s leaving an
  orphan npm racing the global package dir (C79-07); after: update gets its own 10-min budget.
- Hook scans `rm -rf /stalled-mount/x` → today: `realpathSync.native` pins the loop, deadline timer
  never fires, gate freezes (C79-09); after: bounded async realpath, verdict falls back fail-closed.
- `ukit install` on a repo whose overlay repo.md contains a fenced `## ` heading → today: render
  throws, install bricks (C79-17); after: fence-aware parse + lenient heading rules.
- Two concurrent `ukit install` runs → today: install.json read-modify-write loses tracked files
  (C79-12); after: serialized under file lock.

## 5. Functional requirements

"guard" = try/catch + stated fallback; "locked" = `withFileLock` (src) / `withAsyncLock` (runtime
twins); "mirror" = apply the identical change to `.claude/...` AND `template_project/.claude/...`
(pairs verified byte-identical at plan time).

- FR-001 (C79-01, `src/core/memory/mutateMemory.js:296-298`): the no-op restore branch must return
  `{ result }` WITHOUT a top-level `records` key so `mutateRecordStore` skips the write (matching its
  own comment). Fully-deduped restore → store doc unchanged, generation unbumped, zero data loss.
- FR-002 (C79-02, `src/core/agentRuntime/vmEngine.js:519`): before `appendEvent`, verify a
  continuation exists for the target node (`inst.continuations[nodeId]`). Missing → escalate via
  `escalateUnclassified(inst, event)` and return `{consumed:false, code:'escalated'}` — the event is
  never journaled, so in-memory and disk cannot diverge.
- FR-003 (C79-03, `src/core/agentRuntime/eventStore.js:168-180`): serialize the
  `loadCursor`→`appendLine` pair per journal file under `withFileLock` (journal path as lock
  target). Lock-wait expiry → `EventStoreError('journal_lock_timeout', operationId)` — new typed
  code, recorded §14. Same-seq-distinct-eventId appends become impossible.
- FR-004 (C79-04, `template_project/.claude/ukit/runtime/token-utils.mjs:479-493` + `.claude` twin):
  wrap the touch-path `writeJson` in try/catch → on failure return `touchedEntry` (in-memory value),
  mirroring `src/core/token/index.js:273-283` (C78 FR-009). Cache-hit path never rejects on
  EACCES/ENOSPC.
- FR-005 (C79-05, `template_project/.claude/ukit/runtime/output-compression.mjs:515-544` + `.claude`
  twin): wrap persistRawOutput mkdir+writeFile → on failure return `{rawSaved:false, rawPath:'',
  rawBytes:0}` so the compression result still reaches the model, mirroring
  `src/core/output/index.js` C78 FR-006.
- FR-006 (C79-06, `src/index/impactContext.js:97-98,149` + `index-core.mjs:4303+` ×2): route every
  artifact `items` read through a `safeItems` filter (object rows only), same contract as C78
  FR-010 `queryIndex.js`. Null/short-circuit rows no longer throw TypeError on `item.filePath`.
- FR-007 (C79-07, `bin/ukit:18-32`): per-subcommand deadline — when `argv[0]==='update'` the watchdog
  default becomes 10 min (aligned to `NPM_INSTALL_TIMEOUT_MS`); `UKIT_CLI_DEADLINE_MS` still wins.
  Timeout message names the subcommand (`timed out during 'ukit update'` vs generic wedge text).
- FR-008 (C79-08, `vmEngine.js:452-463`): scope the continuations-replay catch to `ENOENT` only;
  rethrow EACCES/EMFILE/other so a transient fs fault cannot silently drop every registered
  continuation (which chains into C79-02-class divergence).
- FR-009 (C79-09, `.claude/hooks/block-dangerous.mjs:136-165` + template twin): make `canonicalPath`
  async, replace `realpathSync.native`/`lstatSync` with `fsp.realpath`/`fsp.lstat` raced against the
  hook deadline (`Promise.race` + caller-supplied ms, default hook budget when ctx absent). Stall →
  fall back to the existing lexical path (verdict stays fail-closed). `evaluate`/`runHook` await it.
- FR-010 (C79-10, `template_project/.claude/hooks/auto-prune-bash.sh:143-183` + `.claude` twin):
  replace the inline `withLock` (which calls `fn()` UNLOCKED on non-EEXIST errors and after
  maxWaitMs) with the `async-lock.mjs` `withAsyncLock` + `lockBudgetMs` contract its sibling
  `auto-allow-bash.sh:261-284` already uses: module missing → return (skip write); `!outcome.ok` →
  return. Settings/usage mutation runs only under a held lock.
- FR-011 (C79-11, `template_project/.claude/ukit/index/route-task.mjs:1601-1606,1695-1704,6011-6013`
  + `.claude` twin): (a) guard the hit-count touch so a cache-write failure degrades to no-touch;
  (b) guard `persistSharedRouteState`/`appendRouteAuditEntry`/`writeRecentCacheEntry` — failure
  warns on stderr and `printRouteState` still runs (route output is never lost to a cache fault);
  (c) top-level `await main()` gets `.catch` → stderr `route-task: <msg>` + `process.exitCode=1`.
- FR-012 (C79-12, `src/core/metadata.js:38-97,109-131`): wrap both install.json read-modify-write
  flows (`writeInstallMetadata`, `removeTrackedPathsFromMetadata`) in `withFileLock(installMetaPath,
  ...)`. Lock expiry → console.warn + skip the write (install completes; degradation is explicit,
  never a silent unlocked write). §14 records the choice over throw.
- FR-013 (C79-13, `src/core/memory/memoryFlags.js:65-83`): wrap the
  append→stat→rotate-rewrite sequence in `withFileLock`. Any failure (incl. lock wait expiry) is
  swallowed per the existing "telemetry never breaks" contract — the receipt is dropped, not
  half-written.
- FR-014 (C79-14, `src/core/codeintel/retriever.js:295-308`): make
  `emitRetrieverLaneTelemetry` async (callers already `await` in `retrieve`'s async body — verify
  call site) and run stat→read→truncate→append under `withFileLock`; all failures still swallowed.
- FR-015 (C79-15, `src/index/buildIndex.js:696-752` + `index-core.mjs:671-754` ×2): in
  `resolveChangedHintUpdates`, skip upserts/removals whose relative path contains an
  `EXCLUDED_DIR_NAMES` segment (mirror the `collectGitTrackedFiles:2132` predicate). node_modules/
  .cache hints become safe no-ops instead of phantom index rows + perpetual staleness.
- FR-016 (C79-16, `src/core/codeintel/freshness.js:59-72,174`): invoke
  `git -c core.quotePath=false status --porcelain -z`; rewrite `parsePorcelainPaths` to split NUL
  records, take `line.slice(3)`, and for rename/copy status (`R`,`C` in XY) consume the extra NUL
  field as the ORIG path (first field is the new path under -z). Non-ASCII and renamed paths hash
  correctly → no staleness flapping.
- FR-017 (C79-17, `src/render/instructionRenderer.js:22,31-58,158-165` + LEFTOVER_TOKEN check):
  (a) `parseSections` ignores `## ` lines inside fenced code blocks (``` and ~~~, indented ≥4
  optional); (b) duplicate `## ` heading → `console.warn` + keep FIRST section (no throw);
  (c) unreferenced `## ` section in a USER overlay source → `console.warn` + include section (no
  throw) — the strict zero-reference check still applies to shipped sources `__preamble__`-style
  layout contract is unchanged; (d) leftover `{{var}}` after var substitution → `console.warn`,
  token emitted verbatim (no throw). `renderInstructionsFromDisk` keeps returning
  Map<target,content>.
- FR-018 (C79-18, `src/cli/commands/memory.js:188-200`): promote patch adds `valid_until: null` so
  a promoted project_rule never silently expires from recall (episodes carry ~90d validity;
  `valid_until` is already PATCHABLE_FIELDS-legal).
- FR-019 (C79-19, `src/core/token/index.js:239-306` + token-utils twins): run prompt-cache
  read-merge-write (`readPromptCacheEntry` touch path, `writePromptCacheEntry`,
  `deletePromptCacheEntries`) under `withFileLock` on the cache file (src) / the module's own
  embedded lock twin (token-utils.mjs). Lock-busy → degrade gracefully (skip write for touch path —
  advisory cache; write path propagates typed failure, never unlocked).
- FR-020 (C79-20, `src/core/fileOps.js:140-150` + `resumable-run.mjs:265-273` ×2): on EXDEV, copy the
  tmp to a NEW sibling (`<file>.exdev-<rand>`) and rename THAT onto the target (copy-up lands the
  file in the upper layer → same-layer rename succeeds); only if the second rename also throws
  EXDEV fall back to direct copy (documented). Crash mid-EXDEV never leaves a truncated target.
- FR-021 (C79-21, `.claude/ukit/runtime/async-lock.mjs:298-322` + template twin): reap orphaned
  `*.lock.reclaim-*` quarantine dirs — on each `withAsyncLock` acquire attempt, best-effort sweep of
  sibling dirs matching the reclaim pattern whose mtime is older than staleMs (bounded single
  readdir; sweep failures swallowed).
- FR-022 (C79-22, `scripts/bench/memory-canary.mjs:94`): `spawnSync` gets `timeout` (120_000) +
  `killSignal:'SIGKILL'` (update.js:20-24 documents why SIGKILL, not TERM). Hung corpus child can no
  longer park the canary forever.
- ST-001 (stale test, `tests/core/memoryLoaderStates.test.js`): replace `toEqual` exact-shape
  assertions on loader results with `toMatchObject` + an explicit additive-field check
  (`generation >= 0` where the field is defined) — the `generation` field is a legitimate additive
  contract, not a failure.
- ST-002 (stale test, `tests/core/packageVersion.test.js:31`): `runtimeConfig.version` is stamped at
  install time and legitimately lags package.json between releases — assert semver shape +
  `<= pkg.version` ordering (or equal when just installed), not literal `toBe`.
- ST-003 (stale test, `tests/audit/memory.test.js` D8:361-393): after FR-001 lands, a marker-less
  migration re-run on a fully-merged corpus legitimately returns `migrated: 0` (no-op merge is the
  fix's raison d'être). Update expectation to `>= 0` and keep the sentinel-survival assertions —
  they are the real invariant.
- ST-004 (stale test, `tests/audit/scriptsToolchain.test.js` case 2): no source change needed — the
  10 timer-bounded children already satisfy the bounded-call window; the only real violation is
  C79-22 (FR-022). Re-pin only if the window regex miscounts legitimate `timeout:` options.

## 6. Fullstack scope

### Backend
20 source/mirror/script files listed in §5 + PLAN §2 table.
### Database / schema / migrations
N/A — file-based stores only; no format changes (generation field already shipped).
### API contract
`deliver` keeps `{consumed, code}` shape (new `escalated`-before-journal path); `consumeContinuation`
unchanged; `writeInstallMetadata` signature unchanged; `emitRetrieverLaneTelemetry` becomes async
(internal); `parseSections` no longer throws on fenced/duplicate headings (lenient contract).
### Frontend UI and state
N/A — CLI/library/hook code.
### Integration
Mirror rule: every `.claude/` live copy and `template_project/.claude/` template copy receives the
same edit (pairs currently byte-identical; parity tests enforce).
### Security and permissions
FR-009/010 are fail-closed by construction (stall→lexical fallback; no lock→no write). FR-016 removes
shell-quote misparsing; no new trust surface.
### Performance
Locks are per-file JSONL/JSON sidecars on cold paths (metadata writes, telemetry rotation, cache
touch) — no hot-path cost beyond the fs ops already performed.
### Observability / logging
New warnings use each module's own console.warn/diagnostic voice; route-task catches print
`route-task:`-prefixed stderr. No new log framework.
### Deployment and rollback
No flags. Rollback = revert per-wave commit.

## 7. Data model

No schema changes. Invariants gained: `records.json` survives no-op restore byte-identical;
install.json merges serialize under lock; JSONL sidecars (rollout-receipts, retriever-lanes,
journals) are single-writer under lock; prompt-cache documents converge under lock instead of
last-writer-wins.

## 8. API contract

N/A — no network endpoints (see §6).

## 9. UI behavior

CLI output changes: `ukit update` timeout message now names the subcommand; `ukit install` no
longer aborts on fenced/duplicate overlay headings — warnings print instead; `ukit memory v2
promote` output unchanged.

## 10. Edge cases

- Fully-deduped restore (empty additions) — store must stay byte-identical.
- Selector-less running node routed by classifyFn — must escalate without journaling.
- Two writers appending same seq cross-process — second sees cursor post-lock, rejects out_of_order.
- Stalled filesystem under hook deadline — verdict emitted by lexical fallback, gate exits.
- ENOENT vs EACCES on continuations replay — ENOENT means "none registered"; EACCES must surface.
- Git rename with non-ASCII path under -z — new path field only; orig field consumed.
- `## ` inside ``` fenced block — not a section boundary; duplicate `## ` in overlay — keep first.
- EXDEV on overlayfs — copy-up sibling then same-layer rename.
- Reclaim dir orphaned by process death between rename→rm — reaped on next acquire.
- Hung corpus child — SIGKILL at 120s instead of infinite park.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| memory restore/promote | no-op restore byte-identical; promote valid_until:null; D8+loader stale fixes | tests/core/mutateMemory.test.js, tests/cli/memoryCommand.test.js, tests/audit/memory.test.js, tests/core/memoryLoaderStates.test.js |
| vmEngine/eventStore | continuation-missing escalate pre-journal; concurrent append serialized; EACCES replay rethrows | tests/core/agentRuntime/vmEngine.test.js, tests/core/agentRuntime/eventStore.test.js |
| token-utils mirror | touch EACCES→entry; locked RMW converges | tests/liveness/tokenUtilsLockSpin.test.js, tests/core/tokenPipeline.test.js |
| output-compression mirror | EACCES tee → rawSaved:false, result intact | tests/core/outputCompression.test.js, tests/hooks/outputCompressionHook.test.js |
| impactContext + hints | null item rows skipped; node_modules hint no-op | tests/index/impactContext.test.js, tests/index/indexIncrementalRefresh.test.js, tests/index/indexCoreParity.test.js |
| bin/ukit deadline | update argv → 10-min budget; env override wins | tests/cli/cliDeadline.test.js |
| block-dangerous | realpath stall → lexical fallback verdict, exits before deadline | tests/hooks/blockDangerousModule.test.js |
| auto-prune lock | non-EEXIST/timeout → no unlocked write | tests/hooks/autoPruneLock.test.js (new) + autoPermissionHooks |
| route-task | cache write EACCES → route still printed; crash → exitCode 1 | tests/index/routeTaskAtomicWrites.test.js (+new cases) |
| metadata | concurrent writes serialize, no lost files entries | tests/core/installMetadata.test.js (new) + tests/cli/uninstall.test.js |
| memoryFlags receipts | concurrent append+rotate keep every receipt | tests/core/memoryFlags.test.js |
| retriever telemetry | concurrent rotation under lock, no lost lines | tests/index/retrieverTelemetry.test.js |
| freshness porcelain | -z rename + non-ASCII path parsed | tests/core/freshness.test.js, tests/core/freshnessIncremental.test.js |
| instructionRenderer | fenced `## ` ignored; duplicate warn-keep-first; leftover {{var}} warn | tests/consistency/instructionRender.test.js |
| fileOps EXDEV | EXDEV → copy-up sibling + rename; target never truncated | tests/core/fileOpsExdev.test.js (new) + resumableRun |
| async-lock reaper | orphan reclaim dir removed on next acquire | tests/hooks/asyncLock.test.js |
| canary + stale tests | spawn timeout kills child; packageVersion semver-lag; toolchain case2 | tests/audit/scriptsToolchain.test.js, tests/core/packageVersion.test.js, tests/audit/memory.test.js |

## 12. Acceptance criteria

- [ ] All 22 FRs + 4 ST items implemented; every task's Verification Commands pass.
- [ ] Every bugfix carries RED-before/GREEN-after regression evidence in its Executor Report.
- [ ] Mirror twin pairs remain byte-identical where they were before (or parity tests updated only
      where divergence is intentional — none expected this cycle).
- [ ] Full `yarn test` green at cycle end (wave-boundary regression net), `git status` clean.
- [ ] Previously-failing stale suites (memoryLoaderStates, packageVersion, audit/memory D8,
      scriptsToolchain case 2) pass under current contract.

## 13. Migration / upgrade steps

N/A — guards and locks only; on-disk artifacts (incl. corrupt/leaked `*.reclaim-*` dirs) need no
migration; the reaper cleans leftovers lazily on next lock acquire.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| FR-003 lock-expiry typed code | New `EventStoreError('journal_lock_timeout', opId)` | Typed > raw; no existing code covers lock expiry; consumers already switch on `.code`. |
| FR-009 canonicalPath under stall | Async `fsp.realpath` raced vs deadline → lexical fallback | libuv pool absorbs a stalled kernel call; event loop + timer stay live; verdict stays fail-closed. |
| FR-010 missing async-lock module | Skip mutation entirely (return) | Mirrors auto-allow-bash.sh:271-276 precedent — degraded install costs one prompt, not corruption. |
| FR-011 cache write failure | Warn + still print route state | Router is recommend-only; losing route output over an advisory cache write inverts priorities. |
| FR-012 metadata lock expiry | console.warn + skip write | Throwing aborts install over bookkeeping; unlocked write causes the tracked corruption — explicit degrade is honest and matches receipts contract. |
| FR-014 telemetry under lock | Make emit async, await inside `retrieve` | `retrieve` is already async; sync fsSync was the anomaly. Swallow-all contract unchanged. |
| FR-017 duplicate/unreferenced/`{{var}}` | warn + keep-first / include / verbatim | User overlays must not brick `ukit install`; shipped-source strictness preserved via warnings, not silence. |
| FR-018 promote valid_until | Set `valid_until: null` in promote patch | Project rules are durable policy; inheriting episode TTL silently drops them from recall ~90d later. |
| FR-019 lock scope | Cache file lock around read-merge-write in all three writers | Advisory cache: lock-busy on touch → skip write; on explicit write → typed failure (never unlocked). |
| ST-002 config version | Semver + `<= pkg.version` (install-time stamp may lag) | config.json is stamped at install; literal equality fails on every pre-release bump cycle. |

## 15. Review checklist

- [x] Every FR testable (concrete trigger + expected outcome).
- [x] All layers covered or N/A with reason.
- [x] No vague instructions — every fix names guard/lock/fallback.
- [x] Dependencies: all none — tasks are file-disjoint (verified below).
- [x] Phase 0 sweep: INDEX has only the archived C78 row; no stale task files; git shows only the
      RUN.md cursor + inventory file — nothing else pending.
- [x] Stale-test findings folded into owning tasks (ST-003→TASK-001, ST-004 note→TASK-017).
