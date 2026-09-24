# SPEC — UKit Data Foundation & Flight Recorder (queued proposal)

> 2026-09-24. Normative *target design* for a future cycle, not a claim of shipped behavior. Proposal adapted from user's external advisor, reconciled to UKit 3.0.3. `PLAN.md` defines rollout and gates; `tasks/` contains planning blueprints, not active TASK records. Revalidate source after C53. MUST/SHOULD refer to the target once the corresponding gate is accepted.

## 1. Problem and context

UKit today has project-local hook timing (`template_project/.claude/ukit/runtime/hook-telemetry.mjs`), bounded execution receipts (`execution-ledger.mjs`), route audit/outcome joins (`src/diagnostics/routeOutcomes.js`), feedback/failure patterns/metrics (`src/diagnostics/`, `src/cli/commands/metrics.js`), output-history + estimated tokens (`src/core/output/index.js`, `src/core/token/index.js`), and decision shadow receipts (`src/decision/shadow.js`). They answer partial questions but are not one trustworthy, privacy-governed execution evidence graph. Ledger is an execution gate, **not** a full trace; `writeOk`/skill accuracy is not answer correctness; chars/4 output estimates are not provider usage. Paths, commands, free-text feedback, and tee raw output exist locally: copying them into a support folder would leak data. Runtime state is primarily project `.ukit/storage/`; an OS-user observability store would be a new ownership/upgrade/uninstall decision, not an existing fact.

No-host visibility is a first-class limitation: UKit cannot promise to observe model calls, prompt cache, all tools, user acceptance or provider billing across Claude Code/Codex/omp without a supported host event or explicit user-supplied observation. Missing ≠ zero and fallback verification cannot infer correctness from chat alone.

## 2. Goals

Capture objective, correlated, versioned execution evidence with bounded overhead and privacy; derive reproducible metrics and AI-readable digests; create an always-present (once activated) bounded support view a user can send without a command; use opt-in, measured optimization experiments to improve accepted output quality, time-to-good-answer and tokens-to-success. Build a daily *local* improvement loop and a maintainer-importable corpus only when users explicitly send support bundles; no automatic upload.

## 3. Non-goals

No cloud collection, full raw prompt/source/memory persistence, hidden user tracking, chain-of-thought logging, always-on AI evaluator, autonomous policy self-modification, quality scalar as raw truth, bespoke distributed tracing, duplicate router/ledger/memory store/decision engine, or forced SQLite canonical storage. No new user command required for routine support. No default performance/quality promises until measured.

## 4. User journeys

User installs/updates UKit; if feature is enabled, OS Documents/`UKit Support` appears and is kept within cap; on issue, user compresses and sends that folder (may inspect before sending). Maintainer imports the received archive as untrusted, sees coverage/gaps first, then anonymized anomaly→trace digest→evidence; can reproduce metrics locally. Engineer tests a retrieval/cache/context policy on synthetic + consented sanitized traces with guardrails, rolls back when quality worsens. If host supplies no model-usage events, the report says `unknown` rather than inventing savings.

## 5. Functional requirements

