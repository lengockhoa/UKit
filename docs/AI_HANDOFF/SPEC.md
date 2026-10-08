# SPEC — C98: typed per-category token usage records + read-only usage readiness report

## 1. Problem and context
A user reported ~700M tokens over ~6.5K requests. This is **unverified** and cannot be confirmed or refuted from local data. Verified facts (source scans, 2026-10-08):

- Active telemetry segment: 12,173 records, **no** `model.*`, **no** `subagent.usage`, no token categories, no provider or model identity. `outcome.observed.cost` carries latency/rounds. `cache.hit`/`cache.miss` are schema definitions with zero producers.
- `emitModelAttempt` (`src/core/agentRuntime/diagnostics.js:278`) and `recordSubagentUsage` (`src/core/agentRuntime/telemetry.js:307`) have **zero production callers**.
- `freshLedger()` (`template_project/.claude/ukit/runtime/execution-ledger.mjs:968-1012`) has no `model` key; `compactReceipt()` whitelists no model/usage/tokens; `record-execution.mjs` has no model/usage references. `ledger.model` is written only by test fixtures (`tests/core/observability/adapters.test.js:199,215`, `ingest.test.js:179`).
- `src/core/observability/adapters/routeAdapter.js:64-80` (`modelResource`) is the only production reader of `totalTokens`; it handles aggregate usage only.
- All persisted token numbers today come from `estimateTokenCount()` (`token-utils.mjs:128-135`, chars/4) — untyped estimates. `prompt-cache.json` and `compact-history.json` are UKit tool-output/reinject dedupe caches keyed by requestKey, **not** provider prompt-cache telemetry. Route-audit rows carry abstract `modelTier` only, no model IDs.
- `src/core/observability/segments/readSegments.js` **mutates the store on read** (`quarantineSegment` on checksum/decode failure, ~lines 125-161).
- Privacy gate: `DENIED_PAYLOAD_FIELDS` is matched case-insensitively at every nesting depth (`sanitizeObserved.js`): `token` and `output` are denied; `tokens` and `*_tokens` are fine. `ALLOWED_SUPPORT_PAYLOAD_FIELDS` is an independent default-deny list.
- `docs/OBSERVABILITY.md` contract: local-only, unknown-not-zero, never persist prompts.

User-approved scope ("record + report categories", P0): build the *capability* to record and report provider-reported categories, plus an honest readiness report. Because no producer exists, everything is proven with **synthetic schema-contract fixtures** and the real-store verdict today is `no_data`.

## 2. Goals
- G1: a typed, additive, validated payload extension `usage_categories` on `model.completed|failed` (five categories), unknown = `{value:null, source:'UNKNOWN'}`, never 0, never estimated.
- G2: `routeAdapter` maps categories **only when a producer supplies them with `usage.source === 'PROVIDER'`**.
- G3: `ukit telemetry usage [--json]` — deterministic, read-only, zero-write report with verdict `no_data | aggregate_only | categorized` and explicit gaps.
- G4: a read-only reader mode that cannot modify the segment store.
- G5: C97 leftovers 007/011/013 carried deferred; their stale task-file `Status:` fields corrected.

## 3. Non-goals
- No producer wiring (no change to `execution-ledger.mjs`, `diagnostics.js`, `telemetry.js`, hooks). Queued as C98-Q1/Q2.
- No cost, price, or cache-ratio computation; no provider/model identity fields; no estimation from bytes/chars; no historical or external usage claims; no statement confirming or refuting the 700M figure.
- No new semantic name, so `SEMANTIC_REGISTRY` keys, `schemas/observability/v1/envelope.schema.json` `semantic_name` enum, and the cycle-91 taxonomy/capability cells are unchanged (nothing is observed or tested for the new fields; adding cells is deferred until a producer exists).
- No revival of cancelled TASK-C97-007/011/013; no git commit, push or release by planners/executors of this cycle's tasks (orchestrator ships).

## 4. User journeys
- Maintainer runs `ukit telemetry usage` on a real project today: output states `Readiness: no_data`, lists gaps (`no_model_records`, `provider_identity_not_recorded`, ...), shows unknown (not 0) for totals, exit 0, and **no file in the project or HOME changes**.
- Maintainer runs it on a store with a corrupt sealed segment: exit 0, `coverage.unquarantined_segments: 1`, store directory byte-identical afterwards (the normal recorder/`status` path may still quarantine; `usage` never does).
- Future producer (Q1) emits a ledger `model` with `usage.categories`; `ukit telemetry collect` ingests via routeAdapter; `usage` then reports `categorized`.
- Unhappy: `usage --bogus` -> exit 1; segments root is a regular file -> exit 2 with a typed message; missing store -> exit 0 `no_data`.

