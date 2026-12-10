# Topic: template_project/.claude/ukit/runtime
<!-- ukit-topic dir=template_project/.claude/ukit/runtime fingerprint=b98b4ebd7e76b89cf03d3796ccdf78edb8687f03 files=95 -->

Generated skeleton for `template_project/.claude/ukit/runtime` (95 files, built 2026-12-10). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/ukit/runtime`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/ukit/runtime/sol-review.mjs`: sol-review.mjs — runtime for `/ukit:sol-review` (Opus main + Sonnet implementer + Sol reviewer via `codex exec`). Contract: docs/plans/SOL_REVIEW_DESIGN.md. Node built-ins + sibling runti...
- `template_project/.claude/ukit/runtime/mission/plan.mjs`: Mission plan state (durable multi-step continuation). Contract: One canonical representation: typed events appended to <mid>/events.jsonl through store.appendEvent; readPlan() folds
- `template_project/.claude/ukit/runtime/mission/store.mjs`: Mission store (WP1). Contract, for other workers: Root: <projectRoot>/.ukit/storage/mission/ ; per mission: <mid>/{journal*.jsonl,events*.jsonl, graph.json,meta.json,pending.jsonl,claims/...
- `template_project/.claude/ukit/runtime/mission/hooks.mjs`: Mission hook steps (WP4). Thin glue between host hooks and the mission library; every export is fail-open (never throws, returns '' / null on any error) and cheap. Callers: hooks/mission-...
- `template_project/.claude/ukit/runtime/resumable-run.mjs`: TASK-006 (C52 M04.1, SPEC §5 FR-012..FR-014): the compact resumable run record (C10). One versioned, bounded, redacted record per taskId persisted under `.ukit/storage/runs/<safeTaskId>.j...

## Key files
- `template_project/.claude/ukit/runtime/sol-review.mjs` exports _buildBundleForTest, _parseArgsForTest, _stealLockForTest, _withLockForTest, activeFor, addTaskGoal; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` exports appendDecision, appendDecisionReceipt, buildPlaybookTrace, checkpointPredecessorLink, emitTerminalOutcome, evaluateCompletion; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/mission/plan.mjs` exports addEvidence, clearPlanBlocker, confirmMutation, decideExpansion, endJob, explainMissing; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/mission/store.mjs` exports appendEvent, appendEvents, appendEventsLocked, appendJsonlSync, claimPromptId, drainSpool; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/mission/hooks.mjs` exports approvalDelayStep, approvalMarker, assignmentDepthCues, assignmentKey, bashJobStep, captureStep; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/resumable-run.mjs` exports acquireTaskClaim, archiveCycleSnapshot, archiveSnapshotTaskTerminal, countActiveTaskClaims, delegatedClaimOwner, delegatedClaimTargets; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/compact-threshold.mjs` exports buildCompactPressureState, buildCompactThresholds, buildThresholdCompactPlan, detectLatestCompactBoundaryAt, isHardCapExceeded, readCompactPressureState; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/memory-recall.mjs` exports collapseTwins, demoteByValidity, docTermStats, docTokens, dropSuperseded, expandMemorySources; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/mission/goal.mjs` exports closeGoal, dispatchAsync, dispatchEnd, dispatchStart, foldCached, goalStatus; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/playbook-execution.mjs` exports activeFeatureSteps, assessIntegration, assessWorkers, buildHandbackRecord, emptyPlaybookRun, evaluatePlaybookAcceptance; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/safe-patch-core.mjs` exports buildLineWindow, classifySafePatchRisk, countOccurrences, inferAdhocWorktree, inferSessionWorktree, isOsTempPath; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/mission/language.mjs` exports bindDelivery, buildMapping, checkOwnerReport, detectLanguage, forceOf, getNormalized; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/handoff-provenance.mjs` exports adoptLegacyHandoffRun, authorityPath, bindHandoffRun, claimHandoffResume, currentHandoffRecovery, describeLegacyHandoffCursor; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/token-utils.mjs` exports buildCompactMachineKey, buildRuntimePaths, compactContextBlock, compressLine, compressMarkdownLines, estimateTokenCount; imported by 5+ file(s)
- ... 81 more file(s) under `template_project/.claude/ukit/runtime`.

## Entry points (imported from outside the module)
- `template_project/.claude/ukit/runtime/sol-review.mjs` used by `template_project/.claude/hooks/sol-review-gate.mjs`, `tests/decision/w66ConsentDefaultsAndHosts.test.js`, `tests/hooks/solReviewTiming.test.js` (+1)
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` used by `scripts/dev/benchmark-verification-currency.mjs`, `src/core/techIntel/lifecycle.js`, `src/core/techIntel/run.js` (+2)
- `template_project/.claude/ukit/runtime/mission/plan.mjs` used by `template_project/.claude/hooks/owner-stop-gate.mjs`
- `template_project/.claude/ukit/runtime/mission/store.mjs` used by `template_project/.claude/ukit/index/decision-accept-route.mjs`
- `template_project/.claude/ukit/runtime/mission/hooks.mjs` used by `template_project/.claude/hooks/sol-review-gate.mjs`, `tests/core/w42DirectorLaneConfig.test.js`, `tests/core/w61GuidanceUpdate.test.js` (+2)
- `template_project/.claude/ukit/runtime/resumable-run.mjs` used by `template_project/.claude/ukit/index/route-task.mjs`, `tests/core/resumableRun.test.js`
- `template_project/.claude/ukit/runtime/compact-threshold.mjs` used by `src/core/compact/threshold.js`, `tests/core/compactRuntimeParity.test.js`, `tests/core/stateFileLocks.test.js`
- `template_project/.claude/ukit/runtime/memory-recall.mjs` used by `src/core/memory/recallEngine.js`, `template_project/.claude/hooks/edit-hint.mjs`, `template_project/.claude/ukit/index/route-task.mjs`

## Mirrors and tests
- mirror: `template_project/.claude/ukit/runtime/compact-threshold.mjs` -> `src/core/compact/threshold.js`
- mirror: `template_project/.claude/ukit/runtime/memory-check.mjs` -> `src/core/memory/memoryCheck.js`
- mirror: `template_project/.claude/ukit/runtime/memory-topics.mjs` -> `src/core/memory/topicPages.js`
- mirror: `template_project/.claude/ukit/runtime/output-compression.mjs` -> `src/core/output/index.js`
- mirror: `template_project/.claude/ukit/runtime/token-utils.mjs` -> `src/core/token/index.js`
- tests (286): `tests/audit/noLocalInference.test.js`, `tests/audit/scriptsToolchain.test.js`, `tests/audit/w44TwinParity.test.js`, `tests/audit/w57LiveCallers.test.js`, `tests/cli/memoryConfirm.test.js`, `tests/cli/mission.test.js`, `tests/cli/missionDispatch.test.js`, `tests/cli/statusCommand.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:17] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js has a byte-identical mirror template_project/.claude/ukit/runtime/memory-topics.mjs; natural-language index changes are judged on the sealed sc...
- [docs/MEMORY.md:20] [2026-11-15] Index ranking and note validity 3.5.3: scoring in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs stays equivalent, judged on scripts/bench/index-gold.mjs; validity sidecar templa...
- [docs/MEMORY.md:22] [2026-11-14] Memory recall 3.5.1: markdown is source of truth, one BM25 engine src/core/memory/recallEngine.js with byte-identical mirror template_project/.claude/ukit/runtime/memory-recall.mjs; gold scripts/bench/memory-gold.m...
- [docs/MEMORY.md:23] [2026-10-25] Async-lock cancellation after owner stamping returns inside the release try/finally (template_project/.claude/ukit/runtime/async-lock.mjs). Detail: docs/memory/runtime-hooks.md.

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 95 file(s) under `template_project/.claude/ukit/runtime`
- notes: docs/MEMORY.md:17, docs/MEMORY.md:20, docs/MEMORY.md:22, docs/MEMORY.md:23

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