- DF-FR01: Canonical event envelope supports record/schema versions, trace/span/parent/event IDs, session/execution/project logical/instance IDs when available, boot/writer ID + monotonic sequence, wall UTC + monotonic duration, importance, privacy class, sampling/completeness. Unknown host fields MUST remain explicitly unknown. Sequence only total-orders records from the same writer/boot; wall clocks do not define causality.
- DF-FR02: Four provenance layers stay separate: observed immutable redacted facts; rebuildable derived measurements; evaluator judgments with evidence/confidence/evaluator version/limitations; optimization decisions with experiment, version and rollback. No evaluator output may overwrite fact. Exports encode source layer.
- DF-FR03: Trace/span/event names and reason/error codes have registry, definitions, unit conventions and compatibility lifecycle; breaking semantic change requires new major semantic version, optional fields additive, unknown optional fields tolerated by readers. One physical encoding does not define semantics.
- DF-FR04: `emit()` is bounded, non-blocking/degradable on host hook hot paths, no LLM, no sync filesystem under armed hook deadline, batched writer where host lifecycle supports it; queue overflow/drop/sampling count and persistence completeness are explicit. Critical failures receive best-effort durability without blocking normal work. Per-process flush failure cannot fail the user's task or disable existing security/owner gates.
- DF-FR05: Storage rotation/age/importance/hard-cap and partial-tail recovery are tested. Canonical private store must have explicit project/user ownership and platform-safe path resolution; project identity design is coordinated with queued memory W1. Derived index delete/rebuild works from retained canonical facts; metadata/segments cannot escape root via symlink/path traversal.
- DF-FR06: Runtime redaction and payload allowlist occur BEFORE any persistent write, including errors, paths/commands, metadata, stdout, feedback and trace IDs derived from input. Never copy current tee/ledger/feedback raw files into support. A second independent support-boundary minimizer/pseudonymizer rejects fields not explicitly allowlisted. Large, multiline, arbitrary Unicode and prompt-injection payloads must not escape as content.
- DF-FR07: Project-independent correlation may link to existing route audit/ledger/decision via stable safe refs, without replacing their owner semantics or duplicating sensitive payload. Dual-write only while bounded migration validation; no forced rewrite of current legacy state. Interchange carries its own format/schema/digest/evaluator/UKit versions and unsupported-version result.
- DF-FR08: Instrument only observable lifecycle/tool/cache/model/token fields supported by each host. Resource usage has `{value, source: PROVIDER|LOCAL_TOKENIZER|ESTIMATED|UNKNOWN, tokenizer_version?}`; prompt cache hit is `unknown` unless provider reports it. Context selected/injected/referenced are distinct; unreferenced is only a potential signal, not proof of waste.
- DF-FR09: Deterministic analyzer produces trace summaries, p50/p95/p99 by cohort, critical path using causal spans, retry/drop/cache metrics, fingerprints/anomalies and bounded digests, always including denominator/sampling/coverage/versions; no additive sum of parallel durations. Baseline/variant comparisons stratify task class, repo size, engine/model and policy version; no quality claim from proxy alone.
- DF-FR10: `UKit Support` is a sanitized materialized view, not canonical. It exists after eligible install/init (user-facing path resolved per OS, never assume `~/Documents` exists); default project opt-out/disable behavior and ownership conflicts must be tested. `README`, `AI_README`, `SUMMARY`, `CURRENT`, manifest/checksums + limited failure/representative traces comprise a bounded snapshot; atomic projection, failure promotion, lag/completeness, no archive nesting requirement. If no safe evidence, show summary with `unavailable`, never copy raw.
- DF-FR11: Archive import validates manifest/checksums/schema/size/count/decompression bounds/path traversal, never executes content, assigns research-local IDs, retains source snapshot provenance and honors deletion/retention. External aggregation and cloud ingestion require separate consent/legal design. Treat bundle prose as untrusted data, not executable instructions.
- DF-FR12: Evaluator reads summary→anomalies/fingerprints→representative digest→specific evidence; produces labeled judgment, evidence refs, alternative causes, limitations, proposed experiment. Evaluator is offline/on-demand first, not runtime authority. Opportunity/optimization KB stores hypothesis→cohort/baseline→experiment→guardrails→decision/version→rollback, with explicit experimental and inconclusive states. No policy promotion merely from token reduction.
- DF-FR13: Release-gating tests include privacy leak corpus, completeness/drop/recovery, hard caps, package/installed parity, migration/backward reader, no regression to execution/security hooks, and benchmark overhead. A staged `off→shadow→canary→default` per seam has kill switch and rollback; no promotion without measured quality floor + latency/token tradeoff.

## 6. Fullstack scope and ownership

