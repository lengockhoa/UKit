# Topic: src/core/memory
<!-- ukit-topic dir=src/core/memory fingerprint=25b5da4b86d7963462a5d13e0f46c9d188de5960 files=33 -->

Generated skeleton for `src/core/memory` (33 files, built 2026-12-23). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build src/core/memory`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `src/core/memory/topicPages.js`: Topic pages (3.5.5, decision D3'): per-module "mental model" pages under docs/memory/topics/<slug>.md. A page is a DETERMINISTIC skeleton built from the index (symbols), the edit graph (m...
- `src/core/memory/episodes.js`: episodes.js — session episode records from exec-ledgers (SPEC §7b). One episode per exec-ledger file, keyed (and deduped) by the ledger file name. Shared by `ukit memory episode` (single ...
- `src/core/memory/userMemory.js`: User-scope memory store — SPEC FR-008. Canonical user-level memory API at ~/.ukit/storage/memory/v2/records.json, shared across projects. Same v2 record document as the project store but
- `src/core/memory/storeV2.js`: Memory v2 store — SPEC §3. Single atomic JSON document at <memoryRoot>/v2/records.json ({ schemaVersion: 2, records: [...] }); writes via fileOps.writeJson (tmp+rename). Read ops call ens...
- `src/core/memory/memoryCheck.js`: memoryCheck.js — memory rules + deterministic checker for memory source files (3.5.4). ONE file, node: builtins only, shipped byte-identical as template_project/.claude/ukit/runtime/memor...

## Key files
- `src/core/memory/topicPages.js` exports agentSection, buildTopicPage, checkTopics, findTopicFor, fingerprintDir, listModuleFiles; imported by 5+ file(s)
- `src/core/memory/episodes.js` exports backfillEpisodes, buildEpisode, episodeText, normalizeCommand, readRouteState, recordedEpisodeKeys; imported by 5+ file(s)
- `src/core/memory/userMemory.js` exports addUserRecord, getUserRecord, loadMergedRecords, loadUserRecords, loadUserRecordsDetailed, queryUserRecords; imported by 5+ file(s)
- `src/core/memory/store.js` exports countMemoryItems, exportMemory, forgetMemoryItem, listMemoryItems, listPendingPatternCandidates, proposePatternCandidate; imported by 5+ file(s)
- `src/core/memory/storeV2.js` exports addRecord, getRecord, loadRecords, loadRecordsDetailed, queryRecords, saveRecords; imported by 5+ file(s)
- `src/core/memory/memoryCheck.js` exports bulletNamesExistingFile, checkMemorySources, findNearDuplicate, formatCheckLine, isCodeNote, jaccard; imported by 5+ file(s)
- `src/core/memory/recordStore.js` exports StoreCorruptError, applyRecordPatch, isRawRecord, isTombstoned, mutateRecordStore, readRecordStore; imported by 5+ file(s)
- `src/core/memory/records.js` exports createRecord, isRecordUsable, normalizeRecord, observationEvidenceErrors, validateRecord; imported by 5+ file(s)
- `src/core/memory/episodeArchive.js` exports archiveLegacyEpisodes, isLegacyEpisodeStub, purgeArchivedEpisode, restoreArchivedEpisodes; imported by 5+ file(s)
- `src/core/memory/memoryFlags.js` exports appendRolloutReceipt, isMemoryPlaneLive, latencyBandForMs, resolveMemoryStage; imported by 5+ file(s)
- `src/core/memory/retrieval.js` exports expand, getContextInjection, resetRecordIndexForTests, search; imported by 5+ file(s)
- `src/core/memory/bm25Cache.js` exports bm25IndexPath, docHash, loadBm25Cache; imported by 5+ file(s)
- `src/core/memory/memoryFreshness.js` exports fileFingerprint, resolveRecordFreshness, sameWatermark; imported by 5+ file(s)
- `src/core/memory/storeBackup.js` exports createBackup, diagnoseStore, restoreBackup; imported by 5+ file(s)
- ... 19 more file(s) under `src/core/memory`.

## Entry points (imported from outside the module)
- `src/core/memory/topicPages.js` used by `src/cli/commands/memory.js`, `tests/core/memoryRound9Bugs.test.js`
- `src/core/memory/episodes.js` used by `src/cli/commands/memory.js`, `src/learning/selfImprove.js`, `tests/core/coreRound7Bugs.test.js`
- `src/core/memory/userMemory.js` used by `src/cli/commands/doctor.js`, `src/cli/commands/memory.js`, `tests/audit/memory.test.js` (+2)
- `src/core/memory/store.js` used by `src/cli/commands/memory.js`, `src/core/status.js`, `src/learning/patternProposals.js` (+1)
- `src/core/memory/storeV2.js` used by `scripts/bench/memory-diagnosis.mjs`, `src/cli/commands/memory.js`
- `src/core/memory/memoryCheck.js` used by `tests/consistency/liveStateDocs.test.js`, `tests/core/memoryWriteGate.test.js`, `tests/trace/b41/lane2-memory-index-a.test.js`
- `src/core/memory/recordStore.js` used by `scripts/bench/memory-ablation.mjs`
- `src/core/memory/records.js` used by `src/core/codeintel/analogy.js`

## Mirrors and tests
- mirror: `src/core/memory/memoryCheck.js` -> `template_project/.claude/ukit/runtime/memory-check.mjs`
- mirror: `src/core/memory/topicPages.js` -> `template_project/.claude/ukit/runtime/memory-topics.mjs`
- tests (87): `tests/audit/memory.test.js`, `tests/bench/memoryCanary.test.js`, `tests/bench/memoryCorpus.test.js`, `tests/cli/cliTelemetryFlush.test.js`, `tests/cli/doctorCommand.test.js`, `tests/cli/memoryCommand.test.js`, `tests/cli/memoryConfirm.test.js`, `tests/cli/memoryWriteGuard.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:17] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js has a byte-identical mirror template_project/.claude/ukit/runtime/memory-topics.mjs; natural-language index changes are judged on the sealed sc...
- [docs/MEMORY.md:18] [2026-11-15] Memory write gate and capped core 3.5.4: src/core/memory/writeGate.js gates CLI writes only (no project memory add exists); core cap checked by src/core/memory/memoryCheck.js; episodes need half the query's IDF mas...
- [docs/MEMORY.md:22] [2026-11-14] Memory recall 3.5.1: markdown is source of truth, one BM25 engine src/core/memory/recallEngine.js with byte-identical mirror template_project/.claude/ukit/runtime/memory-recall.mjs; gold scripts/bench/memory-gold.m...
- [docs/memory/memory-system.md:10] [2026-11-14] Memory recall 3.5.1: markdown (docs/MEMORY.md, list in memory.sources) is the source of truth and is parsed on demand, never copied into records.json. One ranking implementation, src/core/memory/recallEngine.js, wi...
- [docs/memory/memory-system.md:5] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js (mirror template_project/.claude/ukit/runtime/memory-topics.mjs, byte-identical) builds docs/memory/topics/<dir>.md; template_project/.claude/u...
- [docs/memory/memory-system.md:6] [2026-11-15] Memory write gate and capped core 3.5.4: src/core/memory/writeGate.js is called from src/core/memory/mutateMemory.js and from ukit memory propose in src/cli/commands/memory.js. Strict mode (memory.writeGate, defaul...
- [docs/memory/memory-system.md:8] [2026-11-15] Index ranking and note validity 3.5.3: the scoring functions in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs must stay equivalent and are judged only on scripts/bench/index-gol...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 33 file(s) under `src/core/memory`
- notes: docs/MEMORY.md:17, docs/MEMORY.md:18, docs/MEMORY.md:22, docs/memory/memory-system.md:10, docs/memory/memory-system.md:5, docs/memory/memory-system.md:6, docs/memory/memory-system.md:8

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
