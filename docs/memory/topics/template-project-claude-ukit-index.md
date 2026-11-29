# Topic: template_project/.claude/ukit/index
<!-- ukit-topic dir=template_project/.claude/ukit/index fingerprint=a478b3761f146e595d648992a27caebe9560d44b files=50 -->

Generated skeleton for `template_project/.claude/ukit/index` (50 files, built 2026-11-29). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/ukit/index`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/ukit/index/test-batches.mjs`: Memory-safe test execution + test-design audit (UKit testing standard). node .claude/ukit/index/test-batches.mjs plan [opts] discover + print the batch plan (runs nothing)
- `template_project/.claude/ukit/index/lib/semantic-lane.mjs`: Real-embedding lane for `ukit index query` (opt-in; no dependency; global fetch only). PRIVACY: building vectors SENDS FILE TEXT (path, symbol names, leading comment and, at most ~240 cha...
- `template_project/.claude/ukit/index/edit-graph.mjs`: Edit graph: compact per-file mirror/test/import edges, written next to the other index artifacts so an edit hook can read ONE small file instead of imports.json. Measured 218 ms graph ste...

## Key files
- `template_project/.claude/ukit/index/route-task.mjs` exports DEFAULT_ROUTE_DEADLINE_MS, DEFAULT_ROUTE_IO_BUDGET, ROUTE_CONTRACT_VERSION, ROUTE_EFFORTS, ROUTE_EXECUTION_MODES, ROUTE_INTENT_KINDS; imported by 5+ file(s)
- `template_project/.claude/ukit/index/test-batches.mjs` exports ADAPTERS, aggregate, analyzeSeries, auditFileText, auditProject, availableMemoryMb; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/index-core.mjs` exports IndexBuildLockTimeoutError, IndexCancelledError, IndexDiscoveryTimeoutError, boundedDamerauDistance, boundedSourceSearch, buildCodeIndex; imported by 5+ file(s)
- `template_project/.claude/ukit/index/route-resolver.mjs` exports applyTaskSemantics, buildCompletionState, buildExecutionContract, buildResolvedRouteFields, buildShadowDecisionQuestions, classifyTaskSemantics; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/semantic-lane.mjs` exports acquireEmbedLock, buildDocumentText, buildSemanticVectors, descriptorHasSecret, embedConfig, embedConfigState; imported by 5+ file(s)
- `template_project/.claude/ukit/index/edit-graph.mjs` exports buildEditGraph, coChangeFor, createCoChange, ensureEditGraph, findTwinGroups, gitHead; imported by 5+ file(s)
- `template_project/.claude/ukit/index/publication-intent.mjs` exports analyzeTaskIntent, applyTaskSemantics, classifyOwnerControl, classifyTaskSemantics, compareSemanticContracts, isPeerMessagePrompt; imported by 5+ file(s)
- `template_project/.claude/ukit/index/unic-decision.mjs` exports classifyLanguage, encodeBatch, encodeQuestion, isDecisionCircuitOpen, parseBatchResponse, readDecisionCircuit; imported by 5+ file(s)
- `template_project/.claude/ukit/index/playbook-registry.mjs` exports deriveRouteOrchestrationSignals, hasDelegationOrder, loadRegistry, readPlaybookBody, resolvePlaybookId, resolvePlaybookRoute; imported by 5+ file(s)
- `template_project/.claude/ukit/index/cache-utils.mjs` exports readRecentCache, readRecentCacheEntry, writeRecentCacheEntry; imported by 5+ file(s)
- `template_project/.claude/ukit/index/test-batches-adapters.mjs` exports parseJestLikeReport, parsePytestCollect, pythonCmd; imported by 4 file(s)
- `template_project/.claude/ukit/index/fix-loop-escalation.mjs` exports applyFixLoopEscalation, buildFixLoopStatePacket, deterministicEscalatedLane, isFixLoopEscalationDue, isLiveSymptomRoute, resolveEscalationVerificationDepth; imported by 3 file(s)
- `template_project/.claude/ukit/index/tier-lane.mjs` exports applyTierLaneToRouteSummary, buildTierLane, classifyModelTier, resolveMainTier; imported by 3 file(s)
- `template_project/.claude/ukit/index/task-budget-validator.mjs` exports appendValidatorOkLine, estimateVerificationMinutes, validateTaskFile; imported by 3 file(s)
- ... 36 more file(s) under `template_project/.claude/ukit/index`.

## Entry points (imported from outside the module)
- `template_project/.claude/ukit/index/route-task.mjs` used by `tests/consistency/executionContractSync.test.js`, `tests/consistency/memoryFlagsParity.test.js`, `tests/consistency/playbookStepMapDrift.test.js` (+2)
- `template_project/.claude/ukit/index/test-batches.mjs` used by `tests/scripts/testBatchesAudit.test.js`, `tests/scripts/testBatchesPlan.test.js`, `tests/scripts/testBatchesSplit.test.js` (+2)
- `template_project/.claude/ukit/index/route-resolver.mjs` used by `tests/hooks/completionGateRequestScope.test.js`, `tests/hooks/conditionalRepairReleaseGate.test.js`
- `template_project/.claude/ukit/index/lib/semantic-lane.mjs` used by `tests/index/semanticLane.test.js`
- `template_project/.claude/ukit/index/edit-graph.mjs` used by `scripts/bench/edit-hint-history.mjs`, `src/index/buildIndex.js`, `src/index/impactContext.js` (+1)
- `template_project/.claude/ukit/index/publication-intent.mjs` used by `src/core/executionContracts.js`, `src/index/playbookRegistry.js`
- `template_project/.claude/ukit/index/unic-decision.mjs` used by `tests/decision/integrationP1.test.js`, `tests/decision/protocol.test.js`, `tests/index/unicDecision.test.js`
- `template_project/.claude/ukit/index/playbook-registry.mjs` used by `tests/index/featureSpecRouting.test.js`, `tests/index/playbookDelivery.test.js`, `tests/index/playbookStandingConditional.test.js` (+1)

## Mirrors and tests
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/buildIndex.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/queryIndex.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/resolveContext.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/verificationPlan.js`
- mirror: `template_project/.claude/ukit/index/lib/semantic-lane.mjs` -> `src/index/semanticLane.js`
- mirror: `template_project/.claude/ukit/index/route-catalog.mjs` -> `src/index/routeCatalog.js`
- mirror: `template_project/.claude/ukit/index/route-task.mjs` -> `src/index/taskRouting.js`
- tests (136): `tests/audit/handoffContracts.test.js`, `tests/audit/indexRouting.test.js`, `tests/audit/mirrorPayload.test.js`, `tests/audit/scriptsToolchain.test.js`, `tests/bench/memoryBench.test.js`, `tests/ci/ciCheck.test.js`, `tests/ci/ciCheckCli.test.js`, `tests/cli/metricsCommand.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:15] [2026-11-15] Index vector lane 3.5.6: src/index/semanticLane.js has a byte-identical mirror template_project/.claude/ukit/index/lib/semantic-lane.mjs; opt-in by UKIT_INDEX_EMBED_URL, built only by embed-index.mjs, reached only ...
- [docs/MEMORY.md:20] [2026-11-15] Index ranking and note validity 3.5.3: scoring in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs stays equivalent, judged on scripts/bench/index-gold.mjs; validity sidecar templa...
- [docs/MEMORY.md:21] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs + template_project/.claude/hooks/edit-hint.mjs attach notes by the paths a note names; bench scripts/bench/edit-hint-history.mjs. Detail: docs/me...
- [docs/memory/memory-system.md:5] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js (mirror template_project/.claude/ukit/runtime/memory-topics.mjs, byte-identical) builds docs/memory/topics/<dir>.md; template_project/.claude/u...
- [docs/memory/memory-system.md:7] [2026-11-15] Index symbol coverage and content lane 3.5.4: src/index/buildIndex.js indexes non-exported functions, arrow consts, class methods and TS interface/type/enum (unexported weight 0.85). The content lane (rankContentLa...
- [docs/memory/memory-system.md:8] [2026-11-15] Index ranking and note validity 3.5.3: the scoring functions in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs must stay equivalent and are judged only on scripts/bench/index-gol...
- [docs/memory/memory-system.md:9] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs builds .cache/index/edit-graph.json with the index; template_project/.claude/ukit/runtime/memory-lanes.mjs attaches notes to a file by the paths ...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 50 file(s) under `template_project/.claude/ukit/index`
- notes: docs/MEMORY.md:15, docs/MEMORY.md:20, docs/MEMORY.md:21, docs/memory/memory-system.md:5, docs/memory/memory-system.md:7, docs/memory/memory-system.md:8, docs/memory/memory-system.md:9

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