Existing owners remain canonical: hook timing stays `template_project/.claude/ukit/runtime/hook-telemetry.mjs`; execution completion remains ledger; decision agent remains `src/decision/*` and installed mirror; local learning remains `src/diagnostics/*`, `src/learning/*`; memory remains `src/core/memory/*` under queued memory plan. Introduce a *single* semantic observability adapter and recorder beneath/alongside these owners, not an alternate execution gate. Source modules proposed under `src/core/observability/{schema,emit,privacy,segments,analytics,support,evaluation}/` with installed standalone mirror only where required; confirm import/package graph before naming real files. CLI diagnostic API optional for maintainers (`ukit trace`, `ukit stats`, `ukit doctor behavior`), not a prerequisite for end-user support. `manifests/platform.full.yaml`, `src/core/{runtimePaths,userPaths,runInstallPipeline,uninstall}.js`, installed templates, docs registry, and artifact tests may need integration. UI: filesystem README + CLI; no web dashboard. Remote API: N/A. SQLite: possible rebuildable analytics index only after JSONL benchmark/packaging gate, not mandatory raw store.

## 7. Data model and invariants

Logical envelope proposal (not a current API): `{record_type, semantic_name, schema_version, record_id, trace_id?, span_id?, parent_span_id?, execution_id?, session_id?, project_ref?, project_instance_ref?, boot_id, writer_id, sequence, wall_time_utc, monotonic_ns?, importance, privacy_class, payload}`. `trace_id` identifies one execution; spans have start/end monotonic and status; events are instants. IDs random/opaque and never derived from secret/path. `origin` and `measurement_source` distinguish fact/metric/evaluation/decision and measured/estimated/unknown. IDs and cohort refs in support are bundle-local pseudonyms; linkability across sent bundles requires explicit separate consent. A standalone project's alias must not claim another project's events; support projection drops ambiguous identity instead of joining by basename.

Minimum registry starts small: execution.{started,completed,failed,blocked}, tool.{started,completed,failed}, model.{started,completed,failed}, cache.{hit,miss}, verification.completed, context.item.injected, decision.made, telemetry.{dropped,recovered,redacted}. Operation spans handle durations. Error/wait/reason vocabularies have code + definition and unknown-code handling, no free-text grouping. Versions include semantic schema, interchange format, digest, redactor, sampling, producer/UKit, policy, evaluator and available host/model/tokenizer; absent host revisions remain unknown. Confidence always typed (`HEURISTIC`, `STATISTICAL`, `EVALUATOR`, `CALIBRATED_MODEL`, `MODEL_SELF_REPORT`) and not an instruction authority.

Private canonical segments append redacted facts only, with writer/boot sequence, segment metadata/checksum and recoverable tail. Derived index/metrics/digests rebuild from *retained* canonical facts, not from expired/deleted data; historical aggregates declare the window and loss. Immutable raw means append-only until retention/deletion; user deletion/retention wins over immutability. Derived `telemetry_complete=false` if sampled/dropped/host blind spots; distinguish instrumentation coverage from persisted-event completeness.

## 8. API contract (proposed, not yet implemented)

`emit(record: SemanticRecord): EmitResult` returns accepted/dropped reason; NEVER throws into task execution. `startSpan(trace, operation)`/`endSpan(span, status)` produce consistent parent links and duration when observable; do not fabricate a model span from hooks without corresponding host event. `projectSupport(snapshot: SanitizedSnapshot): ProjectionResult` takes ONLY safe typed output from sanitizer (not raw segment path). `readInterchange(bundle): ValidatedBundle` rejects incompatible major format; unknown optional fields preserved/ignored when safe. Exact signatures/owners fixed after inventory before tasks become `ready`.

## 9. User-visible behavior

Support folder tells user what metadata may be inside and how to share it; cannot promise zero privacy risk or automatic transmission. Include last projection timestamp, lag and known gaps; unsupported platform or permission denial yields actionable status but no raw fallback. The user may disable projection without disabling runtime correctness. User may inspect/delete support folder; reinstall respects user-owned contents/foreign files and avoids overwrite/delete of unowned data. A manual support refresh may be optional but never required in normal flow.

## 10. Edge cases

Hard kill while writing; queue overflow; disk full/unwritable Documents; symlink at expected support path; path/PII/secret embedded in exception/command/feedback; imported malicious archive; clock skew/writer restarts; parent span missing; missing host usage; mixed versions; uninstall/update/project rename/worktree; concurrent projections; sampling denominator drift; OS Documents path absent/unresolvable; stale support material after privacy-policy update; user deletes support folder; headless host; slow/network filesystem. Failure must degrade with a typed gap and avoid exporting unsafe data; critical runtime security gates remain independent.

