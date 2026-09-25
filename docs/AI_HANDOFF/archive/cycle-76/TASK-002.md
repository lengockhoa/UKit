# TASK-002 — Optional AI-evaluator findings validator (advisory only)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR04; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-b: validate evaluator-returned findings so evaluator opinion
can never be promoted to fact or policy — findings without evidence
refs are rejected with a reason (never silently dropped), and any
input claiming `promoted`/`applied` is stripped to advisory
`unsupported` shape.

## Target Files

- `src/core/observability/evaluation/findings.js` — NEW pure module:
  - `FINDING_CONFIDENCE = Object.freeze(['high','medium','low','unknown'])`
  - `validateEvaluatorFindings(payload) → { findings[], rejected[] }`
    where payload is `{ findings: [...] }` (or an array — accept both,
    document). Per candidate index i:
    - require `claim`: non-empty string → else `rejected[]` with
      `{ candidate_index: i, reason: 'missing-claim' }`;
    - require `evidence_refs`: non-empty string array → else rejected
      with `'missing-evidence-refs'`;
    - `confidence`: keep if in enum else `'unknown'`;
    - copy `alternatives` (stringList) if present — advisory hints only;
    - NEVER propagate `decision`/`applied` from input — output finding
      shape is `{ claim, evidence_refs, confidence, alternatives,
      decision: 'unsupported', applied: false }` (frozen).
    Malformed payload (non-object, non-array) → `{ findings: [],
    rejected: [{ candidate_index: null, reason: 'malformed-payload' }] }`.
    Pure: no fs, no clock, no model calls; never throws on data.
- `tests/core/observability/findings.test.js` — NEW.

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | payload with 2 valid findings | both in `findings[]` with `decision:'unsupported'`, `applied:false`, confidence preserved |
| edge | finding missing evidence_refs | `rejected[]` with `missing-evidence-refs`; not in findings |
| edge | finding asserting `decision:'promoted'`/`applied:true` | output strips it → advisory shape only |
| edge | malformed payload (`null`, `"x"`) | all-rejected result, no throw |
| edge | confidence `'bogus'` | coerced to `'unknown'` |

## Test Files / Verification

- `tests/core/observability/findings.test.js`
- `yarn vitest run tests/core/observability/findings.test.js`
- lint/typecheck: N/A (absent). `yarn test` at wave boundary.
- Deterministic mock payloads only — no external model call in CI.

## Acceptance / Dependencies / Interfaces

- [ ] No fs/config/model I/O (pin in w6Evidence.test.js by TASK-004 —
      keep module importable pure).
- [ ] Rejection carries reason + candidate_index; nothing dropped.
- [ ] Fabricated promotion impossible by construction.
Dependencies: none (wave 1). Consumes: evaluator packet output
conceptually (DF-12). Produces: `validateEvaluatorFindings` contract.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host; standing override C52–C75. Reviewer re-runs
Verification Commands independently.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done — pending_review
- Date: 2026-09-25

RED (before module existed):
```
error Command failed with exit code 1.
Test Files  1 failed (1) — no tests (module not found)
```

GREEN: `yarn vitest run tests/core/observability/findings.test.js` → 9/9 passed.

Files: `src/core/observability/evaluation/findings.js` (NEW, pure),
`tests/core/observability/findings.test.js` (NEW). Contract:
`validateEvaluatorFindings` accepts `{findings:[...]}` or bare array;
rejects carry `{candidate_index, reason}` (`missing-claim`,
`missing-evidence-refs`, `malformed-payload`); output findings frozen
with fixed `decision:'unsupported', applied:false` — fabricated
promotion impossible by construction. Left UNCOMMITTED.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2
- Override: executor model == reviewer model; Model-Tier Guard Override present (OVERRIDE_APPROVED_BY: human, C52–C75).
- Verification re-run: `yarn vitest run tests/core/observability/findings.test.js` → 9/9 passed.
- Promotion impossible by construction: `decision:'unsupported'`/`applied:false` assigned unconditionally from literals, input `decision`/`applied`/`promoted` never read, output `Object.freeze`d; rejections carry `{candidate_index, reason}`; pure module (no fs/clock/model).
- VERDICT: APPROVED — Status: pending_review → done.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
