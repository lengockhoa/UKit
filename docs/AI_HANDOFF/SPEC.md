# SPEC — C54: Data Foundation & Flight Recorder + unic-decision first-class

> 2026-09-24. Canonical cycle spec, ported from `docs/AI_HANDOFF/queued/data-foundation/SPEC.md` and reconciled to source **3.0.6** (post-C53, commit 7319c4da, tag v3.0.6, npm 3.0.6) + C52/M07 (`src/decision/*` shipped). MUST/SHOULD refer to behavior delivered by this cycle's tasks. Baseline recheck anchors: `package.json` 3.0.6, `src/decision/client.js` DEFAULT_CHECKPOINTS, `src/core/ompConfigMerge.js` modelRoles union.

## 1. Problem and context

UKit has project-local hook timing (`template_project/.claude/ukit/runtime/hook-telemetry.mjs`), bounded execution receipts (`execution-ledger.mjs`), route audit/outcome joins (`src/diagnostics/routeOutcomes.js`), feedback/failure metrics (`src/diagnostics/`, `src/cli/commands/metrics.js`), output-history + token estimates (`src/core/output/index.js`, `src/core/token/index.js`), and decision shadow receipts (`src/decision/shadow.js`, installed mirror `unic-decision.mjs`). They answer partial questions but are not one trustworthy, privacy-governed execution evidence graph. No-host visibility is a first-class limitation: UKit cannot observe model calls, prompt cache, all tools, user acceptance or provider billing across Claude Code/Codex/omp without host support. Missing ≠ zero.

Reconciliation deltas vs queued spec (3.0.3): C53 hardened `src/core/sensitiveValueScanner.js` (wrapper/basename bypasses fixed), fixed uninstall data-loss, fixed memory store races — DF-03 may reuse the hardened scanner but scanner reuse alone is never proof. C52/M07 landed `src/decision/{client,protocol,preflight,registry,shadow,lease,statePacket}.js` + `scripts/audit/decision-coverage.mjs` — DF-07 adapters read decision receipts as provenance inputs, never replace them.

## 2. Goals

