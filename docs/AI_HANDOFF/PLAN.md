# PLAN — C65 decision-first-runtime G3 (DR-05 decision scheduling)

## 1. Intent and scope

Implement the G3 decision-scheduling layer on top of G1 contract/eventStore
and G2 supervisor: a deterministic pre-filter that decides known signals
locally (zero model calls), a bounded priority scheduler that coalesces
progress bursts without ever dropping terminal/failure/permission events,
small registered semantic decisions routed to the configured `unic-decision`
gateway via the existing `src/decision/client.js`, and a typed conservative
fallback on timeout/invalid/low-confidence/unavailable. Gateway cost and
latency are measured into `inventory/g3-gateway-measurement.*`, not assumed.
omp host surface only per `inventory/g0-verdict.md`. `off` default via
pinned flag `decisionRuntime.scheduler`. Baseline: package 3.0.8, main @
27fe9bf5. Non-goals per SPEC §3: no G4 VM, no G5 adapters, no new model
client, no default enablement.

## 2. Approach and file ownership

New modules under `src/decision/` beside the existing
client/registry/protocol/statePacket:

- `runtimeFilter.js` — pure `classifyRuntimeEvent`: event/observation →
  local action | model_decision | escalate, with priority tier and
  coalesceKey. No I/O, no config.
- `runtimeScheduler.js` — `createScheduler`: 3-tier queue (critical /
  decision / progress), coalesce window, maxQueue bound (critical bypasses),
  serial drain through injected `decideFn`/`emitFn`. Injectable clock.
- `runtimeDecide.js` — `createRuntimeDecider`: one ambiguous item →
  `client.requestBatch` → schema-validated TypedDecision; every failure
  mode → typed conservative Fallback per frozen map (SPEC §4). New
  `runtime.*.v1` registry entries live here via `registerDecision`-compatible
  catalog passed in — no mutation of shipped `DECISION_REGISTRY` in-place
  unless additive-append is the established pattern (registry is frozen;
  use `createDecisionRegistry([...DECISION_REGISTRY, ...RUNTIME_DECISIONS])`
  at wiring time and export `RUNTIME_DECISIONS` for tests).
- `runtimeConfig.js` — add `decisionRuntime.scheduler` stage (default `off`)
  in the existing per-key validation loop beside `contract`/`supervisor`.
- `inventory/g3-gateway-measurement.{json,md}` — probe evidence artifact.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 (runtimeFilter.js: pure classifier, priority tiers, coalesce keys) + TASK-002 (runtimeScheduler.js: bounded queue, coalescing, critical-never-dropped, stats) | TASK-001 owns `src/decision/runtimeFilter.js` + `tests/decision/runtimeFilter.test.js`; TASK-002 owns `src/decision/runtimeScheduler.js` + `tests/decision/runtimeScheduler.test.js` — disjoint, parallel-safe. TASK-002 defines its own injected `decideFn`/`emitFn` seams so it does not consume TASK-001's output; test fixtures construct classified items literally per SPEC §4 shape |
| W2 | TASK-003 (runtimeDecide.js + runtime.*.v1 registry entries + `decisionRuntime.scheduler` flag wiring + parity) + TASK-004 (gateway measurement script/probe → inventory artifact) | TASK-003 owns `src/decision/runtimeDecide.js` + `tests/decision/runtimeDecide.test.js` + `runtimeConfig.js` diff + `tests/decision/flagOffScheduler.test.js`; TASK-004 owns measurement tooling + `docs/AI_HANDOFF/inventory/g3-gateway-measurement.*` — disjoint |

W2 depends on W1 only for the shared classified-item shape frozen in
SPEC §4 (fixture literals suffice — no code dependency), so both waves are
internally parallel and W2 may start once SPEC §4 shape is agreed (it is
frozen here). TASK-003 consumes existing `createDecisionClient` —
unchanged file.

## 4. Test plan (TDD)

