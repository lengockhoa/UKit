# SPEC — C81 UKit Data Foundation & Flight Recorder (full roadmap)

<!--
Delta spec against the C54 baseline. The C54 cycle (DF-00..13, shipped 3.0.8)
already implemented the frozen semantic envelope, registry, validation,
privacy gates, bounded recorder, JSONL segment store, rebuildable analytics,
adapters, support projector/importer, fingerprints, opportunities, replay,
experiments, optimization KB, aiPacket, and per-seam rollout. This spec covers
ONLY the remaining roadmap: live instrumentation, storage deltas, support
provisioning/scheduling, anomaly/outcome signals, evaluator runner, and the
3.1.0 release. Baseline behavior is referenced, not respecified.
-->

## 1. Problem and context

`src/core/observability/` (~7.5k LOC, 23 test files) exists but is a **dead
library**: `createRecorder` and `projectSupport` are called only from
`scripts/bench/` and tests. No runtime path emits records, no `crashes/`
dir, no sampling policy, no `.zst` sealed compression, no `Documents/UKit
Support` provisioning, no `ukit telemetry` CLI, no anomaly detector, no
evaluator runner, no outcome signals. Semantic registry lacks
memory/retrieval/outcome/anomaly names; envelope lacks `agent_id` /
`project_instance_id`. Ship target: **3.1.0**.

## 2. Goals

- Flight recorder records real execution: every `ukit` CLI session and
  agentRuntime run emits canonical records through the existing recorder.
- `Documents/UKit Support` exists after install and refreshes on a bounded
  schedule; a non-technical user can zip+send it.
- Deterministic analytics gains anomaly detection; evaluator lane consumes
  aiPacket and lands findings in the optimization KB — all behind the
  existing seam stage gates (`off|shadow|canary|default`).
- All storage stays bounded, redacted, rebuildable; hot path stays cheap.

## 3. Non-goals

- No new database / SQLite index (ADR `inventory/adr-storage-analytics.md`:
  stream aggregates; reversal needs a measured bottleneck).
- No re-specification or rewrite of C54 modules; additive changes only to
  frozen vocabularies.
- No automatic application of optimizations (KB records hypotheses/decisions;
  nothing mutates router/memory/config).
- No hosted telemetry, no network egress, no daemon.
- P3 adaptive closed-loop actuation is spec'd at interface level only
  (TASK-014), not implemented.

## 4. User journeys

- **End user**: installs/updates ukit → `Documents/UKit Support` appears →
  works normally → support folder refreshes automatically (canary+ stage)
  → on request, zips folder and sends it. Unhappy: Documents unresolvable →
  typed degrade in doctor, nothing written elsewhere.
- **Maintainer**: `ukit telemetry status|collect|digest|export-support|
  import <path>` inspects the recorder and support view; `ukit doctor`
  shows recorder health, support lag, crash count.
- **Reviewer/agent**: reads `AI_README.md` + `SUMMARY.md` + `traces/` inside
  a received bundle; imports via `ukit telemetry import`.

## 5. Functional requirements

- DF2-FR01 Envelope v1.1 (additive): optional `agent_id`,
  `project_instance_id`, `sampling` (policy stamp `{policy_version,
  rate}`). `record_id` stays canonical (spec-name `event_id` ≡ `record_id`,
  §14). New semantic names: `memory.write`, `memory.retrieved`,
  `retrieval.query`, `outcome.observed`, `anomaly.detected`,
  `telemetry.crashed` — `introduced_version: '1.1'`, append-only.
  Error cases: unknown envelope field → `ok:false` validation reject;
  below-registry-floor privacy_class → reject (unchanged).
- DF2-FR02 Sampling policy: `observability.sampling.{policy_version,
  rates:{low|normal|high|critical}}`; recorder samples pre-queue,
  evicted-by-sampling records count as `telemetry.dropped` with the
  EXISTING `reason_code:'SAMPLED_OUT'` (registry.js:210 — no `SAMPLED`
  code exists; frozen vocabulary reuse). `critical` never sampled.
  Malformed config → sampling off; NEW code `CONFIG_INVALID` appended to
  REASON_CODES (`introduced_version:'1.1'`), counted once per boot.
- DF2-FR03 Sealed-segment compression: on seal, compress segment to
  `seg-*.jsonl.zst` via `zlib.zstdCompressSync` when available (Node ≥22.15);
  else keep `.jsonl` and set meta `compression:'none'`. `readSegments`
  transparently decodes by extension; recovery/quarantine handle both.
- DF2-FR04 Crash capture: `registerCrashCapture({root,writerId,bootId})`
  writes bounded `crashes/crash-<boot>-<seq>.json` on uncaughtException/
  unhandledRejection/SIGINT/SIGTERM (best-effort, never throws, ≤10 kept,
  FIFO). `readCrashReports(root)` exposes them for projection/health.
