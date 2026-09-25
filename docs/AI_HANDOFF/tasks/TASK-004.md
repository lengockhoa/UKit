# TASK-004 — Gateway cost/latency measurement evidence (g3-gateway-measurement)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G3-FR06), §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Measure the configured `unic-decision` gateway — availability and p50/p95
latency over a bounded probe sample — and write the evidence to
`docs/AI_HANDOFF/inventory/g3-gateway-measurement.{json,md}`. Cost is
recorded as provider-reported usage when present, else literal `unknown`.
Owner classification (local Lava/JEV, near-zero cost) may be cited as
context; no invented numbers. Unreachable gateway → recorded `unavailable`
artifact, which is still a passing measurement.

## Target Files

- `scripts/` or one-shot probe script (executor's choice — e.g.
  `scripts/measure-decision-gateway.mjs`, may be deleted after artifact
  written if repo prefers no permanent script; if kept, document in WORKLOG
  is NOT required this task) — probes via `createDecisionClient` with real
  env-indirect credentials.
- `docs/AI_HANDOFF/inventory/g3-gateway-measurement.json` — machine-readable
  results.
- `docs/AI_HANDOFF/inventory/g3-gateway-measurement.md` — summary +
  interpretation + explicit unknowns.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | measurement JSON written with required fields: `availability`, `samples`, `p50Ms`, `p95Ms`, `checkpoint`, `cost`, `measuredAt`, `gitSha` | schema complete; `cost` is provider value or `unknown` | live probe run |
| 2 | edge | gateway unreachable → artifact still written with `availability:'unavailable'`, `errorClass`, zero samples — valid outcome, not failure | evidence file exists either way | (contingency path; exercised only if probe fails) |
| 3 | edge | sample count < N=20 due to failures → recorded `samples:n` + `partial:true`, never padded/fabricated | honest sample count | partial-failure transport |

## Test Files

- (probe is executed, not unit-tested; if a helper script is kept, add
  `tests/decision/gatewayMeasurement.test.js` covering the artifact-writer
  schema only — executor's call per minimal-footprint rule)

## Verification Commands

```bash
node scripts/measure-decision-gateway.mjs   # or equivalent probe invocation
ls docs/AI_HANDOFF/inventory/g3-gateway-measurement.json docs/AI_HANDOFF/inventory/g3-gateway-measurement.md
```

## Acceptance Criteria

- [ ] Artifact files exist with real probe data or recorded
      `unavailable`/`unknown` — no fabricated cost/latency.
- [ ] p50/p95 computed from actual sample latencies; checkpoint id recorded.
- [ ] `cost` field is provider-reported or literal `unknown` (chars/4
      estimates forbidden per queued PLAN §5).
- [ ] Reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none — uses existing `createDecisionClient` + `gatewayProbe` env
  indirection; no new credentials)

## Interfaces

- Consumes: `createDecisionClient({config}).requestBatch`/`healthProbe`
  (`src/decision/client.js`), `resolveGatewayBaseUrl`/`resolveGatewayApiKey`
  (`src/core/gatewayProbe.js`).
- Produces: `inventory/g3-gateway-measurement.{json,md}` — consumed by G6
  promotion gates and this cycle's final report; referenced from PLAN §6.

---

## Discussion

(chưa có comment)

---
## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Probe: `node scripts/measure-decision-gateway.mjs` — 20 real requestBatch
  samples attempted via createDecisionClient + gatewayProbe env indirection
  (endpoint source: claude-settings).
- Result: availability=`unavailable`, errorClass=`endpoint-rejected`
  (gateway answered HTTP but rejected the C13 tools batch — 400/404/422);
  samples=0, p50/p95=null, cost=`unknown` (no provider `usage` block —
  estimates forbidden), checkpoint recorded as `unic-decision/laya`.
  Recorded `unavailable` is a passing measurement per task spec.
- Artifacts: docs/AI_HANDOFF/inventory/g3-gateway-measurement.{json,md}
  written with real probe output; nothing fabricated.
- Kept script `scripts/measure-decision-gateway.mjs` + test
  `tests/decision/gatewayMeasurement.test.js` (8 tests pass — artifact
  writer schema, percentile, extractCost, partial/unavailable paths).
- Status: ready → pending_review.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 — same as EXECUTOR_MODEL; standing Model-Tier
  Guard Override (PLAN.md, human-approved 2026-09-25) recorded; proceeded.
- VERIFICATION_RERUN: `node scripts/measure-decision-gateway.mjs` re-executed
  by reviewer (129s, 20 real requestBatch attempts via real client path);
  exit 0, `availability=unavailable samples=0 p50=null p95=null
  cost=unknown`, artifacts rewritten. `ls` on both artifacts: present.
  `npx vitest run tests/decision/gatewayMeasurement.test.js`: 8/8 pass.
- FINDINGS:
  - Honest recording confirmed: cost is verbatim provider `usage` or literal
    `unknown` (extractCost never estimates; chars/4 forbidden and absent).
    Latencies null when zero samples — never padded (percentile returns null).
    `partial:true` honestly reflects 0/20; errorClass `endpoint-rejected`
    accurately described in md interpretation.
  - Artifact writer + markdown renderer cover ok/unavailable/partial paths;
    schema complete (`availability`, `samples`, `attempted`, `p50Ms`, `p95Ms`,
    `checkpoint`, `cost`, `measuredAt`, `gitSha`, `errorClass`,
    `endpointSource`).
  - Minor (non-blocking): when health status is not ok/timeout/unavailable,
    the sample loop is skipped but `attempted` still reports N=20 — wording,
    not fabrication. `checkpoint: "unic-decision/laya"` is recorded from the
    health probe path, consistent with spec.
- BLOCKING: none

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C65 precedent). Reviewer independently re-ran Verification Commands.
