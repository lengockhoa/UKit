# TASK-002 — B2: `yarn test <files>` alias in the verification-minutes estimator

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#5-#7), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Charge the repo's dominant verification form `yarn test <files>` at 0.5 min per file
argument (instead of the flat 1-minute fallback) in all three copies of the validator, so
an oversized verification list trips `maxVerificationMinutes` instead of slipping through.

## Target Files

- `src/core/taskBudgetValidator.js` — widen the `yarn vitest` regex to also accept `yarn test`
- `templates/.claude/ukit/index/task-budget-validator.mjs` — the byte-for-byte CLI twin
- `.claude/ukit/index/task-budget-validator.mjs` — installed mirror (parity asserted by `tests/consistency/templateParity.test.js`)

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `yarn test` with 5 file args costs 2.5 minutes in source and in the twin | both implementations return 2.5 | `estimateVerificationMinutes(['yarn test a b c d e'])` |
| 2 | edge | `yarn test` with zero file args contributes 0, not the 1-minute fallback | 0 | `['yarn test']` |
| 3 | edge | unrelated runners keep their fallback (`npm test`, bare `vitest`, `yarn build`) | 1 each | `['npm test']`, `['vitest']`, `['yarn build']` |
| 4 | regression | a 25-file `yarn test` verification list now trips the criterion | verdict `needs_breakdown` with a `verification-minutes` reason | task fixture whose `## Verification Commands` fence holds one 25-file `yarn test` line |
| 5 | edge | flag arguments are not counted as files | 0.5 for `yarn test --run tests/a.test.js` | separator/flag filtering unchanged |

## Test Files

- `tests/core/taskBudgetValidator.test.js` — estimator + twin assertions.
- `tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` — ship-contract fixture asserting the 25-file list trips the verdict.

## Verification Commands

```bash
yarn test tests/core/taskBudgetValidator.test.js
node --test tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-002.md
```

Runner note: `vitest.config.js` excludes `**/tests/handoff/**`, so
`tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` MUST run via `node --test`, never
via `yarn test` (a `yarn test` run of it collects zero files and exits 1).

## Acceptance Criteria

- [ ] All 5 test cases pass; source and shipped twin return identical values for every fixture.
- [ ] `yarn test a b c d e` scores 2.5 in `src/core/taskBudgetValidator.js` and in the template twin.
- [ ] `yarn test` with no file args scores 0; non-`test`/`vitest` commands still score 1.
- [ ] Template twin and installed mirror remain byte-identical.
- [ ] Existing rows in `VERIFICATION_MINUTE_TABLE` are unaffected.
- [ ] This task file passes its own validator (`VERDICT: ok`).

## Dependencies

- (none)

## Interfaces

- Consumes: nothing from other tasks.
- Produces: `estimateVerificationMinutes(commands) -> number` — unchanged signature, wider accepted command grammar (`/^yarn\s+(?:vitest(\s+run)?|test)\b/`). `validateTaskFile(markdown, criteria)` keeps its `{verdict, reasons}` shape, which TASK-012's archive task does not depend on but every later task file is gated by.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 3 target files, 5 test cases, 2 verification
commands (1.0 min) — within thresholds. No violation to dismiss.

All three copies must change in the same commit: `tests/core/taskBudgetValidator.test.js`
imports BOTH the source and the template twin and compares them, and
`tests/consistency/templateParity.test.js` byte-compares the template against the installed
mirror. Changing only one copy fails both.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