- DF2-FR05 Recorder lifecycle: `getRecorder({projectRoot,config})` memoized
  per (root, boot_id); `startLifecycle()` wires interval flush (default
  30s), exit-signal flush with deadline, crash capture. `recorderHealth()`
  returns queue/write/drop/flush counters.
- DF2-FR06 Ingestion lane: `ingestStoredTelemetry({projectRoot,recorder,
  deadlineMs})` reads `.ukit/storage/` hook-telemetry rows, route/exec
  ledger (via `collectRouteOutcomes`), decision receipts, context items;
  adapts through existing adapters; emits; returns per-source coverage
  `{read,emitted,rejected,skipped}`.
- DF2-FR07 agentRuntime instrumentation: supervisor/adapters emit
  `execution.*`, `tool.*`, `model.*`, `verification.completed` spans with
  real trace/span/parent ids and DF-FR08 resource provenance (UNKNOWN when
  host-blind).
- DF2-FR08 Memory/retrieval instrumentation: `memory.write`,
  `memory.retrieved`, `retrieval.query` emitted from storeV2/retrieval
  paths — metadata only (counts, kinds, opaque refs), never content.
- DF2-FR09 CLI `ukit telemetry`: subcommands `collect`, `status`, `digest`,
  `export-support`, `import <path>`, `evaluate`; exit code 0 on success,
  2 on typed failure; `--json` on status/digest/evaluate.
- DF2-FR10 Install-time provisioning: `install` resolves + creates
  `Documents/UKit Support`, writes README stub + empty manifest skeleton;
  unresolvable → install warning, never a failure. Uninstall leaves user
  data; removes only projector-owned skeleton if empty.
- DF2-FR11 Anomaly detection: `detectAnomalies(summaries)` — deterministic
  detectors (duration outlier vs cohort percentile, retry storm,
  cache-miss spike, drop-rate spike, verification-failure cluster);
  returns `anomaly.detected` derived records with evidence_refs;
  integrated into support projection + digest anomalies section.
- DF2-FR12 Support refresh scheduling: after `telemetry collect` (canary+)
  and on lifecycle interval ≥15min, run `projectSupport`; projection
  includes crash list + anomalies; freshness lag stamped in SUMMARY.md.
- DF2-FR13 Outcome signals: `recordOutcome({traceRef|executionRef,kind,
  verdict,source})` → `outcome.observed` records; `ukit feedback` emits
  one; verdict enum `accepted|rejected|revised|unknown`.
- DF2-FR14 Evaluator runner: `runEvaluation({root,config})` builds aiPacket
  (summaries+anomalies+opportunities), dispatches to configured evaluator
  provider; absent provider → `{status:'skipped',reason:'no-provider'}`;
  parsed findings validated against findings.js schema and appended to
  optimization KB as `evaluation` records.
- DF2-FR15 Corpus expansion: ≥4 new golden cases (multi-span failure,
  retry storm, cache-miss anomaly-positive, clean multi-agent trace) +
  `--anomalies` bench flag.
- DF2-FR16 Doctor section: recorder stage, queue depth, segment count,
  support freshness lag, crash count — all `unknown` when unavailable.
- DF2-FR17 Docs: `docs/OBSERVABILITY.md` (stages, privacy, support folder,
  export flow, config reference) + README feature line.
- DF2-FR18 Release 3.1.0: version bump, CHANGELOG, push, tag, GitHub
  Release, `npm publish`, `verify-release --post-publish` parity.

## 6. Fullstack scope

### Backend
- `src/core/observability/schema/{constants,validate,registry}.js` (additive),
  `privacy/allowlist.js` (new field names), `emit/{recorder,config}.js`
  (sampling), `segments/{internal,retention,readSegments,recovery}.js`
  (.zst), new `emit/crash.js`, `emit/lifecycle.js`, `adapters/ingest.js`,
  `analytics/anomalies.js`, `evaluation/{runner,outcomes}.js`,
  `support/provision.js`, `support/projector.js` (anomaly+crash surfacing).
- `src/core/agentRuntime/{supervisor,adapters}.js`,
  `src/core/memory/{retrieval,recordStore}.js` — emit call sites only.
- `src/cli/commands/{telemetry(new),install,feedback,doctor}.js`,
  `src/cli/index.js`.

### Database / schema / migrations
No DB. Additive envelope fields are optional; old records remain valid
(schema_version stays 1; `introduced_version:'1.1'` on new names). Sealed
`.jsonl` and `.jsonl.zst` coexist; readers handle both.

### API contract
Module signatures as in §5 (createRecorder/getRecorder/ingestStoredTelemetry/
detectAnomalies/projectSupport/runEvaluation/recordOutcome/
registerCrashCapture). CLI contract in DF2-FR09/10/16.