## 5. Functional requirements

- **FR-01 readOnly reader** (TASK-C98-001)
  - Given a sealed segment with checksum mismatch / missing meta / failed zstd decode.
  - When `readSegments(root, { readOnly: true })` is iterated.
  - Then no `quarantineSegment` call, no `quarantine/` directory, every file under `root` byte-identical (content sha256 and mtime) before/after; `coverage.degraded` gets `{reason:'checksum_mismatch_unquarantined'|'decode_failed_unquarantined', file}`; `coverage.unquarantined_segments` is incremented; the segment's rows are not yielded. Key `unquarantined_segments` exists **only** when `readOnly:true` (default-mode coverage shape unchanged). Missing meta sidecar counts as checksum failure (same branch as today).
  - Default mode (`readOnly` absent/false) behaves exactly as before (existing tests unchanged).
  - Error cases: `readOnly` non-boolean -> treated as false.

- **FR-02 schema v1.3 additive categories** (TASK-C98-002)
  - Constants (`constants.js`): `export const USAGE_CATEGORY_KEYS = Object.freeze(['fresh_input_tokens','cache_read_tokens','cache_write_tokens','output_tokens','reasoning_tokens'])`; `export const USAGE_CATEGORIES_FIELD = 'usage_categories'`. `SCHEMA_VERSION` stays `1`.
  - Registry (`registry.js`): export `PAYLOAD_EXTENSIONS = Object.freeze({ 'model.completed': Object.freeze({ usage_categories: Object.freeze({ introduced_version: '1.3', definition: '...' }) }), 'model.failed': <same> })`. **No existing `SEMANTIC_REGISTRY` entry is edited** (`checkRegistryCompatibility` must stay ok). Add `const V1_3 = '1.3'` and use it.
  - Validator (`validate.js`): when `payload.usage_categories` is present (not undefined/null): `semantic_name` must be `model.completed` or `model.failed` (else error `payload.usage_categories is only valid on model.completed|model.failed`); it must be a plain object; keys must be within `USAGE_CATEGORY_KEYS` (unknown key -> error naming the key); each present value must be a plain object `{value, source}` with `source` in `RESOURCE_SOURCES`; `value === null` requires `source === 'UNKNOWN'`; a number requires `source !== 'UNKNOWN'` and must be a finite integer >= 0. Missing keys are allowed (read as unknown). Records without the field validate exactly as before.
  - Given/When/Then: `{fresh_input_tokens:{value:120,source:'PROVIDER'}, cache_read_tokens:{value:null,source:'UNKNOWN'}}` on `model.completed` -> ok. `{output_tokens:{value:5,source:'UNKNOWN'}}` -> rejected. `{total_tokens:{...}}` -> rejected. `{output_tokens:{value:-1,source:'PROVIDER'}}`, `{value:1.5,...}`, `{value:'7',...}` -> rejected.

- **FR-03 privacy gate** (TASK-C98-003, `allowlist.js`)
  - Add `usage_categories`, `fresh_input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens`, `reasoning_tokens` to `ALLOWED_SUPPORT_PAYLOAD_FIELDS` (comment cites FR-03). Do **not** remove `token`/`output` from `DENIED_PAYLOAD_FIELDS`. Bump `REDACTION_VERSION` `'df-redact-6'` -> `'df-redact-7'`.
  - Then: a `model.completed` record with `usage_categories` passes `sanitizeObserved` and `sanitizeForSupport` with all keys intact; `{token: 1}` and `{output: 'x'}` payload keys are still dropped.

- **FR-04 mirror and schema parity** (TASK-C98-003)
  - `template_project/.claude/ukit/runtime/observability-emit.mjs`: replicate FR-02 validator rule inline (same error semantics), `REDACTION_VERSION = 'df-redact-7'`. The inline DENIED list is unchanged. The gitignored live copy `.claude/ukit/runtime/observability-emit.mjs` must be refreshed to byte-equality (copy the template over it; it is not committed).
  - `schemas/observability/v1/envelope.schema.json`: add `usage_categories` to `payload.properties` (object, `additionalProperties:false`, five optional `{value:number|null, source:enum}` properties). `semantic_name` enum unchanged and equal to `Object.keys(SEMANTIC_REGISTRY)`.

