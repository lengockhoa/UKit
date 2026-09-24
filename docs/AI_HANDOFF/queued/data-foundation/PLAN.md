# PLAN — Data Foundation & Flight Recorder (queued; proposal adapted to UKit)

> 2026-09-24 · Baseline source observed: 3.0.3; active C53 in Phase I3 may alter source before execution. Architecture/roadmap only; no source implementation, benchmark, npm publish or claims of improvement in this turn. `SPEC.md` is the normative target; `INDEX.md` and `tasks/DF-*.md` are planning blueprints, not `TASK-xxx` ready. Advisor's 120-section proposal is an idea backlog, not a 16-phase waterfall requirement.

## 1. Intent, context and program fit

The owner requests a complete classical UKit handoff (spec→plan→tasks→gates), informed by the entire UKit runtime and roadmaps. Objective: improve *correct accepted work per token and minute*, not merely add logs. Collect sufficient privacy-safe, interpretable facts to support failures, measure costs/outcomes, run controlled experiments and accumulate decisions daily. Capacity/task count is not the constraint; trustworthiness, host visibility, installation portability, safe support sharing, and reproducible causal evidence are constraints. The supplied advisor proposal is accepted as research input, not as present UKit behavior or validated thresholds. No user decision is needed to draft this queued plan; unresolved implementation details have conservative defaults in SPEC §14 and measurement gates.

Live precedence: C53 (`docs/AI_HANDOFF/RUN.md`, `ACTIVE.md`, `INDEX.md`) is an in-progress full-source audit/release; it owns source/release/state until closure. `queued/ukit-memory` W0→W6 remains its own future plan, with project identity, read eligibility, safe mutation and data lifecycle as cross-dependencies; coordinate baselines and identity/privacy, do not copy its storage migration. `docs/pstack/V3_RESHAPE.md` supersedes old pstack ROADMAP/DAG; `docs/pstack/STATUS.md` reports M01–M07 implemented but decision stage remains off/shadow pending evaluation. `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` is plan-only with PT-00 benchmark gate: use its experimental rigor/quality-floor discipline, not upstream cost-saving percentages. Documentation roadmap rows may be stale relative to C51; use source/tests/HISTORY, not duplicate delivered docs work. Existing `docs/AI_HANDOFF/RULES.md` demands 15-section SPEC, Plan §1–§6 with TDD, task files <80 lines, exact interfaces before ready, test selection by tests-map and full `yarn test` each wave boundary.

### Evidence-based gap matrix (as of read-only source inspection)

| Capability | Existing owner/behavior | Missing or must measure; integration decision |
|---|---|---|
| Hook timings | `template_project/.claude/ukit/runtime/hook-telemetry.mjs` allowlisted JSONL, rotated/swept | per-hook only; instrument via adapter, don't create parallel hook timing writer. Verify hot deadline/FS. |
| Execution evidence | installed `execution-ledger.mjs`, route audit, `src/diagnostics/routeOutcomes.js` join | selective tool classification and receipts; no universal span graph. Preserve completion gate; attach safe reference, not raw copy. |
| Output/tokens | `src/core/output/index.js` + installed output-compression, `src/core/token/index.js` chars/4 | savings estimates and bounded history, not actual input/cache/provider tokens; label estimated and unknown. Tee can hold raw output, never support export. |
| Learning/quality | `feedbackEvents`, `failurePatterns`, `skillAccuracy`, `src/learning/tuning.js` advisory `applied: []` | rescue/writeOk proxy is not answer correctness; explicit evaluator provenance, user correction only when observable; no automatic config writes. |
| Decision | `src/decision/*`, route shadow/receipt, preflight host acknowledgment | off/shadow mostly; a receipt is not proof of applied action. Reuse decision IDs/reason codes where semantically aligned, do not force agent calls for logging. |
| Memory & retrieval | typed memory v2/user layer, retrieval/cache, `src/core/codeintel/retriever.js` lane JSONL | missing unified context provenance/outcome research; coordinate W0/W1, no new memory graph or user DB here. Existing lane data contains paths. |
| Storage/support | project `.ukit/storage` plus generated caches, `ukit doctor/metrics`, manifest install | no automatic sanitized OS Documents support materialized view; path/ownership/uninstall/permission research required. Local-only ≠ shareable. |
| Documentation/release | docs registry, source/installed mirrors, package artifact, npm-first release | new docs in queued handoff must not mutate active state; runtime work requires mirror/package tests and real npm publish for bumped version. |

