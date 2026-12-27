# Worklog archive (rotated from docs/WORKLOG.md)

## 2026-09-24 — Cycle C63: decision-first-runtime G1 (event/operation contract, omp-scoped)

- **Contract** (`src/core/agentRuntime/contract.js`): CONTRACT_VERSION=1, OPERATION_STATES/TERMINAL_STATES, validateTransition (invalid_transition/terminal_reentry/unknown_state/stale_owner via ctx.fencingEpoch), validateSemanticEvent (bounded safePayload, never throws), validateRetry (unsafe classes + unknown → retry_unsafe), validateEventOrder (dup/out-of-order seq), isTerminal. 33 tests.
- **Event store** (`eventStore.js`): JSONL journal + guarded state; register-before-start structural; all 5 crash windows tested (orphaned continuation, truncated tail, state-write gap replay, idempotent re-delivery, atomic fail-closed migration); migration 3× byte-identical.
- **Flag** (`runtimeConfig.js`): `decisionRuntime.contract` pinned, off default, malformed→off; absent → zero agent-runtime dir writes (parity asserted).
- Storage ADR: JSONL+guarded-files prototype chosen; SQLite deferred. omp-scoped per G0 verdict.
- 4/4 approved (0 fix rounds); pushed f4080242. G2–G7 remain queued.

## 2026-09-24 — Cycle C64: decision-first-runtime G2 (owned supervisor, omp-scoped)

- **Artifacts** (`artifacts.js`): bounded output writer — caps, sha256 digests, lifecycle, ENOSPC typed ArtifactError, close fsyncs partial.
- **Liveness** (`liveness.js`): pure classifier — silent_live vs stall vs timeout vs exited; timeout dominates; malformed→conservative silent_live.
- **Supervisor** (`supervisor.js`, 508 lines): createSupervisor — owned-only spawn, (pid,startTime) fence, serialized transition chain per op, cancel via -pgid group kill, wall timeout → cancel_pending→cancelled, disableLaunches/enableLaunches kill switch (typed refuse, zero writes, evidence preserved), reconcile() delegates to recovery.js. Fix round: real impl recovered after copy-back race overwrote it with stub.
- **Recovery** (`recovery.js` + `decisionRuntime.supervisor` flag): reconcileOwnedOperations — start_unconfirmed/orphan_possible/live_mismatch/exited_unconfirmed/launch_disabled/stale_owner + idempotent terminal backfill; flag off default; zero spawn/kill proven by spies.
- 4/4 approved (1 fix round: TASK-003 impl restored); pushed d646eb5e. G3–G7 remain queued.

## 2026-09-24 — Cycle C67: decision-first-runtime G5 (adapters/context/quality, omp-scoped)

- **Adapters** (`adapters.js`): generic + Vitest selected parser; raw bytes only via artifactRefs; secret lines redacted; indeterminate never passed.
- **Context** (`context.js`): frozen BoundedContext; byte budget incl. framing; eligible() gate per record; stale→omitted, unverified labeled+quoted; omissions always recorded.
- **Completion gate** (`completionGate.js`): precedence FAILED>FIX_REQUIRED>MORE_EVIDENCE>PASS; modelJudgment 'pass' never overrides failed checks, non-pass downgrades; vmStatus failed→FAILED, recovery_required→FIX_REQUIRED; frozen verdict.
- **Quality shadow** (`qualityComparison.js`): pure replay vs recorded ledger — agree/stricter/looser/unverifiable kinds; stricter counted in falsePassBlocks; 4 pinned flags decisionRuntime.{adapters,context,completion,quality} off default.
- 4/4 approved (0 fix rounds); pushed 00da5f04. G6–G7 remain queued.

## 2026-09-24 — Cycle C68: decision-first-runtime G6 (selective optimization, omp-scoped)

- **Promotion** (`promotion.js`): caller-wait policy — frozen typed foreground reasons; handle only for long-class non-critical ops; pure deterministic.
- **Resource policy** (`resourcePolicy.js`): critical always emit; progress coalesce/defer with bounded maxDeferMs; unknown/malformed→emit (no drop); frozen result.
- **Flag wiring** (runtimeConfig `decisionRuntime.promotion|resourcePolicy` + supervisor/scheduler consults): shadow = evaluate + bounded in-memory receipts (128 FIFO, never fs); throw/malformed → deterministic fallback; stage resolved per call; off-path byte-identical.
- **Evaluation gate** (`evaluation.js` + `decision-runtime-variant.mjs` + g6-preregistration.md + g6-variant-report.json): paired A/B, pre-registered non-inferiority floor (forbiddenFailures=0 hard gate, score≥baseline−0.05, p95≤baseline) signed before variant run; --runs 9 verdict=non-inferior = rollback-standing (flags stay off); no chars/4 estimates, tokens UNKNOWN.
- 4/4 approved (0 fix rounds); pushed a9a96ce5. G7 remains queued (final).

