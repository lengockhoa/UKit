# TASK-004 — Audit: core handoff/contracts/compact/experiments

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (b,e,f), FR-003; §6 row TASK-004
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the handoff/contracts machinery — `docContracts`, `handoffDocValidator`,
`taskBudgetValidator`, `taskProgressGuard`, `executionContracts`,
`reviewPanelAggregate`, `src/core/compact/{index,threshold,contextBudget}.js`,
`src/core/experiments/{deliberation,dynamicWorkflow}.js` (11 files) — for validator
false-accepts/false-rejects, contract drift between `src/` and shipped `.mjs` twins,
budget math errors, and dead experiment code; fix real defects with regression tests.

## Target Files

- `src/core/{docContracts,handoffDocValidator,taskBudgetValidator,taskProgressGuard,executionContracts,reviewPanelAggregate}.js`, `src/core/compact/*.js`, `src/core/experiments/*.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `handoffDocValidator` accepts a well-formed plan (§1–§6 + Planner Report) and rejects a plan missing `## §4` | ok=true for valid; failure names `## §4` for invalid | valid + §4-less plan markdown |
| 2 | edge (boundary) | `taskBudgetValidator` verdict flips exactly at thresholds (3 target files ok / 4 needs_breakdown; ≤10 verification-min ok) | boundary values produce documented verdicts | synthetic task files at boundary |
| 3 | edge (malformed input) | `taskProgressGuard` on a task file with malformed progress timestamp → `malformed-entry` violation, not a crash/NaN pass | violation type `malformed-entry` reported | progress entry with `ts=not-a-date` |
| 4 | edge (drift) | shipped twins `template_project/.claude/ukit/index/{handoff-doc-validator,task-budget-validator}.mjs` behave identically to `src/` versions on the same input | same verdict/failures for identical markdown | run both on fixture corpus |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/handoffContracts.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{handoffDocValidator,taskBudgetValidator,taskProgressGuard}.test.js`, `tests/consistency/{docContracts,executionContractSync,reviewPanelContract}.test.js`, `tests/hooks/compactThresholdHook.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/handoffContracts.test.js tests/core/handoffDocValidator.test.js tests/core/taskBudgetValidator.test.js tests/core/taskProgressGuard.test.js tests/consistency/docContracts.test.js tests/consistency/executionContractSync.test.js tests/consistency/reviewPanelContract.test.js tests/hooks/compactThresholdHook.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `validateHandoffDoc(markdown, kind)`, `validateTaskFile(markdown, criteria)`, `DEFAULT_CRITERIA`, `VERIFICATION_MINUTE_TABLE`, `estimateVerificationMinutes` — mirrored byte-for-byte in shipped `.mjs` twins; any signature change must sync the twin (drift = defect).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
These validators gate the whole handoff pipeline — a false-accept here ships bad state
files silently. The `src/`↔`.mjs` twin parity is explicitly maintained by convention
(see comment in `handoffDocValidator.js`); verify parity holds today and after any fix.
`compact/` enforces `autoCompactWindow < hardCapTokens` invariant (RULES.md).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
