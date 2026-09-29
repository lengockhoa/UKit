# W0 owners inventory — data-foundation reader/writer/owner map (C70 G0-FR01)

Baseline: `4e5dcdef` (main; worktree HEAD `07af637a` carries only the handoff
plan commit). Every `path:line` evidence ref was verified against the working
tree at write time (2026-09-25). Supersedes nothing — the C56
`owners-inventory.md` covers the *decision-runtime* axis at `ce5d1794`; this
document covers the *data-foundation* reader/writer/owner axis at the current
SHA, including the surfaces landed since C54 (memory W0–W6, agentRuntime
G0–G7). `w0-` lineage is new; no C54/C56 artifact was rewritten in place.

Privacy class uses `PRIVACY_CLASSES` (`public | internal | sensitive |
private`, `src/core/observability/schema/constants.js:51`) as assigned to the
*stream's stored artifacts*, not the module itself. Retention is the on-disk
lifecycle the stream currently implements. Host visibility = which of the
three engines can observe/produce the stream today.

## Producers and consumers

| Stream | Owner / path | Evidence | Role | Privacy class | Retention | Host visibility |
|---|---|---|---|---|---|---|
| hook-telemetry | `template_project/.claude/ukit/runtime/hook-telemetry.mjs` | `hook-telemetry.mjs:39` | `TELEMETRY_VERSION` + per-hook timing/status append (JSONL under `.ukit/storage/`); `hook-telemetry.sh` is the shell entry the host invokes | internal | sweep-bounded JSONL; appended per hook run, trimmed by hook-chain budget | claude-code: hook-invoked (settings `hooks.*`); codex: none (no hook surface); omp: bridged via `.omp/hooks` |
| execution-ledger | `template_project/.claude/ukit/runtime/execution-ledger.mjs` | `execution-ledger.mjs:143` | `sweepExecLedgerDir` + `evaluateCompletion` Stop-gate ledger: receipts, continuation budgets, liveness breakers; writes `.ukit/storage/cache/exec-ledger/` | internal | ledger files swept by `sweepExecLedgerDir` (bounded dir) | claude-code: Stop/PostToolUse hooks; codex: unsupported (no Stop hook); omp: bridged |
| resumable-run | `template_project/.claude/ukit/runtime/resumable-run.mjs` | `resumable-run.mjs:35` | `RESUMABLE_RUN_SCHEMA_VERSION` + `validateResumableRun` own the compact per-task run record surviving compaction/interruption | internal | single run record per task, overwritten on next run; swept with ledger | claude-code: SessionStart reinject (enforced); codex: advisory only (degraded); omp: bridged |
| diagnostics/routeOutcomes | `src/diagnostics/routeOutcomes.js` | `routeOutcomes.js:61` | `collectRouteOutcomes` reads exec-ledger files → per-route outcome rows (success/retry/failure/UNKNOWN) | internal | reads ledger dir; emits derived rows, no independent retention | all engines: reads whatever ledger artifacts exist on disk |
| diagnostics/failurePatterns | `src/diagnostics/failurePatterns.js` | `failurePatterns.js:92` | `mineFailurePatterns` aggregates failure signatures from ledgers for learning candidates | internal | derived; computed on demand | all engines (reads ledger artifacts) |
| diagnostics/feedbackEvents | `src/diagnostics/feedbackEvents.js` | `feedbackEvents.js:114` | `collectFeedbackEvents` extracts explicit user-feedback signals from ledger receipts | sensitive | derived; computed on demand (may carry quoted feedback text pre-sanitize) | all engines (reads ledger artifacts) |
| diagnostics/laneStats | `src/diagnostics/laneStats.js` | `laneStats.js:53` | `collectLaneStats` aggregates hook-telemetry events into per-lane latency/error stats | internal | derived; computed on demand | all engines (reads telemetry artifacts) |
| diagnostics/ledgerFiles | `src/diagnostics/ledgerFiles.js` | `ledgerFiles.js:11` | `LEDGER_DIR_REL` + `isLedgerFilename` — shared ledger-path/filename vocabulary for every diagnostics reader | internal | path helper; no data of its own | all engines |
| diagnostics/skillAccuracy | `src/diagnostics/skillAccuracy.js` | `skillAccuracy.js:98` | `collectSkillAccuracy` scores routed-skill hit/miss from ledger outcomes | internal | derived; computed on demand | all engines (reads ledger artifacts) |
| diagnostics/classifyHang | `src/diagnostics/classifyHang.js` | `classifyHang.js:33` | `HANG_CLASSES` + `UNKNOWN_CLASS` classify hung/stalled operations from telemetry | internal | derived classifier; no stored artifact | all engines |
| learning/patternProposals | `src/learning/patternProposals.js` | `patternProposals.js:99` | `proposeFromPatterns` mines failure-patterns → memory pattern-candidate records (dry-run default; opt-in write) | internal | candidates persist as memory v2 records until resolved | all engines (library lane; invoked via CLI/hooks) |
| learning/tuning | `src/learning/tuning.js` | `tuning.js:168` | `computeTuningSuggestions` derives config-tuning hints from diagnostics aggregates | internal | derived; advisory output only | all engines |
| memory v2 record schema | `src/core/memory/records.js` | `records.js:6` | `RECORD_TYPES`/`validateRecord`/`createRecord`/`normalizeRecord` own the v2 record contract (provenance, trust tier, evidence) | sensitive | per-record status/expiry inside the records document | all engines (shared schema) |
| memory v2 project store | `src/core/memory/storeV2.js` + `recordStore.js` | `storeV2.js:92`, `recordStore.js:22` | `loadRecords`/`mutateRecordStore` own `.ukit/storage/memory/v2/records.json` under the shared file lock (atomic tmp+rename) | sensitive | records document persists; per-record statuses (`archived`/`superseded`) + hygiene sweeps | all engines (project-local file) |
| memory user layer | `src/core/memory/userMemory.js` | `userMemory.js:23` | `loadUserRecords`/`loadUserRecordsDetailed` own `~/.ukit/storage/memory/v2/records.json` — the user-global layer outside the repo | private | user-global records document; user-owned, never project-scoped | all engines (user-global file; crosses project boundary) |
| memory retrieval/cache | `src/core/memory/retrieval.js` + `src/core/token/index.js` | `retrieval.js` getContextInjection; `token/index.js:239` | ranking + prompt-cache entries (`readPromptCacheEntry`/`writePromptCacheEntry`) for injected context | sensitive | prompt cache bounded by `DEFAULT_PROMPT_CACHE_MAX_ENTRIES` (20, `token/index.js:5`) | all engines (files); consumers differ per host |
| agentRuntime event journal | `src/core/agentRuntime/eventStore.js` | `eventStore.js:157` | `appendEvent` writes the per-operation JSONL journal (`eventType`, `seq`, `safePayload`); source of truth for replay | internal | journal per operation dir; bounded by resourcePolicy limits | omp only (runtime is omp-scoped; flags `decisionRuntime.*` all `off`) |
| agentRuntime supervisor | `src/core/agentRuntime/supervisor.js` | `supervisor.js:95`, `supervisor.js:173` | `createSupervisor` + `makeEvent` emit `operation.transition`/`tool.output.summary` events whose `safePayload` is allowlist-shaped | internal | events land in the eventStore journal (above) | omp only |
| agentRuntime diagnostics | `src/core/agentRuntime/diagnostics.js` | `diagnostics.js:184` | `renderOperationTimeline`/`replayOperation` read journals into human/tooling views; `safePayload` text never copied into output (`diagnostics.js:11`) | internal | reader; no stored artifact | omp only |
| agentRuntime support records | `src/core/agentRuntime/runtimeSupport.js` | `runtimeSupport.js:158`, `runtimeSupport.js:169` | `buildRuntimeSupportRecords` projects journals into `ukit-runtime-support/1` records gated through `sanitizeForSupport` | internal | capped record set (`DEFAULT_CAPS`, `:38`) built on demand | omp only |
| agentRuntime artifacts | `src/core/agentRuntime/artifacts.js` | `artifacts.js:54` | `createArtifactWriter` persists bounded operation artifacts referenced by journal `artifactRefs` | sensitive | bounded per-op artifact files under the op dir | omp only |
| observability schema | `src/core/observability/schema/{constants,registry,validate}.js` | `constants.js:5`, `registry.js:18`, `validate.js:117` | `SCHEMA_VERSION=1`, `SEMANTIC_REGISTRY`, `PRIVACY_CLASSES`, `REASON_CODES`, `validateSemanticRecord` — the DF record contract | internal | schema only; no stored artifact | all engines (shared contract) |
| observability recorder | `src/core/observability/emit/recorder.js` + `emit/config.js` | `recorder.js:59`, `config.js:25` | `createRecorder` runs `validateSemanticRecord → sanitizeObserved → bounded in-memory queue`; `resolveStage` gates the seam | internal | queue flushes to segment store; stage-gated off by default | omp/claude-code as library (seam stage-gated); not a host surface |
| observability privacy | `src/core/observability/privacy/{allowlist,redaction,sanitizeObserved,sanitizeForSupport}.js` | `allowlist.js:14`, `sanitizeForSupport.js:89` | `REDACTION_VERSION='df-redact-3'`; `sanitizeObserved` repairs, `sanitizeForSupport` REJECTS on disallowed fields — the shareable-view gate | internal | stateless gate; no stored artifact | all engines (shared gate) |
| observability segments | `src/core/observability/segments/{readSegments,retention}.js` | `readSegments.js:43`, `retention.js:193` | `appendRecord`/`rotateIfNeeded`/`readSegments` own the on-disk DF segment store (already-sanitized records only) | internal | rotation + retention policy in `retention.js` | all engines (project-local files) |
| observability analytics | `src/core/observability/analytics/rebuild.js` | `rebuild.js:22` | `rebuildIndex` derives the analytics index/digest/fingerprint rollups from segments | internal | derived index; rebuildable, no independent retention | all engines |
| observability evaluation | `src/core/observability/evaluation/{replay,scorecard}.js` | `replay.js:28`, `scorecard.js:26` | `replayCase` (REPLAY_TAGS POLICY/CONTEXT/SIMULATED) + `df-m1` scorecard over the synthetic golden corpus | internal | derived metrics; corpus is synthetic (`tests/fixtures/observability/golden/cases.json`) | all engines |
| observability support | `src/core/observability/support/{projector,renderer,manifest}.js` | `projector.js:55`, `projector.js:290` | `ukit-support/1` bundle projector — every record passes `sanitizeForSupport` at `:290` before the shareable bundle | internal | bundle written on demand; capped by `DEFAULT_CAPS` | all engines |
| observability adapters | `src/core/observability/adapters/{routeAdapter,contextAdapter,decisionAdapter}.js` | `routeAdapter.js:82`, `contextAdapter.js:28`, `decisionAdapter.js:25` | adapt ledger/context/decision receipts into SemanticRecords (already `validate + sanitizeObserved` per `common.js:5`) | internal | stateless transforms | all engines |
| output/token accounting | `src/core/token/index.js` + `template_project/.claude/ukit/runtime/output-compression.mjs` | `token/index.js:24`, `output-compression.mjs:38` | `estimateTokenCount` (ESTIMATED source only — no provider-reported usage in repo) + output-compression sweep accounting | internal | prompt-cache stats + tee-cache sweep notes | all engines; provider usage events unsupported on all 3 (see capability map) |
| decision runtime decider | `src/decision/runtimeDecide.js` + `runtimeScheduler.js` + `runtimeFilter.js` | `runtimeDecide.js:31` | `RUNTIME_DECISIONS` + `createRuntimeDecider` consume `SemanticEvent` streams (`safePayload`, `operationId`, `seq`) for bounded runtime choices | internal | decisions recorded as receipts, not raw events | omp only (flags `decisionRuntime.*` all `off`) |
| decision registry/client | `src/decision/registry.js`, `src/decision/client.js` | `registry.js:63`, `client.js` | `DECISION_REGISTRY` catalogs nondeterministic choices (metadata only); client is the typed `unic-decision` transport | internal | registry static; client emits typed outcome receipts | all engines (library); live calls local-model only |
| DF bench harness | `scripts/bench/data-foundation.mjs` | `data-foundation.mjs` (`--fixture|--recorder|--analytics|--evaluate`) | deterministic corpus replay, recorder/analytics rebuild, golden-corpus policy evaluation — owns baseline measurement, not production data | public | writes benchmark outputs under `docs/AI_HANDOFF/inventory/` and `.ukit/storage/` | all engines (host-local script) |