### Frontend UI and state
N/A — CLI surfaces only (`ukit telemetry` text output, doctor lines).

### Integration
ingest lane → recorder → segments → rebuildIndex/summarize →
anomalies/fingerprints/opportunities → projector → support folder;
evaluator runner → aiPacket → provider → findings → KB.

### Security and permissions
All new emit paths pass through `sanitizeObserved` (unchanged boundary);
support view double-gates via `sanitizeForSupport`; new payload fields
must land in `ALLOWED_FIELDS`/`DENIED_PAYLOAD_FIELDS` deliberately.
Crash records carry codes/stacks-hashed only — no raw paths/args.
Stage gates unchanged: `off` is absolute kill switch.

### Performance
- `emit()` stays synchronous non-blocking ≤ ~1µs median; sampling check
  adds ≤0.1µs (precomputed rates).
- Ingest batch bounded by `deadlineMs` (default 5s hook budget, 30s CLI).
- `.zst` compression runs at seal time only (background), never on emit.
- Support refresh ≥15min apart; size caps unchanged (~20–50MB).

### Observability / logging
`telemetry.dropped{SAMPLED_OUT|QUEUE_OVERFLOW|CONFIG_INVALID}`,
`telemetry.crashed`, `telemetry.recovered` already registered;
health() counters surfaced via `ukit telemetry status` and doctor.

### Deployment and rollback
Seam stages unchanged; new lanes default to existing stage semantics —
recorder=shadow, analytics=shadow, projector=canary, evaluation=default.
`killSwitch` covers all new emission; rollback = stage `off`.

## 7. Data model

- Envelope: baseline fields (constants.js) + optional `agent_id:string`,
  `project_instance_id:string`, `sampling:{policy_version:string,
  rate:number}`.
- Crash file `crashes/crash-<boot_id>-<seq>.json`: `{schema_version,
  record_type:'fact', semantic_name:'telemetry.crashed', boot_id,
  writer_id, wall_time_utc, signal|error_kind, payload:{codes[],digest}}`.
- Segment meta sidecar gains `compression:'zst'|'none'`.
- `outcome.observed` payload: `{trace_ref|execution_ref, verdict, kind,
  source, evidence_refs[]}`.
- `anomaly.detected` payload: `{detector, kind, evidence_refs[],
  confidence:{type:'STATISTICAL',value}, cohort_key}`.
- KB `evaluation` records: findings.js schema (existing).

## 8. API contract

| Surface | Signature | Errors |
|---|---|---|
| emit/crash.js | `registerCrashCapture({root,writerId,bootId}) → {ok,dispose()}`; `readCrashReports(root) → {ok,crashes[],coverage}` | never throws; `{ok:false,reason}` on io_* |
| emit/lifecycle.js | `getRecorder({projectRoot,config}) → recorder`; `startLifecycle(opts) → {stop()}`; `recorderHealth() → counters` | missing root → disabled recorder (emit→dropped/recorder-disabled) |
| adapters/ingest.js | `ingestStoredTelemetry({projectRoot,recorder,deadlineMs?,sources?}) → Promise<{coverage}>` | per-source typed reason; deadline → `partial` |
| analytics/anomalies.js | `detectAnomalies(summaries) → AnomalyRecord[]` | pure; TypeError on malformed summary |
| evaluation/runner.js | `runEvaluation({root,config,clock?}) → Promise<{status:'ran'|'skipped'|'degraded',...}>` | no-provider/parse-failure typed, never throw |
| evaluation/outcomes.js | `recordOutcome({recorder,ref,verdict,kind,source}) → EmitResult` | bad verdict → dropped/invalid-verdict |
| support/provision.js | `provisionSupportDir({homeDir?,env?,platform?}) → {status:'created'|'exists'|'degraded',reason?}` | documents_* reasons |
| CLI | `ukit telemetry <collect|status|digest|export-support|import|evaluate>` | exit 2 + typed line |

## 9. UI behavior

`ukit telemetry status`: prints stage, segments (active/sealed/bytes),
queue + drop counters, last flush, support lag, crashes — each `unknown`
when unreadable. `export-support` prints written dir or degrade reason.
Empty states: no segments → "no records retained"; no anomalies →
`## anomalies\n- none` (existing renderer convention).

## 10. Edge cases

- Concurrent `telemetry collect` + live emit: both go through bounded
  queue — no interleave corruption (O_APPEND row atomicity, existing).
- SIGKILL between emits: bounded tail loss (w2 contract) + crash dir
  untouched.
- `.zst` unavailable on old Node → `compression:'none'` degrade, readers
  still serve; never a hard failure.
- Documents dir missing/readonly → provision + projector degrade typed,
  install continues.
- Malformed sampling config → sampling disabled, `telemetry.dropped`
  reason `CONFIG_INVALID` (NEW code appended by the DF2-FR02 task)
  counted once per boot.