## 2026-09-27 — C83 pstack→UKit playbook advisor study (docs-only)

- Cycle C83: 11 research/spec tasks, all approved (2 fix rounds). Deliverables in `docs/pstack/c82/`: GROUND_TRUTH_AUDIT, TELEMETRY_MEASUREMENT, GAP_ANALYSIS (13 mechanisms), PSTACK_PLAYBOOK_CENSUS (23 playbooks → 9 adopt/6 merge/8 defer), UKIT_PLAYBOOK_ARCHITECTURE_SPEC (15 work groups, contracts, review policy, cross-check matrix), UKIT_PLAYBOOK_TASKS (BL-001..033), UKIT_PLAYBOOK_DRAFTS, EVAL_MATRIX, INTEGRATION_MATRIX, UKIT_PLAYBOOK_ROADMAP (6 phases), ADVISOR_REPORT.
- Fresh measurements: telemetry 3,934 records; memory v2 57; route↔outcome join 25.7% (9/35); started→terminal 1.4%.
- Key correction: router DOES integrate playbook files via resolveWorkflowPolicy (route-task.mjs:5584) for 2 builtins — earlier "no router integration" claim fixed.
- Owner directives folded: default-on shipping, UKit-as-decider, speed+cost+quality, fix-loop→unic-decision escalation, session-history routing.
- No product code changed.

## 2026-09-27 — C84 playbook backlog P1+P2 implementation

- Cycle C84: 9 tasks (BL-001..012 mapped), all approved, 1 fix round. Real product code shipped:
  - Codex capability probes (scripts/probe/, hostCapabilities honest cells, review-lane ADVISORY-REACHABLE)
  - Route-audit schema fix (routeFingerprint/skillIds) + ring spill→segments (ledger parity)
  - Session-boot live emit (observability-emit hook, src+mirrors+omp bridge)
  - Shared route resolver (src/index/routeResolver.js + mirror) ending router split-brain; schema-off byte-identity
  - outcome.observed terminal emitters (receipts+stop-verdicts+resumable, codex enforcement=advisory)
  - Codex advisory-fallback contract (doctor codex-surface section, engineConformance pins)
  - Playbook registry (src/index/playbookRegistry.js + mirror) + playbookId route emission + investigation.md — fixture precision 13/13
  - small-feature.md fast path (path/fastPathKind emission, playbook-finding receipt kind)
  - bug-fix merge pass + completion predicate (repro-before/after + root cause required; unreproducible→INCONCLUSIVE)
- Pushed to main through 41d38392. Mirrors synced (267 targets clean).

## 2026-09-24 — Cycle C65: decision-first-runtime G3 (decision scheduling, omp-scoped)

- **Filter** (`src/decision/runtimeFilter.js`): deterministic pre-filter — terminal→local_transition/critical, progress coalesced by opId+class, stalled/timeout→policy or runtime.stall_action.v1, ambiguities→runtime.wake_needed.v1, permission/input→escalate, malformed→ignore.
- **Scheduler** (`src/decision/runtimeScheduler.js`): 3-tier queue — critical bypasses bound/coalescing; progress latest-wins coalescing; typed queue_full/fallback; throw→invalid, timeout→timeout; close() clears timers, DrainReport.
- **Decide** (`src/decision/runtimeDecide.js` + registry runtime family): model called only for registered model_decision keys (spy-verified); all failure modes → frozen conservative fallback; DECISION_KEY_PATTERN allows snake_case; `decisionRuntime.scheduler` flag off-default.
- **Measurement** (`scripts/measure-decision-gateway.mjs` + inventory/g3-gateway-measurement.{json,md}): live probe — gateway reachable but rejected all 20 tool-batch calls (endpoint-rejected) → availability=unavailable, cost=unknown, latencies null; honest no-fabrication verdict.
- 4/4 approved (0 fix rounds); pushed 57fa2eae. G4–G7 remain queued.