- **FR-05 routeAdapter mapping** (TASK-C98-004, `routeAdapter.js`)
  - **Producer contract (documented here as the source field names):** `ledger.model.usage.categories` = plain object with optional numeric keys `freshInput`, `cacheRead`, `cacheWrite`, `output`, `reasoning` (provider-reported token counts, normalized by the producer; the adapter does no provider-native-name interpretation) and `ledger.model.usage.source` must equal `'PROVIDER'`.
  - Mapping: `freshInput->fresh_input_tokens`, `cacheRead->cache_read_tokens`, `cacheWrite->cache_write_tokens`, `output->output_tokens`, `reasoning->reasoning_tokens`.
  - When `usage.categories` is absent / not a plain object -> `usage_categories` is **omitted** from the payload and all existing output is deep-equal to today's.
  - When present: always emit all five keys. A key is `{value:n, source:'PROVIDER'}` only if `usage.source === 'PROVIDER'` and the value is a finite integer >= 0 (a provider-reported `0` stays `0`); everything else (absent key, non-PROVIDER source incl. ESTIMATED/LOCAL_TOKENIZER/UNKNOWN/missing, negative, fractional, NaN, string) is `{value:null, source:'UNKNOWN'}`. Never defaulted to 0, never derived from another category or from the aggregate. Applies to both `model.completed` and `model.failed`. The legacy aggregate `resource` path (`modelResource`) is **not changed**.
  - `telemetry_complete` semantics unchanged (aggregate-based).

- **FR-06 usage readiness (pure module)** (TASK-C98-005, `src/core/observability/analytics/usageReadiness.js`)
  - `export const USAGE_REPORT_VERSION = 'df-usage-1'`; `export function buildUsageReadiness(records, options = {})`. Pure: no fs, no clock, no randomness; input not mutated; same records in any order -> byte-identical `JSON.stringify` output.
  - `options`: `coverage` (reader coverage object, optional), `truncated` (boolean), `scanLimit` (number), `maxDegraded` (default 20).
  - Output shape (keys in this order):
    `{ report_version, verdict, verdict_reason, records_scanned, truncated, scan_limit, counts{model_completed,model_failed,subagent_usage,cache_hit,cache_miss}, aggregate{model{by_source},subagent{by_source}}, categories{<five keys>:{by_source, unknown_records}}, internal_cache{hit,miss,scope:'ukit_internal_lookup_not_provider_prompt_cache'}, gaps[], notes[], coverage }`.
  - `by_source` = `{ PROVIDER:{records,total}, LOCAL_TOKENIZER:{...}, ESTIMATED:{...}, UNKNOWN:{records,total:null} }`; `total` is the sum of numeric values for that source only, or `null` when that source has no numeric records. **Sources are never summed together; model and subagent families are never combined** (a subagent run may include model usage — double counting).
  - Verdict: `categorized` if any `model.completed|failed` record has a `usage_categories` entry with `source:'PROVIDER'` and numeric value; else `aggregate_only` if any `model.*` or `subagent.usage` record has `payload.resource` with `source:'PROVIDER'` and numeric value; else `no_data`. ESTIMATED / LOCAL_TOKENIZER / UNKNOWN-only never upgrade the verdict (`verdict_reason` `estimated_only` / `no_usage_records` / `unknown_only`).
  - Gaps (sorted, static codes): `no_model_records`, `no_provider_aggregate`, `no_provider_categories`, `categories_partial`, `subagent_usage_absent`, `provider_identity_not_recorded` (always), `prompt_cache_not_provider_reported` (always), `store_coverage_degraded` (when coverage has corrupt_lines/quarantined/expired/unquarantined/degraded > 0), `scan_truncated`.
  - `notes` (static strings, no numbers beyond counts from data): record counts are record counts not unique runs (ingest may duplicate); `cache.hit/miss` are UKit internal lookups, not provider prompt cache; estimated values are never reported as provider values.
  - Caps: `coverage.degraded` kept to `maxDegraded` entries sorted by `reason` then `file`, with `degraded_truncated: <dropped count>` and `truncated:true` markers; reason/file strings truncated to 200 chars.
  - Human rendering: `export function renderUsageReadiness(report)` returns a string (deterministic); every null total prints `unknown` (never `0`), prints `Readiness: <verdict>`, the gaps, and the cache label `internal UKit cache lookups (not a provider prompt cache)`.