## Notes

- Directory owners: `src/core/memory/*` (22 modules) is covered by the four
  memory rows above; per-module reader/writer detail is already catalogued in
  `memory-io-inventory.md` (C55) and remains accurate at this SHA.
  `src/core/agentRuntime/*` (17 modules) is covered by the five agentRuntime
  rows — the remaining modules (`adapters`, `completionGate`, `context`,
  `contract`, `evaluation`, `liveness`, `planCompiler`, `promotion`,
  `qualityComparison`, `recovery`, `resourcePolicy`, `vmEngine`) either emit
  `safePayload` events through `makeEvent`/journal (`recovery.js:88`,
  `vmEngine.js:114`) or are stateless policy/contract code with no evidence
  stream of their own.
- `sanitizeForSupport` is the only shareable-view gate: DF records pass it in
  `support/projector.js:290` and runtime-support records in
  `agentRuntime/runtimeSupport.js:169`. Memory records never pass it — they
  have no shareable view today (threat-model gap G2).
- Host visibility column distinguishes *file-level* visibility (any engine
  can read/write the artifact) from *runtime* visibility (only omp runs
  agentRuntime/decisionRuntime code paths; all 10 `decisionRuntime.*` flags
  are pinned `off` regardless).
- Provider-reported token usage is `UNKNOWN` on all engines — the only token
  counter in-repo is `estimateTokenCount` (local ESTIMATED source).
