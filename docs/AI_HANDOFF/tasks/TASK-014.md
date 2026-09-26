# TASK-014 — Evaluator runner: aiPacket → provider → findings → optimization KB

- Status: `ready`
- Size: `L`
- Wave: `8`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR14, §6 Integration; P3 interface only
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`evaluation/runner.js` orchestrates the AI evaluation lane: rebuildIndex →
detectAnomalies + detectOpportunities → `buildEvaluatorPacket`
(evaluation/aiPacket.js:199 — actual export name; there is no
`buildAiPacket`) → dispatch to the
configured evaluator provider (`observability.evaluator.{provider,
endpoint,model,timeoutMs}`; absent → `skipped/no-provider`) → validate
returned findings against the findings.js schema → append to
createOptimizationStore as `evaluation` records. P3 adaptive actuation
stays interface-only: runner exposes `proposeAdaptation()` returning
`{status:'unsupported'}` — recorded, never applied.

## Target Files

- `src/core/observability/evaluation/runner.js` — NEW: `runEvaluation({root,config,clock?,provider?}) → Promise<{status:'ran'|'skipped'|'degraded',reason?,packet_bytes,findings_accepted,findings_rejected,kb_ids[]}>`; `proposeAdaptation()` stub contract.
- `src/cli/commands/telemetry.js` — add `ukit telemetry evaluate` subcommand calling runner (prints status + counts; `--json`).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | stub provider returning 2 valid findings → KB gains 2 `evaluation` records | `status:'ran'`; kb_ids len 2; packet bounded | injected provider fn + seeded segments |
| 2 | edge-absent | no provider configured | `{status:'skipped',reason:'no-provider'}`; zero KB writes | empty evaluator config |
| 3 | edge-invalid | provider returns malformed finding (missing evidence_refs) | rejected count +1; KB untouched by that finding; `status:'ran'|'degraded'` honestly | bad-finding stub |
| 4 | edge-timeout | provider hangs past timeoutMs | `{status:'degraded',reason:'provider_timeout'}` | slow stub |
| 5 | unit | packet contains summaries+anomalies+opportunities, ≤ aiPacket cap | bounded bytes; deterministic ordering | fixed seed corpus |
| 6 | edge-empty | empty segment root | `{status:'skipped',reason:'no-data'}` | empty root |
| 7 | unit | `proposeAdaptation()` | `{status:'unsupported'}` + recorded reason (P3 placeholder, never applies) | — |
| 8 | unit | `ukit telemetry evaluate --json` | JSON status block, exit 0 (skipped) or typed degrade | no-provider config |

## Test Files

- `tests/core/observability/evaluator.test.js` — NEW.
- `tests/cli/telemetryCommand.test.js` — extend (row 8).

## Verification Commands

```bash
npx vitest run tests/core/observability/evaluator.test.js tests/core/observability/evaluation.test.js tests/core/observability/optimization.test.js tests/cli/telemetryCommand.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] No network call without explicit provider config; deterministic analytics portion runs provider-free.
- [ ] KB entries carry `provenance.source='EVALUATOR'` + evidence refs; `decision:'unsupported'` where evidence missing (KB contract).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-011 (`detectAnomalies` in packet), TASK-009 (telemetry.js exists)

## Interfaces

- Consumes: `rebuildIndex(root)`, `detectAnomalies(summaries)` (TASK-011), `detectOpportunities(summaries)` (opportunities.js), `buildEvaluatorPacket(summaries)` (evaluation/aiPacket.js:199), `createOptimizationStore({root,clock?})` + `recordOptimization(entry)` (evaluation/optimizationKnowledge.js), findings schema (evaluation/findings.js).
- Produces: `runEvaluation(...)`, `proposeAdaptation()` (P3 seam), KB `evaluation` records — consumed by future adaptive work + `ukit telemetry evaluate`.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Provider is an injected async function `(packetJson) → {findings:[...]}` — the HTTP/UNIC plumbing is out of scope; config names are recorded so a later cycle can wire a real provider without touching this contract. Findings validation must use findings.js's own validator — no parallel schema. Same-file rule: this task and TASK-012 both edit `src/cli/commands/telemetry.js` + `tests/cli/telemetryCommand.test.js` — wave 8 vs wave 7 serializes them; do not run concurrently.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