Each task: ≥1 happy + ≥2 distinct edges, named test files, RED→GREEN with
real RED_OUTPUT. Location: `tests/decision/` (convention already exists).
Full `yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).
Injectable `now`/`transport`/`decideFn` everywhere — no real sleeps >50 ms
in unit tests; coalesce windows driven by fake clock.

G3 fault matrix (SPEC §5): zero transport calls for known signals (spy);
1,000-burst coalescing with terminal interleaved; `queue_full` on
non-critical overflow while critical accepted; decideFn timeout →
`code:'timeout'` Fallback and drain continues; decideFn throw → `invalid`;
circuit-open `unavailable`; low-confidence → conservative action per frozen
map; flag absent/malformed → `off`, zero `.ukit/storage/agent-runtime/`
writes, sibling flags unaffected.

## 5. Verification Commands

```bash
yarn vitest run tests/decision/runtimeFilter.test.js tests/decision/runtimeScheduler.test.js
yarn vitest run tests/decision/runtimeDecide.test.js tests/decision/flagOffScheduler.test.js
yarn vitest run tests/decision/   # regression over client/registry/protocol/statePacket
yarn test   # wave boundary
```

## 6. Acceptance criteria

- Known signals never reach the gateway (transport spy = 0 calls).
- Terminal/failure/cancel/permission events never dropped or coalesced —
  proven under 1,000-item progress burst with interleaved `failed`.
- Every gateway failure mode yields a typed conservative Fallback; zero
  unhandled rejections; fallback map matches SPEC §4 exactly.
- Flag `decisionRuntime.scheduler` pinned single key, `off` default,
  malformed → `off`; `contract`/`supervisor` stages unaffected.
- `g3-gateway-measurement.{json,md}` contains real probe data or recorded
  `unavailable`/`unknown`; no fabricated cost/latency numbers.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR per task.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C64 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = G3 only (no G4 VM/G5 adapters); omp-scoped per G0;
deterministic-first (known signals → zero gateway calls); terminal events
never dropped; bounded fallback map frozen; gateway measured not assumed;
scheduler independently disableable via pinned `decisionRuntime.scheduler`;
waves ≤2 parallel with disjoint file ownership (W2 parallel-safe via
frozen SPEC §4 shape, not code dependency); every task has happy + ≥2
distinct edges + test files + verification commands; override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · ROUND: 1
VERDICT: **APPROVED-WITH-MINOR**

Checked: DR-05 coverage (G3-FR01–06 all mapped to tasks), wave/dependency
consistency, acceptance testability, runnable verification, `off` default,
Model-Tier Guard Override present. Verified against repo: `runtimeConfig.js`
per-key loop (`['contract','supervisor']` at line ~762) matches TASK-003's
described diff; `createDecisionClient.requestBatch/healthProbe`,
`createDecisionRegistry`/`DECISION_REGISTRY`/`validateEntry`/
`DECISION_KEY_PATTERN`, `gatewayProbe.js`, `tests/decision/` convention, and
parity template `tests/core/agentRuntime/flagOffSupervisor.test.js` all
exist as planned. Frozen SPEC §4 classified-item shape makes W2 genuinely
parallel-safe (no code dep on W1). Fallback map, fault matrix, and
no-fabricated-numbers rule for measurement are pinned and testable.

Minor (non-blocking):

1. TASK-003 places `flagOffScheduler.test.js` under `tests/decision/`, but
   the flag-parity convention (`flagOff.test.js`, `flagOffSupervisor.test.js`)
   lives in `tests/core/agentRuntime/` — executor may move it there for
   consistency; either location is acceptable.
2. TASK-002's `close()` mid-burst expectation ("pending progress
   summarized") is slightly looser than SPEC §4; executor should pin whether
   pending items are flushed or reported-dropped in DrainReport before
   writing the test.
3. TASK-004 leaves the probe script's keep-vs-delete + optional
   `gatewayMeasurement.test.js` to executor discretion — acceptable for an
   evidence task, but reviewer should confirm the artifact schema fields
   (`availability/samples/p50Ms/p95Ms/checkpoint/cost/measuredAt/gitSha`)
   are all present regardless.
