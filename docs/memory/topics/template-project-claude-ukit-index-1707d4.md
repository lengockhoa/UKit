# Topic: template_project/.claude/ukit/index
<!-- ukit-topic dir=template_project/.claude/ukit/index fingerprint=bbee77a7c3dce90c6fae81131dd2319a0ea09e7b files=72 -->

Generated skeleton for `template_project/.claude/ukit/index` (72 files, built 2026-12-08). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/ukit/index`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/ukit/index/test-batches.mjs`: Memory-safe test execution + test-design audit (UKit testing standard). node .claude/ukit/index/test-batches.mjs plan [opts] discover + print the batch plan (runs nothing)
- `template_project/.claude/ukit/index/uve.mjs`: Universal Intelligent Verification Engine (UVE) - ONE canonical engine on top of test-batches.mjs. Dependency-free ESM (node: builtins only). Works unchanged under Claude Code, Codex and ...
- `template_project/.claude/ukit/index/lib/semantic-lane.mjs`: Real-embedding lane for `ukit index query` (opt-in; no dependency; global fetch only). PRIVACY: building vectors SENDS FILE TEXT (path, symbol names, leading comment and, at most ~240 cha...

## Key files
- `template_project/.claude/ukit/index/route-task.mjs` exports DEFAULT_ROUTE_DEADLINE_MS, DEFAULT_ROUTE_IO_BUDGET, ROUTE_CONTRACT_VERSION, ROUTE_EFFORTS, ROUTE_EXECUTION_MODES, ROUTE_INTENT_KINDS; imported by 5+ file(s)
- `template_project/.claude/ukit/index/test-batches.mjs` exports ADAPTERS, adapterManifest, aggregate, analyzeSeries, auditFileText, auditProject; imported by 5+ file(s)
- `template_project/.claude/ukit/index/uve.mjs` exports applyRanker, applySemanticLane, assertInvariant, buildGraph, buildPlan, canonical; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/index-core.mjs` exports IndexBuildLockTimeoutError, IndexCancelledError, IndexDiscoveryTimeoutError, areSourceFingerprintsEqual, boundedDamerauDistance, boundedSourceSearch; imported by 5+ file(s)
- `template_project/.claude/ukit/index/route-resolver.mjs` exports ROUTE_EFFORTS, applyTaskSemantics, buildCompletionState, buildExecutionContract, buildExecutionPlan, buildResolvedRouteFields; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/semantic-lane.mjs` exports acquireEmbedLock, buildDocumentText, buildSemanticVectors, descriptorHasSecret, embedConfig, embedConfigState; imported by 5+ file(s)
- `template_project/.claude/ukit/index/publication-intent.mjs` exports analyzeTaskIntent, applyTaskSemantics, classifyOwnerControl, classifyTaskSemantics, compareSemanticContracts, declaredReadOnly; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/native.mjs` exports describeNativeCapability, getLastNativeStatus, getNativeCapabilities, nativeGrepFiles, nativeHashFiles, nativeImpact; imported by 5+ file(s)
- `template_project/.claude/ukit/index/fix-loop-escalation.mjs` exports applyFixLoopEscalation, buildFixLoopStatePacket, consumeEscalationLease, deterministicEscalatedLane, expireEscalationLease, grantEscalationLease; imported by 5+ file(s)
- `template_project/.claude/ukit/index/unic-decision.mjs` exports classifyLanguage, encodeBatch, encodeQuestion, isDecisionCircuitOpen, observedModelOf, parseBatchResponse; imported by 5+ file(s)
- `template_project/.claude/ukit/index/lib/impact.mjs` exports computeImpact, gcImpactCache, isTestPath, lockOwnerProvablyDead, pinCheckpoint, processStartToken; imported by 5+ file(s)
- `template_project/.claude/ukit/index/review-verdict.mjs` exports buildReviewVerdictBatch, buildReviewVerdictReceipt, deriveDeterministicBucket, deriveDeterministicVerdict, foldBatchResult, parseVerdictAnswer; imported by 5+ file(s)
- `template_project/.claude/ukit/index/test-batches-adapters.mjs` exports adapterManifest, discoverCargoTargets, parseCargoPackageName, parseCargoTestOutput, parseJestLikeReport, parsePytestCollect; imported by 5+ file(s)
- `template_project/.claude/ukit/index/execution-contracts.mjs` exports buildConfigContracts, buildExecutionContract, isSupportedPlanVersion, planRequiredEvidence, resolveModelTier, stripContractForConfig; imported by 5+ file(s)
- ... 57 more file(s) under `template_project/.claude/ukit/index`.

## Entry points (imported from outside the module)
- `template_project/.claude/ukit/index/route-task.mjs` used by `src/index/taskRouting.js`, `tests/consistency/executionContractSync.test.js`, `tests/consistency/memoryFlagsParity.test.js` (+2)
- `template_project/.claude/ukit/index/test-batches.mjs` used by `tests/index/round4Bugs.test.js`, `tests/index/testBatchesAffinity.test.js`, `tests/index/uve/uveResources.test.js` (+2)
- `template_project/.claude/ukit/index/uve.mjs` used by `tests/helpers/uveGateLedger.mjs`, `tests/index/importsPolyglot.test.js`, `tests/index/uve/uveAuthority.test.js`
- `template_project/.claude/ukit/index/lib/index-core.mjs` used by `src/index/buildIndex.js`, `src/index/queryIndex.js`
- `template_project/.claude/ukit/index/route-resolver.mjs` used by `src/index/routeResolver.js`
- `template_project/.claude/ukit/index/publication-intent.mjs` used by `src/core/executionContracts.js`, `src/index/playbookRegistry.js`, `template_project/.claude/hooks/sol-review-gate.mjs`
- `template_project/.claude/ukit/index/lib/native.mjs` used by `tests/consistency/executionPlan.test.js`, `tests/consistency/executionPlanNative.test.js`
- `template_project/.claude/ukit/index/fix-loop-escalation.mjs` used by `src/index/fixLoopEscalation.js`, `tests/core/runtimeConfigEscalationLease.test.js`, `tests/decision/integrationP1.test.js` (+1)

## Mirrors and tests
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/buildIndex.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/queryIndex.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/resolveContext.js`
- mirror: `template_project/.claude/ukit/index/lib/index-core.mjs` -> `src/index/verificationPlan.js`
- mirror: `template_project/.claude/ukit/index/lib/semantic-lane.mjs` -> `src/index/semanticLane.js`
- mirror: `template_project/.claude/ukit/index/route-catalog.mjs` -> `src/index/routeCatalog.js`
- mirror: `template_project/.claude/ukit/index/route-task.mjs` -> `src/index/taskRouting.js`
- mirror: `template_project/.claude/ukit/index/uve.mjs` -> `.claude/ukit/index/uve.mjs`
- tests (209): `tests/audit/handoffContracts.test.js`, `tests/audit/indexRouting.test.js`, `tests/audit/mirrorPayload.test.js`, `tests/audit/scriptsToolchain.test.js`, `tests/audit/testSpeedAuditPortable.test.js`, `tests/bench/memoryBench.test.js`, `tests/ci/ciCheck.test.js`, `tests/ci/ciCheckCli.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:15] [2026-11-15] Index vector lane 3.5.6: src/index/semanticLane.js has a byte-identical mirror template_project/.claude/ukit/index/lib/semantic-lane.mjs; opt-in by UKIT_INDEX_EMBED_URL, built only by embed-index.mjs, reached only ...
- [docs/MEMORY.md:20] [2026-11-15] Index ranking and note validity 3.5.3: scoring in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs stays equivalent, judged on scripts/bench/index-gold.mjs; validity sidecar templa...
- [docs/MEMORY.md:21] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs + template_project/.claude/hooks/edit-hint.mjs attach notes by the paths a note names; bench scripts/bench/edit-hint-history.mjs. Detail: docs/me...
- [docs/memory/memory-system.md:5] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js (mirror template_project/.claude/ukit/runtime/memory-topics.mjs, byte-identical) builds docs/memory/topics/<dir>.md; template_project/.claude/u...
- [docs/memory/memory-system.md:7] [2026-11-15] Index symbol coverage and content lane 3.5.4: src/index/buildIndex.js indexes non-exported functions, arrow consts, class methods and TS interface/type/enum (unexported weight 0.85). The content lane (rankContentLa...
- [docs/memory/memory-system.md:8] [2026-11-15] Index ranking and note validity 3.5.3: the scoring functions in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs must stay equivalent and are judged only on scripts/bench/index-gol...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 72 file(s) under `template_project/.claude/ukit/index`
- notes: docs/MEMORY.md:15, docs/MEMORY.md:20, docs/MEMORY.md:21, docs/memory/memory-system.md:5, docs/memory/memory-system.md:7, docs/memory/memory-system.md:8

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
