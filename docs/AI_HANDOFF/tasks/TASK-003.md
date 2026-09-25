# TASK-003 — W3 measurement contract doc + honesty consistency test

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4, §5, §6, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the W3 measurement contract artifact — store digest format, cohort
keys + UNKNOWN rule, numerator/denominator/coverage contract, analytics
stage binding as implemented, rollback semantics, carried unknowns — and a
consistency test that proves the doc claims nothing the suite did not.

## Target Files

- `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` — NEW.
- `tests/consistency/w3Measurement.test.js` — NEW.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | contract doc exists and names the implemented artifacts | doc present; cites `renderStoreDigest`, `digestStoreHash`, `cohortize`, analytics stage binding as implemented in TASK-002 | doc + source files on disk |
| 2 | edge | every capability cell cited in the doc exists verbatim in `w0-df-capabilities.yaml` | parse doc citations; each matches a yaml cell exactly; `unknown` cells remain `unknown` — never upgraded by this cycle | yaml + doc |
| 3 | edge | doc makes no forbidden claim | grep-class scan: no "zero loss", "no overhead", "unknown = 0", "always captured", cost-billing claims; every numeric claim cites a test or artifact | doc text |
| 4 | edge | every test case name cited in the doc exists in the suite | cited `it(`/`describe` names resolvable in named test files | doc + tests |
| 5 | unit | rollback semantics section states facts-untouched contract and names the segment-hash invariance proof | section present; cites chain.test.js rollback case | doc + TASK-002 output |

## Test Files

- `tests/consistency/w3Measurement.test.js` — cases 1–5

## Verification Commands

```bash
yarn vitest run tests/consistency/w3Measurement.test.js
yarn vitest run tests/consistency/
git diff --check
```

## Acceptance Criteria

- [ ] All Test Cases pass.
- [ ] Contract doc honest: no zero-loss/zero-cost/unknown=0 claims; unknowns carried from SPEC §7.
- [ ] No regression in `tests/consistency/`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (cohort/digest semantics must exist before the doc names them)
- TASK-002 (analytics stage binding + rollback semantics as implemented)

## Interfaces

- Consumes: implemented signatures `renderStoreDigest`, `digestStoreHash`, `cohortize` (TASK-001); analytics stage binding + rollback proof names (TASK-002, recorded in its Progress section)
- Produces: `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` — cited by W4/W5 planners as the measurement contract

---

## Discussion

(chưa có comment)
