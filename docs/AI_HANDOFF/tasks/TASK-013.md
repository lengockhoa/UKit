# TASK-013 — Optimization knowledge base and offline evaluator packet

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W5)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR02, DF-FR12; §7; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Persist evidence-linked optimization history (hypothesis→experiment→guardrails→decision→rollback) and build the compact offline AI-evaluator packet — evaluator opinion stored separately from facts, never promoted to policy automatically.

## Target Files

- `src/core/observability/evaluation/optimizationKnowledge.js` (new) — `recordOptimization(entry): { id }` + append-only JSONL store under observability storage root
- `src/core/observability/evaluation/aiPacket.js` (new) — `buildEvaluatorPacket(summaries): SafePacket` (bounded, sanitized summary→anomaly→representative evidence only)
- `tests/core/observability/optimization.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | full lineage persists | opportunity→pre-registered experiment→reviewed result round-trip: record carries baseline, variant, evidence refs, quality guardrail, decision, versions, rollback criterion; re-read yields identical record | synthetic lineage |
| 2 | unit | AI packet is bounded and safe | `buildEvaluatorPacket` over corpus summaries → packet ≤ 16KB, contains only sanitized summary/anomaly/evidence-digest fields, zero leak-corpus strings, zero raw prompt/tee content; deterministic output | corpus + leak scan |
| 3 | edge | unsupported AI finding rejected | packet/finding with missing evidence ref or unknown provenance source → `recordOptimization` stores it with `status: 'unsupported'`; such records can never carry `decision: 'promoted'` (enforced invariant + test) | synthetic |
| 4 | edge | rollback/negative results preserved | regression after rollout recorded → original entry immutable; reversal stored as NEW linked entry; negative result kept, never erased | synthetic lineage |
| 5 | regression | advisory tuning untouched | `src/learning/tuning.js` suite green; no writes from this module to any runtime config file (fs-scan assertion: module writes only inside observability storage root) | existing suite + tmp dirs |

## Test Files

- `tests/core/observability/optimization.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/optimization.test.js tests/core/observability/privacy.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `recordOptimization` + `buildEvaluatorPacket` exist with SPEC §8 signatures.
- [ ] Evaluator receives ONLY compact allowed summary/anomaly/representative evidence; decision/evaluator versions + confidence type + limits + alternative causes persist separately from facts.
- [ ] No automatic runtime config writes; `applied` requires controlled-rollout evidence field.
- [ ] AI packet test uses deterministic fixtures only — no external model call anywhere in CI.
- [ ] Tests PASS after RED.

## Dependencies

- TASK-008 (TraceSummary), TASK-012 (Opportunity), TASK-004 (sanitization for packet), TASK-011 (bundle-derived evidence refs where applicable)

## Interfaces

- Consumes: `Opportunity[]` (TASK-012), `TraceSummary[]` (TASK-008), `sanitizeForSupport` (TASK-004)
- Produces: `recordOptimization(entry): { id }`, `listOptimizations(filter)`, `buildEvaluatorPacket(summaries): SafePacket` (TASK-014 gate checks + optional evaluator consumption); `OptimizationRecord = { id, opportunity_id, baseline, variant, evidence_refs[], guardrail, decision: 'hypothesis'|'promoted'|'rejected'|'rolled_back'|'unsupported', versions{}, rollback_criterion, created_at }`.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: the offline AI evaluator ITSELF (model calls) is out of scope — this task delivers the packet contract + KB so a future evaluator (possibly `unic-decision`-adjacent, possibly external) can be plugged in behind flags. `src/learning/tuning.js` stays advisory.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