Evidence pointers and confidence: see SPEC §1 and §6, `docs/UKIT_INTERNALS.md`, `docs/pstack/STATUS.md`, `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md`, `docs/AI_HANDOFF/RUN.md`. These are source excerpts + docs, not perf baselines; re-inventory after C53.

## 2. Scope and architecture

### Value chain and north-star scorecard

Capture `observed` → deterministic `derived` → versioned/evidence-linked `evaluated` → controlled `decision/experiment` → verify post-release, while support projection is a separate sanitized view. Primary gate: task success/quality as evaluated by objective tests + human-reviewed golden outcomes where possible; guardrail false authority, security, verification depth and failure/correction. Conditional costs: `latency_to_success`, `tokens_to_success`, retry count, cache efficiency, context composition, provider-known usage. Every ratio carries numerator/denominator, cohort, coverage, provenance and confidence. When only proxy exists, name it (`writeOk_rate`, `correction_observed`) and do not assert quality improvement. Multi-objective Pareto comparisons preferred to one permanent utility score. Daily self-improvement means local deterministic compaction/opportunity detection and maintainer review, not daily autonomous mutation or remote upload.

### Boundaries / diagrams

```
Existing host hooks/router/ledger/decision/learning (own their behavior)
     | supported observable metadata, allowlisted; no raw prompt/tee
     v
privacy gate → semantic adapter → bounded recorder → private canonical facts
                                                 |             |
                                            derived analytics     retention/deletion
                                                 |
                      digests/fingerprints/benchmarks/opportunities
                                |                |
                        second privacy gate    offline evaluator/optimization KB
                                |
                        OS Documents/UKit Support (snapshot; no raw data)
```

Stable semantics: trace/span/event/cause IDs; layer provenance; reason definitions; token source; missing coverage; privacy/identity; schema/format compatibility. Physical encoding, compression, caps and index are replaceable after benchmarks. Existing ledger remains execution truth for its completion policy; telemetry does not block it. Memory remains knowledge for future work, not trace history. Code index stays code index. Selection/application receipts are distinct (`shadow` not applied). Project logical identity must not be pathname and must not be invented from repo name; W1 memory identity can be shared only after ownership contract validated. User Documents path is support surface, **not** canonical state.

### Trade-offs and decisions

| Choice | Alternative A | Alternative B | Recommendation / reversal trigger |
|---|---|---|---|
| Add recorder vs extend scattered JSONL | unify by adding fields to each owner (low change; poor comparability) | one semantic adapter + bounded writer (new code; consistent trace) | adapter feeding one new canonical stream, coexist read-only with existing owner logs; rollback by flag. |
| Canonical private scope | project-local `.ukit/storage` fits current install but cross-project support requires projection across roots | user-global store eases support but raises identity, ownership, uninstall, permission/FS risk | project-local prototype; decide user-global after memory W1 and OS path spike. |
| Hot encoding | append JSONL easy recovery/audit, larger footprint | compact binary lower bytes, harder tooling | JSONL prototype; measure overhead before encoding change. |
| Analytics | stream aggregate/JSON index simple but query-limited | SQLite derived index fast cohorts, portability/WAL/packaging cost | deterministic stream digest first; derived SQLite only if benchmark and platform gate pass. Never make it canonical by default. |
| Provider telemetry | hook metadata only (portable, incomplete) | host/provider usage integrations (richer, variable semantics) | capability matrix with unknown fallback; integrations per engine behind parity gate; no fake calls. |
| Support content | small plain Markdown/JSON/JSONL easy AI read, stronger cap | compressed nested archives store more, inaccessible to some readers | plain bounded snapshot first; compress only if verified AI ingestion and privacy scans pass. |
| AI evaluation | synchronous model each trace (cost/latency/privacy) | offline compact evidence packet (delayed diagnoses, controllable) | offline/on-demand; deterministic opportunity ranking daily. |
| Optimization policies | automatic mutation fast, Goodhart/rollback risk | recommendation→replay→canary→ship controlled | controlled staged promotion with quality floor, no autonomous default in first releases. |

## 3. Phased approach and implementation backlog

`DF-*` labels are proposal IDs, not live handoff task IDs. Every task has a file under `tasks/`; activation planner assigns canonical IDs and exact API/test paths, may split further with disjoint owner files. Horizontal privacy/deletion/portability tests accompany each wave, not deferred until after data capture. Suggested ownership seams: schema+adapter; recorder; analytics; support; evaluation — no two same-wave writers to shared config/manifest. Gate closures use independent reviewer/model per RULES.

