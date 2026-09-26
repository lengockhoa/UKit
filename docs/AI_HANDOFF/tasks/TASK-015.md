# TASK-015 — Golden corpus expansion: anomaly + multi-agent + outcome cases

- Status: `ready`
- Size: `M`
- Wave: `6`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Expand `tests/fixtures/observability/golden/cases.json` by ≥4 deterministic
cases: (a) multi-span failure cascade, (b) retry-storm anomaly-positive,
(c) cache-miss anomaly-positive, (d) clean multi-agent trace (agent_id
linkage). Add `--anomalies` flag to `scripts/bench/data-foundation.mjs`
reporting detection counts per case (wired once detectAnomalies exists —
flag degrades to `detector: unavailable` before TASK-011 lands).

## Target Files

- `tests/fixtures/observability/golden/cases.json` — append 4 cases in existing compact format (dt_ms encoding, fidelity tags, expected scorecard fields).
- `tests/fixtures/observability/corpus.json` — regenerate via `--fixture` (seeded) to include memory/outcome semantic records so rebuildIndex/anomalies exercise the new names.
- `scripts/bench/data-foundation.mjs` — extend fixture generator for new semantic names + `--anomalies` reporting flag.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | replay each new case → canonical records validate | all records pass validateSemanticRecord | new cases |
| 2 | unit | failure-cascade case scorecard shows failed spans + verdict | expected fields from case file match computed summary | case (a) |
| 3 | unit | anomaly-positive cases trigger detectors; clean multi-agent does not | retry/cache detectors fire on (b),(c), zero on (d) | cases (b,c,d) + detectAnomalies |
| 4 | edge-ordering | multi-agent trace spans across two agent_ids stay in one trace | single trace_id, spans grouped per agent_id | case (d) |
| 5 | edge-malformed | case file entry with broken JSON shape / missing required keys | loader rejects with typed error; other cases unaffected | forged corrupt case |
| 6 | regression | existing golden cases unchanged: scorecards byte-identical vs baseline | baseline.test.js expectations still hold | old cases |

## Test Files

- `tests/core/observability/baseline.test.js` — extend (cases assertions follow existing golden convention).
- `tests/core/observability/anomalies.test.js` — may reuse new cases (created in TASK-011; this task adds fixture-side assertions only into baseline/golden test files, no anomalies.test.js edit — that file belongs to TASK-011's wave).

## Verification Commands

```bash
npx vitest run tests/core/observability/baseline.test.js tests/core/observability/evaluation.test.js
node scripts/bench/data-foundation.mjs --fixture --recorder --analytics --evaluate
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Fixture remains fully deterministic — regeneration produces identical bytes (seed preserved).
- [ ] Old cases untouched (append-only).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (new semantic names used in corpus); soft-uses TASK-011 (`--anomalies` flag degrades until detector lands — case files don't depend on it)

## Interfaces

- Consumes: case format + `replayCase(goldenCase,{policyId})` (evaluation/replay.js), scorecard schema (evaluation/scorecard.js), registry names (TASK-001).
- Produces: enriched golden corpus + `--anomalies` bench flag — consumed by anomaly/evaluator testing (TASK-011/014) and future regression gates.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
If `--anomalies` can't import detectAnomalies yet (TASK-011 same/later wave ordering), ship the flag with the degrade line — do NOT stub a fake detector. Case (d) multi-agent uses `agent_id` field from TASK-001; if that lands after this task runs, the case still validates (field optional).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
