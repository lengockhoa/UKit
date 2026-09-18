# TASK-058 — Regression gate: full suite + announcement sweep + verify

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-009, §8 contract, §11 matrix, §12 acceptance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the cycle fixed bugs without breaking anything: run the full suite, run a scripted announcement sweep asserting every blocking/degrade hook path emits a SPEC §8 reason, confirm template↔mirror parity, and flip every `fixed` register row to `verified`. Fix fallout inside `tests/**` only — source regressions bounce back to the owning lane via Discussion.

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.2.md` — status flips `fixed` → `verified` (sole writer per TASK-053 protocol).
- `tests/**` — only to repair test fallout caused by the fixes (never to weaken an assertion to force green; weakening requires a Discussion note + reviewer agreement).
- Optionally `scripts/` or `tests/hooks/` — the announcement sweep may be a new permanent test file if none exists.

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | full suite green | `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all pass | landed fixes |
| 2 | edge (sweep) | no silent blocking/degrade path | sweep exercises each hook's blocking/degrade exits; every one emits a §8-shaped reason | synthetic payloads per hook |
| 3 | edge (parity) | template ≡ installed mirror | byte-parity suites green; no template-only or mirror-only fix | consistency suites |
| 4 | edge (register) | every `fixed` row verifiable | each row's named regression test exists in the suite and passes; missing tests block verification | BUGS-2.6.2.md |
| 5 | regression | ≥10 verified | register count check; shortfall bounces to planner via Discussion | register sweep |

## Test Files

- New sweep file if needed: `tests/hooks/hookAnnouncementContract.test.js` (executor-created; falls inside `tests/**` budget).
- All existing suites — green.

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
grep -c "Status: verified" docs/AI_HANDOFF/BUGS-2.6.2.md    # >= 10
```

## Acceptance Criteria

- [ ] All four verification commands green.
- [ ] Announcement sweep green — zero silent blocking/degrade exits.
- [ ] ≥10 rows at `verified`; zero `confirmed` left without `deferred` reason.
- [ ] Any test weakened to pass has a Discussion justification (default: forbidden).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-054, TASK-055, TASK-056, TASK-057

## Interfaces

- Consumes: all `fixed` register rows + landed diffs.
- Produces: `verified` register rows + green-suite evidence consumed by TASK-059 release.

---

## Discussion

(chưa có comment)