| Wave/gate | Input → deliverable / task blueprint | Exit evidence; rollback |
|---|---|---|
| W0 G0 Inventory/baseline (DF-00, DF-01) | C53 closed, source SHA, memory W0 shared dataset → reader/writer/host capability map, synthetic golden traces and metric definitions/baseline, threat model, ADRs | Source/installed hook/route/ledger/decision/feedback/memory map complete; missing visibility explicit; test harness repeated, variance recorded. No runtime enablement to roll back. |
| W1 G1 Semantics + privacy (DF-02, DF-03) | G0 → versioned envelope/registries/trace fixtures plus pre-persistence privacy classifier/redactor, compatibility test | synthetic traces represent success/retry/crash/unknown; no secret corpus leaks; governance/units/deprecation validated. Flag off, no producer migration. |
| W2 G2 Recorder + durability (DF-04, DF-05) | G1 → bounded emit/queue/writer and integrity/recovery/rotation/retention; minimal observer adapter | overhead benchmark on relevant host, no hook hang/unsafe file sync; kill/disk full/backpressure tests; hard cap and explicit gaps; rollback `recorder=off`. |
| W3 G3 Measurement/analytics (DF-06, DF-07) | G2 → parsers/rebuildable index or stream aggregates, provenance/context/token/latency adapters, digest | deterministic rebuild vs canonical retained facts, unknown usage not 0, critical-path parallel test and cohort denominators; staged `shadow`; rollback derived cache/index without touching facts. |
| W4 G4 Support (DF-08, DF-09) | G3 + privacy gate → cross-platform path/ownership and sanitized atomic projection with UX/readme/import safety | zip 1-folder nontechnical test; secret/path scan, size/age/lag coverage, multi-project ID and hostile zip tests; disable projector and invalidate unsafe snapshots. No auto-upload. |
| W5 G5 Improvement evidence (DF-10, DF-11) | G3/G4 → fingerprints/opportunity detection, outcome/correction evaluation, benchmarks/replay | golden corpus + negative cases, task/cohort stratification, synthetic perturbation detection, replay fidelity stated; no automatic policy change. |
| W6 G6 Closed-loop & rollout (DF-12, DF-13) | G5 → optimization KB + optional AI evaluator, staged controlled experiments, release gates | findings evidence-linked with alternative explanations; pre-registered quality floor and latency/token comparison, kill switch, cross-engine/package/security/perf review; release npm parity if version bumps. |

Critical path: C53 close → DF-00/01 → DF-02/03 → DF-04/05 → DF-06/07 → DF-08/09 → DF-10/11 → DF-12/13. Parallelizable after gate: semantic fixtures and privacy classifier; analytics index and source adapters (different files); support path resolver and threat tests; benchmark corpus and deterministic fingerprint rules. Support view is P0 product objective, but **not** before the recorder/privacy can prove it won't expose current raw content. Do not wait until advanced AI evaluator to deliver useful support. Queued memory W0 aligns G0; memory W1 identity dependency gates cross-project support; memory W2 lifecycle informs project deletion/research retention but observability must not perform memory mutations. If memory schedule lags, maintain per-project canonical scope and conservative unlinked support; never silently join projects by path/name.

### Deliverable floor per stage

G0 writes architecture ADR + provenance/coverage glossary, source capability matrix, privacy threat model and benchmark protocol. G1 emits schema registry + reason-code governance + synthetic fixtures + validator; only now freeze stable semantics. G2 recorder and tests/bench; G3 deterministic digest, versioned metric definitions, replaceable analytics strategy; G4 stable portable interchange contract and user-friendly support view, including import safety; G5 benchmark/replay/evaluation corpus and opportunity catalog; G6 optimization lineage, optional AI findings contract, controlled promotion/rollback. Files under `schemas/` and `src/core/observability/` are *proposed* after re-inventory; source+installed template parity has single owner per implementation wave.

## 4. Test plan (TDD-style, release-gating)

