# Topic: template_project/.claude/ukit/runtime
<!-- ukit-topic dir=template_project/.claude/ukit/runtime fingerprint=6b38e4e4f5c00f671aa8352e4aa1037241679c85 files=50 -->

Generated skeleton for `template_project/.claude/ukit/runtime` (50 files, built 2026-11-15). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/ukit/runtime`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs`: One Stop coordinator (TASK-025, PLAN §2 H17): evaluate the ledger child, watchdog and RUN cursor once; emit at most one decision. A lock-scoped dedupe window prevents legacy double hook r...
- `template_project/.claude/ukit/runtime/resumable-run.mjs`: TASK-006 (C52 M04.1, SPEC §5 FR-012..FR-014): the compact resumable run record (C10). One versioned, bounded, redacted record per taskId persisted under `.ukit/storage/runs/<safeTaskId>.j...
- `template_project/.claude/ukit/runtime/memory-recall.mjs`: Memory recall engine (release 3.5.1) - the ONE ranking implementation used by the CLI (src/core/memory/retrieval.js, memoryHit.js) and, through the byte-identical shipped mirror template_...
- `template_project/.claude/ukit/runtime/handoff-provenance.mjs`: Durable task-to-run ownership. A transcript intent alone is never a binding.

## Key files
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` exports appendDecision, appendDecisionReceipt, buildPlaybookTrace, checkpointPredecessorLink, completionContinuationReasonHash, completionContinuationTaskId; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` exports alreadyCoordinatedThisStop, classifyQueuedBlueprints, classifyTaskStatus, coordinateStopDecisions, deriveGoalStatus, describeQueuedBacklog; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/resumable-run.mjs` exports acquireTaskClaim, archiveCycleSnapshot, archiveSnapshotTaskTerminal, countActiveTaskClaims, delegatedClaimOwner, delegatedClaimTargets; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/compact-threshold.mjs` exports buildCompactPressureState, buildCompactThresholds, buildThresholdCompactPlan, detectLatestCompactBoundaryAt, isHardCapExceeded, readCompactPressureState; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/memory-recall.mjs` exports collapseTwins, demoteByValidity, docTokens, dropSuperseded, expandMemorySources, fuseRanked; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/handoff-provenance.mjs` exports adoptLegacyHandoffRun, authorityPath, bindHandoffRun, claimHandoffResume, currentHandoffRecovery, describeLegacyHandoffCursor; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/safe-patch-core.mjs` exports buildLineWindow, classifySafePatchRisk, countOccurrences, isSafePatchAdvisoryOnly, lineNumberForIndex, normalizeRelativePath; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/token-utils.mjs` exports buildCompactMachineKey, buildRuntimePaths, compactContextBlock, compressLine, compressMarkdownLines, estimateTokenCount; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/observability-emit.mjs` exports buildOutcomeObservedRecord, deriveEnforcement, emitOutcomeObserved, emitSessionBoot, loadEmitConfig, outcomePlaybook; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/memory-validity.mjs` exports STALE_MARKER, anchorKey, captureAnchors, extractAnchors, isFilePath, loadAnchors; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/hook-telemetry.mjs` exports appendTelemetryRow, buildTimingRow, maybeSweepTelemetryDir, noteSweepFailure, recordHookTiming, safeName; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/operation-evidence.mjs` exports compactOperation, conditionalAbsenceGoal, contractOperationGoals, foldOperationEvidence, githubRepository, operationAttempted; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/cron-operation-adapter.mjs` exports bashOperationReceipt, cronOperationReceipt, preservesNativeOperationExit, releaseOperationReceipt, releaseReceipt, stripLeadingCd; imported by 5+ file(s)
- `template_project/.claude/ukit/runtime/text-profile.mjs` exports analyzeTextBuffer, analyzeTextFile, encodeTextWithProfile, normalizeNewlinesForProfile, publicTextProfile, writeTextWithProfile; imported by 5+ file(s)
- ... 36 more file(s) under `template_project/.claude/ukit/runtime`.