- Evaluator provider absent/timeout/invalid findings → skipped/degraded,
  KB untouched.
- Unicode/oversize payload on new emit paths → existing allowlist caps.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| schema v1.1 | optional fields round-trip; unknown field reject; new names validate; floor clamp | tests/core/observability/schema.test.js, compatibility.test.js |
| sampling | rate drop deterministic (seeded), critical never dropped, malformed → off | tests/core/observability/recorder.test.js |
| compression | seal→zst→read round-trip; none-fallback; corrupt zst→quarantine | tests/core/observability/segments.test.js |
| crash | handler writes bounded file; >10 FIFO; readCrashReports coverage | tests/core/observability/crash.test.js (new) |
| lifecycle | memoized recorder; exit flush deadline; health counters | tests/core/observability/lifecycle.test.js (new) |
| ingest | each source adapts; deadline partial; empty dirs → zero coverage | tests/core/observability/ingest.test.js (new) |
| agentRuntime | spans carry parent links; UNKNOWN resource | tests/core/agentRuntime/instrumentation.test.js (new) |
| memory emit | metadata-only payload (no content field leaks) | tests/core/observability/memoryEmit.test.js (new) |
| CLI | subcommand matrix, exit codes, --json shape | tests/cli/telemetryCommand.test.js (new) |
| provision | created/exists/degraded on 3 Documents states | tests/core/observability/provision.test.js (new) |
| anomalies | each detector fires + silent on clean; evidence refs resolve | tests/core/observability/anomalies.test.js (new) |
| scheduling | interval gate; crash+anomaly in projection | tests/core/observability/support.test.js |
| outcomes | verdict enum; ref resolution | tests/core/observability/outcomes.test.js (new) |
| evaluator | no-provider skip; malformed findings rejected; KB append | tests/core/observability/evaluator.test.js (new) |
| corpus | new golden cases score deterministically | tests/core/observability/golden regression (baseline.test.js) |
| doctor | section renders with unknowns | tests/cli/doctorCommand.test.js |

## 12. Acceptance criteria

- [ ] `npx vitest run tests/core/observability` all pass (baseline + new).
- [ ] `node scripts/bench/recorder-overhead.mjs` emit p50 within C54 bound.
- [ ] `ukit telemetry collect && ukit telemetry status` on a dev repo shows
  real record counts (nonzero after a session).
- [ ] Fresh install creates `Documents/UKit Support` with README+manifest.
- [ ] `ukit telemetry export-support` produces AI_README/SUMMARY/traces/
  manifest under cap; `ukit telemetry import` validates a real bundle.
- [ ] Doctor prints flight-recorder section with no crashes.
- [ ] 3.1.0 on npm + tag + GitHub Release verified by verify-release.

## 13. Migration / upgrade steps

- Existing `.jsonl` segments read unchanged; compression applies to new
  seals only.
- `observability.stage` absent → `off` (unchanged); users opt in.
- Install/update runs provision once; idempotent.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|---|---|---|
| spec `.zst` vs plain `.jsonl` | `.zst` when `zlib.zstdCompressSync` exists, else `none` | spec fidelity w/o breaking old Node |
| spec `index.db`/SQLite | stream aggregates (no DB) | C54 ADR; reversal needs measured trigger |
| spec `event_id`/`importance 0-4` | `record_id` + enum importance (frozen) | frozen vocabulary; §14 mapping documented |
| recorder instantiation site | lifecycle singleton per (root,boot) inside `ukit` process | hooks can't import src/; ingest+CLI model fits adapters |
| hook-side live emit | none — hooks keep writing rows; collector adapts | mirror .mjs scripts can't import src/core; preserves deadline |
| sampling miss behavior | critical never sampled; malformed→off | telemetry completeness is data |
| evaluator provider | config `observability.evaluator.provider` absent → skipped | deterministic-first; LLM is a lane, not a requirement |
| agent_id source | `UKIT_AGENT_ID` env or config `agent.id`, else absent | multi-agent correlation optional |
| manual feedback → `outcome.observed` | emit once at `ukit feedback` write-time (TASK-013 owns the path); ingest lane does NOT read `feedback-manual.jsonl` | one logical event → one record; no dedup machinery needed |

## 15. Review checklist

- [x] Mọi FR testable (command or observable state).
- [x] Mọi layer covered or N/A noted (Frontend UI N/A — CLI only).
- [x] No vague instruction — every FR names module/path/behavior.
- [x] Dependencies between parts recorded (§5 FR order ≈ task order).
- [x] Phase 0 sweep: INDEX clean (C79 archived); no stale tasks; C18 gated
  items reviewed — none touch observability; w0–w6 contracts already
  satisfied by C54 baseline and remain enforced by consistency tests.