Each task blueprint includes a happy path and at least two unrelated edge types, test file and command. Implementer runs RED-before-code (for new behavior, failing new test) → GREEN → scoped verification; reviewer different model reruns. Activation planner reads `.cache/index/tests-map.json`, maps each actual source file to tests; installed hooks/mirrors use `tests/hooks/`, `tests/index/`, `tests/consistency/*Parity*`, manifests use `tests/manifest/`; if none, `yarn test:release-core`. Full `yarn test` at every wave/cycle boundary per RULES. No broad test claim in this proposal. `package.json` currently has no lint/typecheck scripts; state `N/A (absent)` unless changed by activation. Repo tests are Vitest `yarn vitest run <test files>`; `yarn test` full. All fixtures synthetic, include fake secrets, dangerous paths, duplicate IDs, malformed records, corrupted tails, cross-project collisions, absent provider tokens, atypical unicode and injection prose. Assert on actual artifact bytes, not just redactor function output.

Measurement protocol: define unit, denominator, missingness and cohort before experiment; run paired corpus with fixed revision/environment/config and repetition for variance; quality measured by golden verification/forbidden mistakes and human-reviewed cases, not prose equality. Collect model/provider usage if genuinely exposed, else `UNKNOWN`; use estimated token budget for comparison only, never billable-cost claim. Time includes user correction/retries where observable. Compare p50/p95/p99 and critical path, bytes/trace/day, CPU/heap and hook event-loop delay; caps and latency targets determined from W0 hardware/workloads/FS, not copied from advisor examples. Trigger abort/rollback if security leak, outcome regression, hard cap failure, hung hook, or unaccounted critical drops. Test cleanup and archived support invalidation when redaction version changes.

## 5. Verification commands and gates

At planning-only review: `git diff --check`; `git status --short`; confirm active `RUN.md`/`ACTIVE.md` unmodified by this work; inspect handoff docs for broken links/task coverage. At activation and on each task: `yarn vitest run <resolved targeted test files>`; lint/typecheck N/A while scripts absent; `yarn test` at wave boundary; `yarn test:artifact` and `npm pack --dry-run --json` when touching shipped code; `yarn docs:render:check` for rendered docs; `yarn release:verify` before publishing. Run actual performance/fault benches separately with recorded commands and clean synthetic dataset. Cross-platform/target-filesystem tests required before claiming broad support; local macOS-only pass is not cross-platform proof. Risky privacy/import tests use independent review. Release entails version bump→dry-run→real npm publish in same cycle→`npm view` parity, Git/tag as required; a planning-only document does not trigger release policy.

G0 verifies evidence inventory, measurement rubric and known unknowns; G1 schema/secret fixtures pass; G2 safety/overhead/recovery/retention pass; G3 derived rebuild, provenance and trace completeness pass; G4 privacy+UX+size+import path pass; G5 objective quality and replay limitations documented; G6 controlled experiment guardrails and rollout/rollback passed. Failure of a gate keeps dependent tasks queued (does not mean stop work on independent slices); choose a simpler safe branch and record ADR. Exact numeric budgets are decisions after G0, with nonnegotiable zero forbidden synthetic secret leakage and zero false claim that unknown = 0.

## 6. Acceptance, risk, non-goals and handoff protocol

Final value proof: UKit can explain what it observed and what it could not; locate trace bottlenecks, wasted-action *candidates*, context provenance and cache effects; a user can share one bounded sanitized support folder without terminal; engineers can compare a new policy against stable baseline with correctness guardrails, attribute relevant changes, revert and record lessons. No “daily improvement” claim unless experiments actually show maintained/increased quality and lower measured work/tokens/latency in comparable cohorts. Examples in advisor doc remain hypotheses, not UKit savings.

Top risks: (1) privacy leakage from existing paths, free feedback and tee outputs — strict allowlist + double redaction + artifact scan + invalidate unsafe old views; (2) host data blind spots/Goodhart — coverage/provenance unknown, independent objective quality tests + cohort stratification; (3) recorder/support I/O on hook deadline or SMB/OS path — bounded queue, no sync fs, explicit fallback, target FS benchmark, hard cap/kill switch. Additional: project identity drift/cross-project merge; failure to persist critical tail; archive import as prompt injection/path traversal; retention/deletion promises exceeding UKit ownership; plugin/template parity and uninstall data loss. All are gates rather than post-launch polish.

To activate: after C53 archive, run fresh index and source audit; read only this HANDOFF + PLAN sections and current code; reconcile queued memory/pstack/Ponytail; allocate exact canonical `TASK-xxx` files under active handoff with RUN/INDEX ownership, stable actual signatures, narrow tests and waves. Do not copy these blueprint IDs to `ready` blindly. Review SPEC independently, revise assumptions with evidence, then implement end-to-end to the cycle's exit. No changes to current active handoff in this queued planning turn.
