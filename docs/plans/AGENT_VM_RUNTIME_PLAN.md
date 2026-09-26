# PLAN — Agent VM / Language-Compiled Runtime, phase 2 (draft for owner review)

Status: draft 2026-09-26. Not an execution queue — an owner-reviewable plan for
the phase after the decision-first-runtime (DR) vertical slice shipped in
C76–C77 (`src/core/agentRuntime/`: contract, eventStore, supervisor, liveness,
recovery, planCompiler IR v1, vmEngine, adapters, context, artifacts,
completionGate, evaluation, promotion, qualityComparison, resourcePolicy,
runtimeSupport, telemetry, diagnostics).

## 1. Baseline (what already exists)

- **IR v1** (`planCompiler.js`): frozen opcode set `RUN`, `WAIT_EVENT`,
  `BRANCH`, `COMPLETE`, `ESCALATE`; validates a small DAG into an immutable
  `ValidatedPlan { planVersion, nodes, entryNodes, order }`.
- **VM engine** (`vmEngine.js`): omp-scoped, `decisionRuntime.vm` flag
  (off-rollout). Register-before-start continuations; idempotent `deliver` via
  `consumptionKey`; deterministic per-node transition table — routine
  transitions need zero `classifyFn` calls; `resume` replays journals and
  marks ambiguous crash windows `recovery_required`.
- **Supervisor** (`supervisor.js`, `liveness.js`, `recovery.js`): owned
  process runner, stall/silent-live detection, crash reconciliation.
- **Quality layer** (`completionGate`, `evaluation`, `promotion`,
  `qualityComparison`): deterministic completion evidence mandatory; sampled
  model comparison advisory.
- **Decision plane** (3.1.2–3.1.9): live on UNIC `unic-decision` (sole
  checkpoint for all language classes since 3.1.9); `decisionRuntime.vm`-family flags all `off`.
- **Evidence**: `tests/core/agentRuntime/` incl. `vmFaultInjection.test.js`,
  `flagOff*.test.js` per family.

## 2. Scope of phase 2

Widen the VM only where demonstrated workflows exist; keep every new surface
behind an `off`-default flag with a deterministic fallback.

| # | Work item | Rationale / evidence gate |
|---|---|---|
| V1 | IR v2 opcodes: `PARALLEL` (bounded fan-out with join), `RETRY` (bounded, side-effect-class aware), `TIMEOUT` (deadline node wrapping WAIT_EVENT/RUN) | Promote only workflows that recur ≥3× in recorded traces (`telemetry`/eventStore evidence). Fault matrix: duplicate delivery, crash between fan-out and join, retry of non-idempotent node must stay `recovery_required`. |
| V2 | Host adapter beyond omp: Claude Code and Codex lane adapters for `runtimeSupport`/`supervisor` parity | Parity tests per host; a host lacking durable completion APIs stays adapter-less (honest `unsupported`), never faked. Multi-engine compatibility is mandatory per project-owner rules. |
| V3 | Stage promotion path for `decisionRuntime.vm` and family flags: off → shadow → canary → default | Pre-registered non-inferiority: quality floor + wall-time/cost targets from baseline replay (`evaluation`/`qualityComparison`); promote only after N sampled runs pass; instant rollback to `off` keeps deterministic owners authoritative. |
| V4 | Language-compiled workflow library: 3–5 reference plans (bugfix, review batch, release-check) compiled to ValidatedPlan and stored as versioned artifacts | Each plan: spec text → compiler → artifact hash; replay determinism test; `planVersion` pinned per release. |
| V5 | Decision-plane integration inside VM nodes: bounded classify/select questions via `unic-decision` where the corresponding `decisionPlane` stage allows | Uses shipped client (`src/decision/client.js`); `model_not_found`/timeout → deterministic lane rules, never a hard failure. Consumption: near-zero cost per project-owner assessment of the local Lava/JEV model. |
| V6 | Operational delivery: support bundle (privacy-sanitized trace + journal excerpt) + release/docs wiring | Reuse Data Foundation support folder; redaction before persist; no raw content export. |

## 3. Gates

- **G-V1**: IR v2 lands only with fault-injection green (`vmFaultInjection`-style suite per new opcode) and ≥1 recorded workflow demonstrating need.
- **G-V2**: adapter claimed `supported` only with live host E2E (mock spawn is insufficient, per DR plan §4).
- **G-V3**: promotion requires the pre-registered quality floor to hold on real runs; one noisy run never flips a default.
- **G-V5**: decision node outputs are data only (`tool_calls` never dispatched); deterministic verification stays the completion gate.

## 4. Non-goals

- No universal host-loop takeover claim; owned runner stays opt-in.
- No generic Turing-complete workflow language; opcode set widens only per evidence.
- No always-on model dependency: any model outage degrades to deterministic
  behaviour, never to blocked execution.

## 5. Verification

Per item: ≥1 happy + ≥2 edge/fault tests in `tests/core/agentRuntime/` (or
`tests/index/` for CLI surfaces), targeted `yarn vitest run`, then full suite
per wave; shipped runtime changes → `npm pack --dry-run` check + CHANGELOG +
version bump per release policy (git → tag → GitHub release → npm publish).

## 6. Open owner decisions

- Whether V2 Claude/Codex adapters should be attempted in this phase or
  deferred until omp-scoped evidence accumulates.
- Which 3–5 workflows seed V4 (suggestion: handoff-review batch, bug-debugger
  loop, release checklist).