## Entry points (imported from outside the module)
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` used by `scripts/dev/benchmark-verification-currency.mjs`, `template_project/.claude/hooks/owner-stop-gate.mjs`, `template_project/.claude/ukit/index/route-task.mjs` (+2)
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` used by `template_project/.omp/hooks/pre/ukit-bridge.js`, `tests/handoff/archiveCanonicalRoot.test.mjs`, `tests/hooks/blockedStopOutcome.test.js` (+2)
- `template_project/.claude/ukit/runtime/resumable-run.mjs` used by `template_project/.claude/ukit/index/route-task.mjs`, `tests/core/resumableRun.test.js`
- `template_project/.claude/ukit/runtime/compact-threshold.mjs` used by `src/core/compact/threshold.js`, `tests/core/compactRuntimeParity.test.js`, `tests/core/stateFileLocks.test.js`
- `template_project/.claude/ukit/runtime/memory-recall.mjs` used by `template_project/.claude/hooks/edit-hint.mjs`, `template_project/.claude/ukit/index/route-task.mjs`
- `template_project/.claude/ukit/runtime/handoff-provenance.mjs` used by `template_project/.omp/hooks/pre/ukit-bridge.js`, `tests/consistency/fullstackContinuity.test.js`, `tests/consistency/fullstackScopeHook.test.js` (+1)
- `template_project/.claude/ukit/runtime/safe-patch-core.mjs` used by `template_project/.claude/ukit/index/anchor-search.mjs`, `template_project/.claude/ukit/index/post-edit-verify.mjs`, `template_project/.claude/ukit/index/pre-edit-backup.mjs` (+2)
- `template_project/.claude/ukit/runtime/token-utils.mjs` used by `template_project/.claude/ukit/index/cache-utils.mjs`, `template_project/.claude/ukit/index/lib/index-core.mjs`

## Mirrors and tests
- mirror: `template_project/.claude/ukit/runtime/compact-threshold.mjs` -> `src/core/compact/threshold.js`
- mirror: `template_project/.claude/ukit/runtime/memory-check.mjs` -> `src/core/memory/memoryCheck.js`
- mirror: `template_project/.claude/ukit/runtime/memory-recall.mjs` -> `src/core/memory/recallEngine.js`
- mirror: `template_project/.claude/ukit/runtime/memory-topics.mjs` -> `src/core/memory/topicPages.js`
- mirror: `template_project/.claude/ukit/runtime/output-compression.mjs` -> `src/core/output/index.js`
- mirror: `template_project/.claude/ukit/runtime/token-utils.mjs` -> `src/core/token/index.js`
- tests (112): `tests/audit/diagnosticsRender.test.js`, `tests/cli/memoryConfirm.test.js`, `tests/cli/statusCommand.test.js`, `tests/consistency/fullstackTermination.test.js`, `tests/consistency/handoffIntentReviewNeutral.test.js`, `tests/consistency/handoffIntentSeparation.test.js`, `tests/consistency/hookWatchdogCoverage.test.js`, `tests/consistency/memoryFlagsParity.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:15] [2026-11-15] Module pages and index vocabulary 3.5.5: src/core/memory/topicPages.js has a byte-identical mirror template_project/.claude/ukit/runtime/memory-topics.mjs; natural-language index changes are judged on the sealed sc...
- [docs/MEMORY.md:18] [2026-11-15] Index ranking and note validity 3.5.3: scoring in src/index/queryIndex.js and template_project/.claude/ukit/index/lib/index-core.mjs stays equivalent, judged on scripts/bench/index-gold.mjs; validity sidecar templa...
- [docs/MEMORY.md:20] [2026-11-14] Memory recall 3.5.1: markdown is source of truth, one BM25 engine src/core/memory/recallEngine.js with byte-identical mirror template_project/.claude/ukit/runtime/memory-recall.mjs; gold scripts/bench/memory-gold.m...
- [docs/MEMORY.md:21] [2026-10-25] Async-lock cancellation after owner stamping returns inside the release try/finally (template_project/.claude/ukit/runtime/async-lock.mjs). Detail: docs/memory/runtime-hooks.md.

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 50 file(s) under `template_project/.claude/ukit/runtime`
- notes: docs/MEMORY.md:15, docs/MEMORY.md:18, docs/MEMORY.md:20, docs/MEMORY.md:21, docs/memory/memory-system.md:5, docs/memory/memory-system.md:6, docs/memory/memory-system.md:8, docs/memory/memory-system.md:9

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
