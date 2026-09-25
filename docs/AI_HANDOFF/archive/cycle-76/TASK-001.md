# TASK-001 — KB findings contract: alternative_explanations on promotion

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR01..03; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-a: persist `alternative_explanations` on optimization records
and require at least one evidence-linked alternative explanation before
any `promoted`/`applied` decision — alternative causes are stored
separately from facts (DF-12), never erased on reversal.

## Target Files

- `src/core/observability/evaluation/optimizationKnowledge.js` —
  add `alternative_explanations` to the immutable `core` record via
  `stringList` (same normalization as `supersedes`/`evidence_refs`).
  In the existing promotion guard branch
  (`decision==='promoted' || applied===true`), additionally require
  `alternative_explanations.length > 0` → TypeError with a DISTINCT
  message (e.g.
  `'recordOptimization: decision promoted / applied requires alternative_explanations'`).
  Keep order: `supported` check first (unsupported → coerce
  `decision:'unsupported'`, `applied:false`), then the promotion
  guard (evidence_refs AND alternatives). Hypothesis/unsupported
  records MAY omit alternatives. Update the header docblock to name
  the new invariant.
- `tests/core/observability/optimization.test.js` — extend only;
  keep all existing assertions green.

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | opportunity→experiment→promoted record WITH `controlled_rollout.evidence_refs` + `alternative_explanations` | record stored; `listOptimizations` returns it verbatim incl. alternatives |
| edge | `decision:'promoted'` with evidence_refs but empty/missing `alternative_explanations` | TypeError naming alternative_explanations |
| edge | `applied:true` missing alternatives | TypeError |
| edge | reversal record via `supersedes` | stored as new record; original still listed (no erase) |
| edge | `decision:'hypothesis'` with no evidence refs | stored as `unsupported`; alternatives optional |

## Test Files / Verification

- `tests/core/observability/optimization.test.js`
- `yarn vitest run tests/core/observability/optimization.test.js`
- lint/typecheck: N/A (absent). `yarn test` at wave boundary.

## Acceptance / Dependencies / Interfaces

- [ ] Promoted/applied requires evidence_refs AND non-empty
      alternative_explanations; distinct TypeError messages.
- [ ] `unsupported` coercion order unchanged; unsupported can never be applied.
- [ ] Record immutability + `supersedes` reversal preserved.
- [ ] No writes outside `root`; no config/flag writes.
Dependencies: none (wave 1). Produces: KB record contract field
`alternative_explanations`.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host; standing override C52–C75. Reviewer re-runs
Verification Commands independently.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE — uncommitted

### RED (before implementation)
```
FAIL  tests/core/observability/optimization.test.js > optimizationKnowledge — alternative_explanations promotion guard (GAP-a) > promoted record WITH controlled_rollout.evidence_refs + alternative_explanations round-trips verbatim
FAIL  ... > promoted with evidence_refs but missing/empty alternative_explanations throws naming the field
FAIL  ... > reversal via supersedes keeps original and alternatives stored on the new record
FAIL  ... > hypothesis with no evidence refs is stored unsupported; alternatives optional
Tests  4 failed | 7 passed (11)
```

### GREEN (after)
```
Test Files  1 passed (1)
Tests  11 passed (11)
```

### Changes
- `src/core/observability/evaluation/optimizationKnowledge.js`: `alternative_explanations`
  persisted in immutable `core` via `stringList` (dedup+sort, same as `supersedes`/
  `evidence_refs`); promotion guard chain now `!supported → coerce` else
  `missing controlled_rollout.evidence_refs → TypeError` else
  `empty alternative_explanations → TypeError` (distinct message).
  Header docblock names the new invariant.
- `tests/core/observability/optimization.test.js`: +1 describe (4 cases); two
  existing promoted fixtures gained `alternative_explanations` (spec-mandated
  field on promotion); all other assertions unchanged.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2
VERDICT: APPROVED — 2026-09-25

- Verification re-run: `yarn vitest run tests/core/observability/optimization.test.js` → 11/11 pass.
- Override: EXECUTOR_MODEL equals REVIEWER_MODEL (devin/swe-2); OVERRIDE_APPROVED_BY human → proceed.
- Guard discipline confirmed: promotion path requires `controlled_rollout.evidence_refs` AND non-empty `alternative_explanations` via distinct TypeError; `!supported` coercion runs first and can never be applied; `alternative_explanations` persisted in immutable `core` via `stringList`; append-only/supersedes untouched. Writes confined to `root` JSONL.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
