# TASK-081 — Regression gate: full suite + §8 sweep + parity + async re-census + C22 residual re-verify

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-008/FR-009/FR-011, §11 test matrix, §12 acceptance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove nothing else broke: run the full suite + liveness + release-core + artifact suites, run a scripted §8 announcement sweep over every blocking/degrade hook exit path, verify template↔mirror parity, RE-RUN the async-caller census (zero un-awaited callers remain), re-confirm all C22 `holds` verdicts still hold post-fix, and flip every `fixed` register row to `verified` (or bounce it back to its lane).

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status flips `fixed` → `verified` per row with re-run evidence.
- `tests/**` — ONLY fix-fallout repairs (a suite broken BY a fix gets repaired; a suite broken independent of the cycle is recorded as a finding, not silently fixed).

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | full gate green | `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all pass fresh | post-wave-3 tree |
| 2 | edge (sweep) | §8 announcement sweep | scripted pass over shipped `.claude/hooks/*.sh`: every blocking/degrade exit emits a §8 reason; silent exits only for irrelevant events | hook fixture harness (C21/C22 sweep pattern) |
| 3 | edge (parity) | template↔mirror byte-parity | `diff -r` on managed pairs clean; parity suites green | templates/ vs installed mirrors |
| 4 | edge (async re-census) | zero un-awaited callers of converted exports | the TASK-075 census re-run post-fix: every call site `await`s or carries a documented safe-typed fallback | census from lane-E |
| 5 | edge (residuals) | C22 `holds` verdicts re-confirmed | the 25 C22 rows' regression tests still pass post-C23-fixes; any newly-broken → finding bounced to owning lane via Discussion | lane-E verdict table |
| 6 | regression | every `fixed` row has fresh GREEN | repro test re-run per row; any failure → row stays `fixed`, finding bounced to owning lane via Discussion | register rows |

## Test Files

- Existing suite (no new test files required unless a sweep assertion needs a harness — then `tests/hooks/c23AnnounceSweep.test.js`).

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
diff -r templates/.claude/hooks .claude/hooks --exclude='*.md'   # parity spot-check
grep -rn "buildCompact\|readCompact\|resolveCompact\|isHardCapExceeded\|readContextCapacity" .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs .omp/ src/ scripts/ --include='*.sh' --include='*.mjs' --include='*.js' | grep -v "\.bak\|await \|export \|import {\|tests/"   # async re-census: expect empty
```

## Acceptance Criteria

- [ ] All four gate suites green (fresh output pasted in Executor Report).
- [ ] §8 sweep output shows zero silent blocking/degrade exits.
- [ ] Async re-census output shows zero un-awaited callers.
- [ ] Every register row `fixed` → `verified` OR bounced with a named owner; ≥10 `verified` NEW-mechanism rows total.
- [ ] All 25 C22 `holds` verdicts re-confirmed post-fix.
- [ ] Template↔mirror parity green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-077, TASK-078, TASK-079, TASK-080

## Interfaces

- Consumes: `BUGS-2.6.5.md` `fixed` rows + their regression tests; `audit/lane-e-residual.md` verdicts + census; suite output.
- Produces: `verified` register rows (gate for TASK-082 release).

---

## Discussion

(chưa có comment)

---