Capture objective, correlated, versioned execution evidence with bounded overhead and privacy; derive reproducible metrics and AI-readable digests; create a bounded sanitized support view; enable opt-in measured optimization experiments. Local-first; no automatic upload. Secondary goal (user directive): make `unic-decision` (user's LOCAL JEV/Lava model on the UNIC provider, OpenAI-compatible, extremely fast, near-zero cost — NOT an LLM) a first-class, documented capability for all future AI sessions: docs guide + `modelRoles` binding + usage examples.

## 3. Non-goals

No cloud collection, raw prompt/source/memory persistence, hidden tracking, chain-of-thought logging, always-on AI evaluator, autonomous policy self-modification, second router/ledger/memory/decision engine, or forced SQLite. **Out of scope this cycle:** installed-hook mirror instrumentation of the recorder (import/package research pending — source-library + CLI-side capture only); decision-first-runtime DR-* blueprints (user iterates separately); ukit-memory M00-* implementation (planning input; coordination points only, see §14). No new user command required for routine support.

## 4. User journeys

User installs/updates UKit; with the projector enabled, OS Documents/`UKit Support` appears within cap; on issue the user zips and sends it. Maintainer imports untrusted, sees coverage/gaps, then digest→evidence; reproduces metrics locally. Engineer tests a policy on synthetic traces with guardrails and rolls back on quality regression. Missing host data is reported `unknown`, never 0. A future AI session reads `docs/pstack/UNIC_DECISION_GUIDE.md` and can bind/call `unic-decision` without archaeology.

## 5. Functional requirements (DF-FR → task map)

- **DF-FR01** envelope: `{record_type, semantic_name, schema_version, record_id, trace_id?, span_id?, parent_span_id?, execution_id?, session_id?, project_ref?, boot_id, writer_id, sequence, wall_time_utc, monotonic_ns?, importance, privacy_class, payload}`; IDs random/opaque; unknown host fields stay explicitly unknown; sequence total-orders same writer/boot only. → TASK-003
- **DF-FR02** four provenance layers (observed fact / derived metric / evaluated judgment / optimization decision) stay separate; evaluator output never overwrites fact; exports encode layer. → TASK-003, TASK-014
- **DF-FR03** semantic + reason-code registry with definitions, units, compatibility lifecycle; breaking change = new major schema version; unknown optional fields tolerated. → TASK-003
- **DF-FR04** `emit()` bounded, non-blocking, no LLM, no sync FS under armed hook deadline; queue overflow/drop/sampling counted; flush failure never fails the user task. → TASK-007
- **DF-FR05** rotation/age/importance/hard-cap + partial-tail recovery; project-local store under existing UKit storage root; derived index rebuilds from retained facts; no path traversal/symlink escape. → TASK-006
- **DF-FR06** redaction + allowlist BEFORE any persistent write; support boundary re-checks independently; large/multiline/Unicode/injection payloads cannot escape as content. → TASK-004, TASK-009
- **DF-FR07** correlation to existing route/ledger/decision owners via safe refs only; dual-write bounded; interchange carries own format/schema/digest/evaluator/UKit versions. → TASK-010
- **DF-FR08** instrument only host-supported observable fields; resource usage `{value, source: PROVIDER|LOCAL_TOKENIZER|ESTIMATED|UNKNOWN}`; cache hit `unknown` unless reported. → TASK-010
- **DF-FR09** deterministic analyzer: summaries, p50/p95/p99, causal critical path (never additive parallel sum), retry/drop/cache metrics, fingerprints, bounded digests with denominators. → TASK-008, TASK-010, TASK-012
- **DF-FR10** `UKit Support` sanitized materialized view; OS-native Documents resolver with explicit unresolved state; atomic projection; failure promotion; no raw fallback. → TASK-009
- **DF-FR11** bundle import validates manifest/checksums/schema/size/decompression bounds/traversal; never executes content; prose treated as untrusted data. → TASK-011
- **DF-FR12** evaluator reads summary→anomalies→digest→evidence; offline/on-demand; optimization KB stores hypothesis→experiment→guardrails→decision→rollback; no promotion from token reduction alone. → TASK-013, TASK-014
- **DF-FR13** release-gating tests: leak corpus, completeness/recovery, hard caps, artifact parity, no regression to security hooks; staged `off→shadow→canary→default` per seam with kill switch. → TASK-015
- **UD-FR01** `docs/pstack/UNIC_DECISION_GUIDE.md` documents unic-decision: LOCAL JEV/Lava model (not an LLM), checkpoints `unic-decision/laya-multilingual` (default) / `unic-decision/laya` (proven-English only) / `unic-decision/auto`, typed `tool_calls` contract (data-only, never dispatched), real signatures from `src/decision/*`, config block `decisionPlane`, env-indirection auth (`ANTHROPIC_AUTH_TOKEN`→Bearer, `ANTHROPIC_API_KEY`→`x-api-key`), curl + Node examples, no literal keys. → TASK-001
- **UD-FR02** code/config touchpoints: `modelRoles.decision: unic-decision` in `.omp/config.yml` + `template_project/.omp/config.yml` (capability-lane role like `vision`), overlay note in `template_project/instructions/overlays/omp-rules.md`, GATEWAY.md cross-reference; consistency tests updated to cover the new role. → TASK-005

## 6. Fullstack scope and ownership

Existing owners stay canonical: hook timing, ledger completion gate, `src/decision/*`, `src/diagnostics/*`, `src/learning/*`, memory. New module tree (all new files): `src/core/observability/` with `schema/`, `privacy/`, `emit/`, `segments/`, `analytics/`, `support/`, `evaluation/`; `schemas/observability/v1/`; `scripts/bench/data-foundation.mjs`; `tests/core/observability/*`; `tests/fixtures/observability/*`. No installed-template mirror changes in this cycle (see §3). Backend-only cycle; no UI. Storage: append JSONL segments under the project's existing UKit storage root (resolved via `src/core/runtimePaths.js`), never a new DB.

## 7. Data model and invariants

Envelope per DF-FR01. Registry starts with: `execution.{started,completed,failed,blocked}`, `tool.{started,completed,failed}`, `model.{started,completed,failed}`, `cache.{hit,miss}`, `verification.completed`, `context.item.injected`, `decision.made`, `telemetry.{dropped,recovered,redacted}`; operation spans carry durations; error/wait vocabularies are codes + definitions. Confidence typed (`HEURISTIC|STATISTICAL|EVALUATOR|CALIBRATED_MODEL|MODEL_SELF_REPORT`), never an instruction authority. Private canonical segments are append-only redacted facts with segment metadata/checksum and recoverable tail; `telemetry_complete=false` when sampled/dropped/host-blind. Derived rebuilds use retained facts only. Support view IDs are bundle-local pseudonyms.

## 8. API contract (SPEC-pinned — executors implement exactly these)

All under `src/core/observability/` unless noted. Signatures are contractual across tasks:

- `validateSemanticRecord(record): { ok: boolean, errors: string[] }` — `schema/validate.js`; `SCHEMA_VERSION = 1`, `ENVELOPE_FIELDS` in `schema/constants.js`
- `sanitizeObserved(record): { ok: true, record } | { ok: false, reason }` — `privacy/sanitizeObserved.js`
- `sanitizeForSupport(record): { ok: true, record } | { ok: false, reason }` — `privacy/sanitizeForSupport.js` (independent second gate; default-deny unknown payload fields)
- `createRecorder({ root, config }): { emit(record): { status: 'accepted'|'dropped', reason? }, startSpan(traceId, operation): span, endSpan(span, status): void, flush({ deadlineMs }): FlushResult, health(): RecorderHealth }` — `emit/recorder.js`; stage flag read from project runtime config `observability.stage` (`off|shadow|canary|default`, default `off`) via `emit/config.js`
- `readSegments(root, { fromInclusive?, limit? }): AsyncIterable<record>` — `segments/readSegments.js`; recovery/rotation/retention in `segments/recovery.js`, `segments/retention.js`
- `summarizeTrace(records): TraceSummary` — `analytics/summary.js`; `rebuildIndex(root): { summaries, coverage }` — `analytics/rebuild.js`
- `renderTraceDigest(summary, evidence): string` — `analytics/digest.js`
- `projectSupport(snapshot): { status: 'written'|'skipped'|'degraded', reason?, bytes }` — `support/projector.js`; OS path resolution `support/paths.js` (`resolveSupportDir({ homeDir, env })` → `{ ok, dir } | { ok: false, reason }`)
- `validateSupportBundle({ path } | { buffer }): { ok: true, bundle } | { ok: false, reason }` — `support/import.js`; manifest schema `support/manifest.js`
- `detectOpportunities(summaries): Opportunity[]` — `analytics/opportunities.js`; fingerprints in `analytics/fingerprints.js`
- `evaluateVariant(corpus, policy): Scorecard` — `evaluation/scorecard.js`; `buildEvaluatorPacket(summaries): SafePacket` — `evaluation/aiPacket.js`; `recordOptimization(entry): { id }` — `evaluation/optimizationKnowledge.js`
- Bench harness: `node scripts/bench/data-foundation.mjs --fixture|--recorder|--analytics` (subcommands flag-gated, deterministic seeds)
- unic-decision (existing, documented not changed): `createDecisionClient({ config, transport? }), resolveCheckpoint(languageClass, config), encodeBatch({ model, statePacket, questions }), parseBatchResponse(response, questions), classifyLanguage(text), buildPreflightBatch(...)` from `src/decision/*`

## 9. User-visible behavior

Support folder README explains what metadata may be inside, lag, and gaps; user may inspect/delete it; projection can be disabled without affecting runtime correctness. Uninstall/upgrade never deletes user-owned/foreign files in the support dir. unic-decision docs make the capability discoverable at `docs/pstack/UNIC_DECISION_GUIDE.md` with a pointer from `docs/GATEWAY.md`; omp sessions bind it via `modelRoles: decision`.

## 10. Edge cases

Hard kill while writing; queue overflow; disk full/unwritable Documents; symlink at support path; PII/secret in error/command/feedback; malicious import archive (zip bomb, traversal, prompt injection); clock skew/writer restart; missing parent span; missing host usage (`unknown`); mixed schema versions; uninstall/update/rename; concurrent projections; OS Documents absent; user deletes support folder; headless host; slow/network FS. Failure degrades with typed gap; security gates stay independent.

## 11. Test matrix (Vitest, `yarn vitest run <files>`)

`tests/core/observability/schema.test.js` (TASK-003) · `privacy.test.js` (004) · `baseline.test.js` (002) · `recorder.test.js` (007) · `segments.test.js` (006) · `analytics.test.js` (008) · `adapters.test.js` (010) + `digest.test.js` (008) · `support.test.js` (009) · `import.test.js` (011) · `opportunities.test.js` (012) · `evaluation.test.js` (014) · `optimization.test.js` (013) · `rollout.test.js` (015). Cross-cutting: `tests/consistency/ompAgentParity.test.js`, `ompDocsSync`, `instructionRender`, `c33FreezeAudit`, `configDocsSync`, `docRegistry`, `staleVersionProse` (UD tasks); `tests/integration/packageArtifact.test.js` (TASK-015; new src ships via `files: ["src/"]`). Existing `tests/decision/*` must stay green when TASK-010 reads receipts.

## 12. Acceptance criteria

Synthetic happy/retry/failure/dropped/secret fixture round-trips through validation → redaction → recorder → segments → analytics → support projection with zero fixture-secret leakage in any written byte (scan-verified). Rebuild from retained segments reproduces equivalent metrics. Missing host usage reports `unknown`. Support view stays under cap, never contains raw paths/prompts/feedback/tee content. Every gate green before the next wave. unic-decision: guide exists with real signatures, `modelRoles.decision` present in both config copies, consistency suites green.

## 13. Migration, deployment and rollback

Feature flags per seam via `observability.stage` (default `off`): off→shadow→canary→default, kill switch = set `off`. No legacy migration; read-only adapters over existing owner logs. Schema readers accept major ≤1 or fail explicitly. Derived index rebuild is recovery, not mutation. Release (TASK-015) follows repo policy: version bump + CHANGELOG + `yarn release:verify` + `npm publish --dry-run`; actual push/publish executed by the run per PROJECT_IMPORTANT §4 (git → GitHub Release → npm, parity verified).

## 14. Open questions → chosen defaults

| Question | Default for C54 |
|---|---|
| Canonical location | project-local under existing UKit storage root (runtimePaths-resolved); user-global deferred |
| Encoding/writer | append JSONL + bounded batched writer; no daemon |
| SQLite | none; stream aggregates only (ADR in TASK-007 records the decision) |
| Documents path | OS-native resolver, explicit unresolved state, no `~/Documents` assumption |
| Memory coordination | ukit-memory W0/W1 are NOT implemented here; DF-01 builds its own synthetic corpus; DF-08 uses per-project opaque refs, no cross-project join (memory W1 gates any future change) |
| pstack stages | never self-raised; decision receipts consumed read-only by TASK-008 |
| Retention/cap numbers | configurable prototype defaults (e.g. 50MB soft cap, 30d age), frozen only after measurement |
| Installed-hook mirror | deferred out of cycle (§3); recorder captured CLI-side + source library |
| unic-decision binding | `modelRoles.decision` (omp `@decision`); Claude Code binds programmatically/CLI — documented in guide |

## 15. Review checklist

No duplicate owner; no unshipped `src` import in installed hooks; no advisor number as baseline; no unknown=0 claim; no raw bytes in support; every task RED→GREEN; consistency suites cover new docs/config; fixture secrets never leak; registry semantics frozen before recorder wave; evaluator never promotes to fact.
