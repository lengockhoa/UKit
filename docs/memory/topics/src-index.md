# Topic: src/index
<!-- ukit-topic dir=src/index fingerprint=420a843e2aac8d459850f5cc82b99c629f6d9bd0 files=22 -->

Generated skeleton for `src/index` (22 files, built 2026-12-16). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build src/index`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `src/index/buildIndex.js`: Thin adapter: the index build algorithm lives once in the installed runtime (template_project/.claude/ukit/index/lib/index-core.mjs). Only CLI-only glue stays here.
- `src/index/semanticLane.js`: Real-embedding lane for `ukit index query` (opt-in; no dependency; global fetch only). PRIVACY: building vectors SENDS FILE TEXT (path, symbol names, leading comment and, at most ~240 cha...
- `src/index/queryIndex.js`: Thin adapter over the single index implementation in the installed runtime.
- `src/index/verificationMap.js`: verificationMap.js — verification-map table + recipe resolution (C85 TASK-014, BL-014 / SPEC FR-002 / ARCH §Verification Map). The map is DATA: template_user/playbooks/verification-map.js...

## Key files
- `src/index/taskRouting.js` exports ROUTE_CONTRACT_VERSION, ROUTE_EXECUTION_MODES, ROUTE_INTENT_KINDS, ROUTE_MODEL_TIERS, ROUTE_MUTABILITIES, ROUTE_RIGOR_LEVELS; imported by 5+ file(s)
- `src/index/buildIndex.js` exports DEFAULT_DISCOVERY_DEADLINE_MS, DEFAULT_INDEX_CACHE_MAX_AGE_MS, DISCOVERY_SNAPSHOT_VERSION, INDEX_BUILD_LOCK_NAME, INDEX_BUILD_LOCK_WAIT_MS, INDEX_IO_CONCURRENCY; imported by 5+ file(s)
- `src/index/semanticLane.js` exports acquireEmbedLock, buildDocumentText, buildSemanticVectors, descriptorHasSecret, embedConfig, embedConfigState; imported by 5+ file(s)
- `src/index/queryIndex.js` exports FALLBACK_SEARCH_IGNORE_DIRS, boundedSourceSearch, clearIndexArtifactCache, getFileOutline, queryAnalog, queryCodeIndex; imported by 5+ file(s)
- `src/index/verificationMap.js` exports classifyArtifactClass, doctorRecipeCheck, inspectVerificationMap, loadVerificationMap, loadVerificationMapSync, receiptEvidenceSatisfied; imported by 5+ file(s)
- `src/index/languageTools.js` exports boundedDamerauDistance, buildRouteSignalText, buildSearchDescriptor, expandIdentifierQueryVariants, isCompactCharSubsequence, isOrderedTokenSubsequence; imported by 5+ file(s)
- `src/index/playbookRegistry.js` exports deriveRouteOrchestrationSignals, hasDelegationOrder, loadRegistry, readPlaybookBody, resolvePlaybookId, resolvePlaybookRoute; imported by 5+ file(s)
- `src/index/relatedTests.js` exports buildRelatedTestLookups, clearRelatedTestArtifactCache, inferRelatedTests, inferRelatedTestsFromArtifacts, loadRelatedTestArtifacts; imported by 5+ file(s)
- `src/index/paths.js` exports getArtifactPath, getIndexDir, isLikelyTestFilePath, normalizeRelative; imported by 5+ file(s)
- `src/index/routeCatalog.js` exports listCustomSkillIds, loadCustomSkillEntries, parseSkillTriggers; imported by 5+ file(s)
- `src/index/resolveContext.js` exports classifyTask, resolveContext; imported by 5+ file(s)
- `src/index/fixLoopEscalation.js`; imported by 5+ file(s)
- `src/index/routeResolver.js`; imported by 5+ file(s)
- `src/index/sessionHistoryExtractor.js`; imported by 5+ file(s)
- ... 8 more file(s) under `src/index`.

## Entry points (imported from outside the module)
- `src/index/taskRouting.js` used by `scripts/bench/lane-accuracy-eval.mjs`, `scripts/bench/v3-ceremony.mjs`, `src/cli/commands/indexTools.js` (+2)
- `src/index/buildIndex.js` used by `scripts/bench/lane-accuracy-eval.mjs`, `scripts/bench/outline-savings.mjs`, `scripts/bench/v3-ceremony.mjs` (+2)
- `src/index/semanticLane.js` used by `scripts/bench/embed-retrieval-eval.mjs`, `src/cli/commands/decision.js`, `src/cli/commands/install.js` (+2)
- `src/index/queryIndex.js` used by `scripts/bench/embed-retrieval-eval.mjs`, `scripts/bench/outline-savings.mjs`, `scripts/index/query-index.mjs` (+2)
- `src/index/verificationMap.js` used by `src/cli/commands/doctor.js`, `tests/consistency/receiptSatisfactionParity.test.js`, `tests/consistency/verificationMapParity.test.js` (+2)
- `src/index/languageTools.js` used by `tests/hooks/progressQuestionRouting.test.js`, `tests/index/projectIntelligenceRouting.test.js`, `tests/index/queryVocabularyExpansion.test.js` (+1)
- `src/index/playbookRegistry.js` used by `src/cli/commands/mission.js`, `src/cli/commands/playbook.js`, `tests/consistency/playbookDeliveryBudget.test.js` (+1)
- `src/index/relatedTests.js` used by `src/bug/triageBug.js`, `tests/index/queryIndexRobustness.test.js`, `tests/index/relatedTestsRobustness.test.js`

## Mirrors and tests
- mirror: `src/index/buildIndex.js` -> `template_project/.claude/ukit/index/lib/index-core.mjs`
- mirror: `src/index/queryIndex.js` -> `template_project/.claude/ukit/index/lib/index-core.mjs`
- mirror: `src/index/resolveContext.js` -> `template_project/.claude/ukit/index/lib/index-core.mjs`
- mirror: `src/index/routeCatalog.js` -> `template_project/.claude/ukit/index/route-catalog.mjs`
- mirror: `src/index/semanticLane.js` -> `template_project/.claude/ukit/index/lib/semantic-lane.mjs`
- mirror: `src/index/taskRouting.js` -> `template_project/.claude/ukit/index/route-task.mjs`
- mirror: `src/index/verificationPlan.js` -> `template_project/.claude/ukit/index/lib/index-core.mjs`
- tests (76): `tests/audit/canonicalReuseTwins.test.js`, `tests/audit/cli.test.js`, `tests/audit/codeintel.test.js`, `tests/audit/deadModulesRepoGuard.test.js`, `tests/audit/indexRouting.test.js`, `tests/audit/testHealth.test.js`, `tests/audit/w34TwinErrorParity.test.js`, `tests/audit/w44TwinParity.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:15] [2026-11-15] Index vector lane 3.5.6: src/index/semanticLane.js has a byte-identical mirror template_project/.claude/ukit/index/lib/semantic-lane.mjs; opt-in by UKIT_INDEX_EMBED_URL, built only by embed-index.mjs, reached only ...
- [docs/MEMORY.md:19] [2026-11-15] Index symbol coverage and content lane 3.5.4: src/index/buildIndex.js indexes non-exported symbols; error text goes through the deterministic content lane in src/index/queryIndex.js, never on the hook path. Detail:...
- [docs/MEMORY.md:20] [2026-11-15] Index ranking and note validity 3.5.3: scoring in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs stays equivalent, judged on scripts/bench/index-gold.mjs; validity sidecar templa...
- [docs/memory/memory-system.md:5] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js (mirror template_project/.claude/ukit/runtime/memory-topics.mjs, byte-identical) builds docs/memory/topics/<dir>.md; template_project/.claude/u...
- [docs/memory/memory-system.md:7] [2026-11-15] Index symbol coverage and content lane 3.5.4: src/index/buildIndex.js indexes non-exported functions, arrow consts, class methods and TS interface/type/enum (unexported weight 0.85). The content lane (rankContentLa...
- [docs/memory/memory-system.md:8] [2026-11-15] Index ranking and note validity 3.5.3: the scoring functions in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs must stay equivalent and are judged only on scripts/bench/index-gol...
- [docs/memory/models-routing.md:7] [2026-09-08] Decision: All execution-contract tables have ONE canonical source, src/core/executionContracts.js (modes, contracts, model tiers, risk profiles). src/index/taskRouting.js imports it, runtimeConfig derives config de...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 22 file(s) under `src/index`
- notes: docs/MEMORY.md:15, docs/MEMORY.md:19, docs/MEMORY.md:20, docs/memory/memory-system.md:5, docs/memory/memory-system.md:7, docs/memory/memory-system.md:8, docs/memory/models-routing.md:7

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
