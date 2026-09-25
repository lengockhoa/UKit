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