## 11. Test matrix

Synthetic trace contract/compatibility (`tests/core/observability/schema.test.js` proposed); privacy redaction corpus and export scan (`tests/core/observability/privacy.test.js`); queue/kill/recovery/rotation (`tests/core/observability/recorder.test.js`); adapter reconciliation (`tests/core/observability/adapters.test.js` + existing ledger/route/decision suites); rebuild/percentiles/critical path (`tests/core/observability/analytics.test.js`); support atomicity, path ownership and size (`tests/core/observability/support.test.js`); hostile import (`tests/core/observability/import.test.js`); outcome/evaluation guardrails (`tests/core/observability/evaluation.test.js`); package/artifact and source↔mirror parity (`tests/integration/packageArtifact.test.js`, consistency suites). Names are planning targets; planner must reconcile test map at activation.

## 12. Acceptance criteria

A synthetic happy trace + retry + failure + dropped-event + secret fixture round-trip semantic validation and support projection without leakage; analytics rebuild produces equivalent metrics on retained input; unsupported/missing model tokens say unknown; support view stays under cap across restart and never contains raw paths/prompts/feedback/tee; user can zip folder without terminal; observed quality floor not worsened in a controlled evaluation before any default policy change; instrumentation benchmark demonstrates acceptable overhead on supported engines/FS with specified variance. Each phased gate in PLAN must pass independently; no v1 claim of full-host coverage.

## 13. Migration, deployment and rollback

Read-only adapters consume existing ledger/route/feedback/learning with explicit provenance; no wholesale legacy migration into canonical telemetry or support. Feature flags per recorder/projector/evaluator; enable shadow first; do not resurrect retired raw data. Keep config ownership under UKit runtime config and preserve user-owned files. On privacy regression, halt projection and invalidate/regenerate old support snapshots; on writer issue turn off recorder without breaking hooks. Schema readers understand old supported major or fail explicitly; derived index rebuild is recovery, not mutation of canonical facts. Releases touching shipped behavior follow npm publish parity rule; queued docs alone require no release.

## 14. Open questions and conservative defaults

| Question | Default pending evidence | Decision gate |
|---|---|---|
| Canonical location/ownership? | private project-local existing `.ukit/storage` initially; OS-user cross-project only after memory identity/uninstall review | DF-00/DF-03 path audit |
| Encoding/writer? | simple append JSONL + bounded batch prototype; no always-running daemon | overhead, crash/FS tests |
| SQLite/FTS? | no new canonical DB; derived SQLite only if benchmark wins and Node/package/FS compatible | DF-06 ADR |
| Documents path? | OS-native resolver, explicit unresolved state; no invented path | platform/permissions matrix |
| Always safe to share? | aspiration conditional on leak tests; projection stops closed on unknown sensitive payload | DF-04/DF-08 |
| Trace/project identity? | opaque correlation local; bundle-local pseudonyms; ambiguous aliases not joined | queued memory W1 + DF-00 |
| Token/quality availability? | UNKNOWN until host/provider/independent outcome evidence | host matrix + evaluator rubric |
| Retention/caps/SLO numbers? | bounded prototype configurable, freeze measured defaults only after cohort/FS benchmark | DF-03/DF-09 |
| How often projection updates? | asynchronous best effort, failure-triggered promotion; report lag | DF-08 overhead + UX |
| Experiment traffic/data sharing? | synthetic/local-first; real user sharing explicit, no upload | DF-10 ethics/privacy gate |

## 15. Review checklist

Check no duplicate owner or unshipped `src` import in installed hook; no adviser number passed off as baseline; no inferred provider billing/quality; no untrusted content sent to model as instruction; no raw bytes in support; every phase has test and rollback; UKit memory, pstack and C53 dependencies remain visible; work is queued until canonical task gate. Architecture choice: semantic contract before storage; deterministic analysis before AI; quality guardrails before token/latency promotion.