- **FR-07 CLI + docs** (TASK-C98-006)
  - `ukit telemetry usage [--json]` in `src/cli/commands/telemetry.js`: add `usage` to `SUBCOMMANDS` and `JSON_SUBCOMMANDS`, `printUsage` line, and dispatch **before** `loadConfig` (config not needed). `maxPositional` 0.
  - Flow: `segmentsRoot(projectRoot)` -> `readSegments(root, { readOnly:true, limit: 200001 })`; take at most 200000 records, set `truncated` if the 200001st arrives; build report; print `JSON.stringify(report)` for `--json` else `renderUsageReadiness`. Must not call `getRecorder`, `recorderHealth`, `collectCommand`, support refresh, `mkdir`, or write any file.
  - Exit codes: 0 success (including missing store and segment-level degradation); 1 usage error (unknown flag, positional, existing pattern); 2 typed failure when the root-level read degraded (a `coverage.degraded` entry whose `file` is the segments root, e.g. `unsafe_root`, `io_enotdir`, `io_eacces`): stderr `[UKit] telemetry usage failed: <reason>`.
  - `src/cli/index.js` help line (~144) mentions `usage` in the telemetry command summary.
  - `docs/OBSERVABILITY.md`: new `## ukit telemetry usage` section and a row in the commands table; states readiness meanings, the producer contract field names from FR-05, that there is currently no production producer (verdict `no_data` on real stores today), per-source totals, record counts not unique runs, UKit cache vs provider prompt cache, read-only guarantee. Must avoid the `w3Measurement` overclaim vocabulary (billing, cost per token/request/trace, unknown=0 phrasing, zero-loss, lossless, always captured).

- **FR-08 C97 record hygiene** (TASK-C98-007)
  - `docs/AI_HANDOFF/tasks/TASK-C97-007.md`, `-011.md`: `- Status:` line (currently `ready`) and `-013.md` (currently `pending_review`) become `` `cancelled_superseded` `` with a short reason; `Superseded by:` line states deferral (future work must be a new `-R<n>` record); one Discussion entry dated 2026-10-08 (role: planner, unic-opus) explains the reconciliation with the INDEX close-out. No other line, no Executor Report/Reviewer Verdict, is altered. `docs/AI_HANDOFF/archive/cycle-97/tasks/*` (immutable snapshot) is not touched.

## 6. Fullstack scope
### Backend
`src/core/observability/{segments/readSegments.js, schema/{constants,registry,validate}.js, privacy/allowlist.js, adapters/routeAdapter.js, analytics/usageReadiness.js (new)}`, `src/cli/commands/telemetry.js`, `src/cli/index.js`, mirror `template_project/.claude/ukit/runtime/observability-emit.mjs`.
### Database / schema / migrations
Schema 1 minor 1.3 (additive payload extension). Old segments remain valid; new field optional. Files: `schemas/observability/v1/envelope.schema.json`.
### API contract
CLI only (section 8).
### Frontend UI and state
N/A — CLI text/JSON only.
### Integration
routeAdapter (FR-05) -> `ingest.js` (`ukit telemetry collect`) -> segments -> `usage` report. `ingest.js` is unchanged (it calls the adapter).
### Security and permissions
Read-only report; allowlist is the persistence boundary; no prompt/content/path fields; `readOnly` never writes. Redaction version bump invalidates stale support material (intended, `support.test.js`).
### Performance
Scan capped at 200,000 records; report bounded (gap/degraded caps); no budget claim beyond the cap.
### Observability / logging
The report is the observability surface; it emits no records.
### Deployment and rollback
No flags. Rollback = revert; old readers ignore the extra payload key (open payload).

## 7. Data model
`usage_categories`: `{ fresh_input_tokens?, cache_read_tokens?, cache_write_tokens?, output_tokens?, reasoning_tokens? }`, each `{ value: integer>=0 | null, source: 'PROVIDER'|'LOCAL_TOKENIZER'|'ESTIMATED'|'UNKNOWN' }`; invariant `value===null <=> source==='UNKNOWN'`. Adapter-produced records only ever use `PROVIDER` or `UNKNOWN`.
Report shape: FR-06.

## 8. API contract
| Command | Output | Exit |
|---|---|---|
| `ukit telemetry usage` | human text, deterministic | 0 / 2 |
| `ukit telemetry usage --json` | one JSON document (FR-06 shape) | 0 / 2 |
| `ukit telemetry usage <extra>` or unknown flag | usage text | 1 |

