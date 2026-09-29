# C79 Bug Inventory — Second Sweep

4 parallel scouts, disjoint slices, deduped against C78's 24 fixes. 22 confirmed/high-confidence NEW bugs, zero overlap with C78. Scout candidates verified-and-cleared are not listed.

## Critical / High

|ID|Severity|Location|Bug|Confidence|
|---|---|---|---|---|
|C79-01|Critical (data loss)|src/core/memory/mutateMemory.js:296-298 + recordStore.js:174-191,85-100|Restore no-op returns `{result, records: []}` — defined `records` key forces a write that WIPES the whole v2 store on any fully-deduped restore (migration re-run loses all memory records, unrecoverable via tombstones). Contradicts its own skip-write comment.|CONFIRMED|
|C79-02|High|src/core/agentRuntime/vmEngine.js:519 + eventStore.js:301-306|deliver() calls consumeContinuation(undefined) for selector-less running nodes routed by classifyFn → uncaught EventStoreError('unknown_continuation') escapes after journal append → in-memory/disk divergence.|CONFIRMED|
|C79-03|High|src/core/agentRuntime/eventStore.js:162-180|appendEvent lock-free loadCursor→appendLine: two concurrent writers (cross-process or in-process interleave) append same seq with distinct eventIds → permanent `journal_corrupt` on every subsequent read; no repair path.|HIGH|
|C79-04|High|template_project/.claude/ukit/runtime/token-utils.mjs:479-493 (+ live .claude mirror)|C78 TASK-006 touch-write try/catch exists ONLY in src/core/token/index.js; both shipped copies still bare `await writeJson` → cache hit path crashes hooks on EACCES/ENOSPC.|CONFIRMED|
|C79-05|High|template_project/.claude/ukit/runtime/output-compression.mjs:515-544 (+ live mirror)|C78 FR-006 guard exists only in src/core/output/index.js; shipped persistRawOutput still throws → PostToolUse Bash compression exits 1, model loses compressed output.|CONFIRMED|
|C79-06|High|src/index/impactContext.js:96,112-115,167 + mirror index-core.mjs:4303+|resolveImpactContext derefs raw artifact `items` (null rows / non-array pass `?? []`) → TypeError crash; C78 safeItems hardening never reached the impact lane.|CONFIRMED|
|C79-07|High|bin/ukit:14,22-30 vs src/core/update.js:27-33|CLI watchdog kills `ukit update` at 120s mid-`npm install -g` whose own budget is 10min → false "wedged filesystem" diagnostic + orphaned npm child racing the global package dir.|HIGH|

## Medium

|ID|Severity|Location|Bug|Confidence|
|---|---|---|---|---|
|C79-08|Medium|src/core/agentRuntime/vmEngine.js:450-457|ensureInst bare catch conflates ENOENT with EACCES/EMFILE/stalled-mount → silently drops ALL continuation registrations → every later delivery throws (C79-02 chain).|CONFIRMED|
|C79-09|Medium|.claude/hooks/block-dangerous.mjs:150-183 + hook-chain-runner.mjs:208-260|Sync realpathSync.native inside "deadline-bounded" fail-closed scan: stalled mount pins the event loop → deadline timer can't fire → gate freezes instead of refusing.|HIGH|
|C79-10|Medium|template_project/.claude/hooks/auto-prune-bash.sh:143-183|Legacy inline lock runs settings/usage mutation UNLOCKED on lock-timeout and non-EEXIST errors — violates async-lock fail-closed policy its sibling auto-allow-bash.sh:261-284 already follows.|HIGH|
|C79-11|Medium|template_project/.claude/ukit/index/route-task.mjs:1601-1606,1701-1703,5993-6013|Bare top-level `await main()` + unguarded cache touch/persist → EACCES/ENOSPC under lock → unhandled rejection crash on the shipped routing helper.|HIGH|
|C79-12|Medium|src/core/metadata.js:38-96,99-127|install.json tracked-files metadata: unlocked cross-process read-modify-write → concurrent installs lose entries → uninstall leaves orphaned managed files.|HIGH|
|C79-13|Medium|src/core/memory/memoryFlags.js:74-78|appendRolloutReceipt append→read→full-rewrite unlocked + swallowed errors → concurrent writers silently lose receipts; mid-write death leaves torn JSONL.|HIGH|
|C79-14|Medium|src/core/codeintel/retriever.js:300-306|Lane telemetry rotation stat→read→truncate-write with no lock/atomic → concurrent appends destroyed, torn file on crash (consumers throw-safe → silent loss).|HIGH|
|C79-15|Medium|src/index/buildIndex.js + mirror index-core.mjs:640-735|Changed-hint upserts bypass EXCLUDED_DIR_NAMES → node_modules/.cache paths enter index → phantom hits + perpetual "stale" → full rebuild every refresh.|CONFIRMED|
|C79-16|Medium|src/core/codeintel/freshness.js:46-59|git porcelain parsed without -z/quotePath=false: octal-escaped non-ASCII paths and rename arrows misparse → staleness verdict flaps/serves stale (repo has Vietnamese filenames).|HIGH|
|C79-17|Medium|src/render/instructionRenderer.js:23-24,40-42,140-146,186-193 + layout.yaml:84,117|Fence-unaware `## ` heading scan + hard throws outside typed wrapper → user overlay repo.md with fenced heading/duplicate heading/literal {{var}} bricks `ukit install`.|CONFIRMED|
|C79-18|Medium|src/cli/commands/memory.js:188-200 + recordStore.js PATCHABLE_FIELDS|`ukit memory v2 promote` patches type/scope/provenance but leaves episode `valid_until` → promoted project_rule silently expires from recall after ~90d.|HIGH|

## Low

|ID|Severity|Location|Bug|Confidence|
|---|---|---|---|---|
|C79-19|Low|src/core/token/index.js:266-306 + token-utils twins|Prompt-cache read-merge-write unlocked: concurrent hooks lose entries/hitCounts (advisory cache → degradation not corruption).|CONFIRMED|
|C79-20|Low|src/core/fileOps.js:147-149 + resumable-run.mjs:246-260|EXDEV fallback copies directly onto live target — non-atomic publish → torn reads / crash-truncated state on union/bind mounts.|HIGH|
|C79-21|Low|.claude/ukit/runtime/async-lock.mjs:298-322|`*.lock.reclaim-*` quarantine dirs never reaped after process death between rename→rm (2 leaked dirs present in live repo).|HIGH|
|C79-22|Low|scripts/bench/memory-canary.mjs:94|spawnSync corpus child with no timeout/kill → hung child hangs canary forever (the sole real violation behind the scriptsToolchain audit failure).|HIGH|

## Stale-test / environment findings (not runtime bugs — for planner)
- `memoryLoaderStates` (4 failures): stale exact-shape assertions vs additive `generation` field.
- `packageVersion`: config.json pins 3.0.7, test does literal toBe vs package.json.
- `audit/memory D8`: entangled with C79-01 (re-run `migrated>0` expectation is stale).
- `scriptsToolchain` case 2: 10/11 hits are false positives (timer-bounded children); C79-22 is the only real one.