## 9. UI behavior
Human output sections in order: `Usage readiness (local, read-only)`, `Readiness: <verdict> (<reason>)`, `Records scanned: <n>[ (truncated at <limit>)]`, `Aggregate usage (provider-reported only, per source)`, `Categories`, `Internal UKit cache lookups (not a provider prompt cache): hit <n|unknown> miss <n|unknown>`, `Gaps:`, `Store coverage:`, `Notes:`. Unknown values print `unknown`.

## 10. Edge cases
Empty/missing store; corrupt sealed segment (checksum, missing meta, zstd decode failure when zstd available); partial active tail (`partial_tail_bytes` surfaced); mixed sources; duplicate ingest (record counts, stated); provider-reported 0 vs absent; very large stores (scan cap); symlinked/foreign files (already skipped by reader); shuffled input order.

## 11. Test matrix
| Area | Cases | Test file |
|---|---|---|
| FR-01 reader | happy parity, checksum/meta/decode corruption byte-invariance, default-mode regression, limit/cursor | `tests/core/observability/segments.test.js` |
| FR-02 schema | valid, UNKNOWN+number, unknown key, bad numbers, wrong semantic, compat, regression, partial | `tests/core/observability/schema.test.js`, `compatibility.test.js` |
| FR-03/04 privacy+mirror | gates keep fields, deny regression, mirror parity, JSON schema | `tests/core/observability/privacy.test.js`, `tests/hooks/observabilityEmit.test.js` |
| FR-05 adapter | full, partial, no source, ESTIMATED source, absent, invalid values | `tests/core/observability/adapters.test.js` |
| FR-06 report | verdicts, empty, per-source, determinism, caps | `tests/core/observability/usageReadiness.test.js` |
| FR-07 CLI | json/human, no writes, corrupt store, exit codes, help | `tests/cli/telemetryCommand.test.js` |
| FR-08 hygiene | grep checks | verification commands in TASK-C98-007 |
Fixtures are synthetic schema-contract fixtures; no test or doc may describe them as real producer output.

## 12. Acceptance criteria
See `PLAN.md` section 6 (each criterion names its task and FR).

## 13. Migration / upgrade steps
1. Land TASK-C98-001/002/005/007 (wave 1), then 003/004/006 (wave 2).
2. After 003, refresh the live gitignored mirror (`cp template_project/.claude/ukit/runtime/observability-emit.mjs .claude/ukit/runtime/observability-emit.mjs`) or run `node ./bin/ukit install`.
3. Existing installs: `ukit install` refreshes the mirror; stale support material is regenerated because `REDACTION_VERSION` changed. No data migration.

## 14. Open questions and chosen defaults
| Question | Chosen default | Rationale |
|---|---|---|
| Where do per-category resources live? | `payload.usage_categories` object of five typed resources | Keeps the validated `payload.resource` shape untouched |
| Category key names vs deny list | `*_tokens` | `token`/`output` are exact-denied; `output_tokens` passes |
| How to express "v1.3" without editing the registry | New `PAYLOAD_EXTENSIONS` export + `USAGE_CATEGORY_KEYS`, `SCHEMA_VERSION` stays 1 | Registry is append-only; `checkRegistryCompatibility` forbids in-place meaning changes |
| Accept ESTIMATED categories in adapter? | No — PROVIDER only, else UNKNOWN | User: never estimated |
| Provider-native field names? | Producer normalizes to camelCase `freshInput/cacheRead/cacheWrite/output/reasoning`; adapter does not guess | Avoids misattributing e.g. cached vs fresh input |
| Add taxonomy/capability cells? | No | No new semantic name; no producer; cells would be speculative |
| readOnly as option vs separate reader | Option on `readSegments` | Avoids duplicating integrity logic |
| `unquarantined_segments` key | Present only when `readOnly:true` | Default coverage shape unchanged |
| Exit 2 trigger | Root-level degraded entry | Matches existing typed-failure pattern |
| Scan cap | 200,000 records, marker when hit | Bounded output/time, explicit not silent |
| WORKLOG entry | Orchestrator at close-out | Keeps 007 within the 3-target budget |

## 15. Review checklist
- [x] Every FR testable (Given/When/Then or command).
- [x] Layers: backend/CLI covered; frontend N/A with reason.
- [x] No vague instructions; thresholds numeric (scan cap, maxDegraded).
- [x] Dependencies recorded in PLAN section 3 (003, 004 after 002; 006 after 001, 002, 005).
- [x] Phase 0 sweep: C97-007/011/013 deferred (FR-08); INDEX/ACTIVE stale state reconciled; user WIP `.omp/agents/handoff-planner.md` untouched.
