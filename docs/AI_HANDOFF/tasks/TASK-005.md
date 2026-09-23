# TASK-005 — Stop-gate re-check on high risk escalation (M01.4' tail)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`requiredEvidence(state)` in the execution ledger adds `'verification-evidence'` when the
persisted route carries `riskEscalation.level === 'high'` — the "re-check at Stop" half of
M01.4'. The ledger reads the route state it already loads; no config read, no new I/O.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — extend `requiredEvidence`
  (~line 1628): after computing the contract/missing-evidence set, when
  `state.routeSummary.riskEscalation?.level === 'high'` add `'verification-evidence'`
  (deduped — the function already returns a Set-spread array).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | high escalation adds verification-evidence | `evaluateCompletion` on a `tiny-fix` route (contract evidence = `['write-evidence']`) with `riskEscalation.level:'high'` + write done + no verification → `continue:true`, missing includes `verification-evidence` | direct `evaluateCompletion({state, ledger})` call |
| 2 | unit (happy) | satisfied verification releases | same state + `ledger.verificationSucceeded === true` (no routed commands) → not blocked on verification | same |
| 3 | edge (missing data) | absent `riskEscalation` unchanged | `tiny-fix` route without the field + write done → completes (no verification demanded) — backward compat | same |
| 4 | edge (boundary) | `elevated` level does not add evidence | `riskEscalation.level:'elevated'` → required set unchanged | same |
| 5 | edge (malformed) | malformed field ignored | `riskEscalation: 'high'` (string, not object) → no throw, required set unchanged | same |

## Test Files

- `tests/hooks/executionLedgerRiskGate.test.js` — NEW file; imports `evaluateCompletion`
  from `templates/.claude/ukit/runtime/execution-ledger.mjs` (same import pattern as
  `tests/hooks/executionLedgerCli.test.js` line 8).

## Verification Commands

```bash
yarn vitest run tests/hooks/executionLedgerRiskGate.test.js tests/hooks/executionLedger.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 5 test cases PASS.
- [ ] `requiredEvidence` output is unchanged when `riskEscalation` is absent/malformed/not-high.
- [ ] No config read added to the ledger (route state is the carrier).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — consumes the `routeSummary.riskEscalation` field shape contractually
  (SPEC §7); tolerates its absence, so it can land before TASK-004 ships the producer.

## Interfaces

- Consumes: `state.routeSummary.riskEscalation = {level, sources}` (produced by TASK-004;
  absent = no-op).
- Produces: `(none)`

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Deliberately independent of TASK-004: the ledger tolerates a missing field, so this task
is safe to land first and parallelizes the wave. If TASK-004 were to fail, this is a
harmless dead check — acceptable per SPEC §14 (route state is the carrier).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExecT005-2
- RED_OUTPUT: |
    FAIL tests/hooks/executionLedgerRiskGate.test.js > FR-006: high risk escalation re-checks verification at Stop > high escalation adds verification-evidence to the required set
    AssertionError: expected false to be true // Object.is equality
    Test Files  1 failed (1) · Tests  1 failed | 4 passed (5)

STATUS: DONE
SUMMARY: `requiredEvidence(state)` in execution-ledger.mjs now appends `'verification-evidence'` (deduped via the existing Set spread) when `state.routeSummary.riskEscalation?.level === 'high'`. No config read, no new I/O — the persisted route state is the carrier. Absent/malformed/non-high fields leave the required set byte-identical.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented as written.
FILES_CHANGED:
  - templates/.claude/ukit/runtime/execution-ledger.mjs: requiredEvidence builds a mutable copy of the contract/missing-evidence list, pushes 'verification-evidence' on high escalation, returns deduped Set spread.
  - tests/hooks/executionLedgerRiskGate.test.js: NEW — 5 tests covering high adds evidence, satisfied verification releases, absent field backward compat, elevated no-op, malformed string no-op.
TESTS_ADDED:
  - tests/hooks/executionLedgerRiskGate.test.js: high escalation adds verification-evidence; satisfied verification releases; absent riskEscalation unchanged; elevated level does not add evidence; malformed field ignored.
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/hooks/executionLedgerRiskGate.test.js tests/hooks/executionLedger.test.js  (cwd: .worktrees/task-005)
  result: 29 pass / 0 fail
  output_excerpt: |
    ✓ tests/hooks/executionLedgerRiskGate.test.js (5 tests) 3ms
    ✓ tests/hooks/executionLedger.test.js (24 tests) 409ms
    Test Files  2 passed (2)
    Tests  29 passed (29)
ISSUES: none
HANDOFF_TO_REVIEWER: yes — per handoff pipeline; task status should move to pending_review.
NEXT: ready for review

### Progress

- 2026-09-23T14:27:00+07:00 · milestone: FR-006 stop-gate re-check · last-green: vitest 29/29 (executionLedgerRiskGate 5 + executionLedger 24) · files: templates/.claude/ukit/runtime/execution-ledger.mjs, tests/hooks/executionLedgerRiskGate.test.js · drift: none

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported, unverified — same as reviewer; flagged per orchestrator directive, no refusal)
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/hooks/executionLedgerRiskGate.test.js tests/hooks/executionLedger.test.js
  result: 29 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 5/5 cases implemented (happy ×2, edge ×3: absent/elevated/malformed); RED_OUTPUT contains a real AssertionError excerpt.
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor model equals reviewer model — human should confirm executor identity before merge. Code itself is clean: optional-chaining on `riskEscalation?.level` correctly no-ops on absent/malformed/non-high; dedup preserved via Set spread; no config read or new I/O added.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all model tiers to devin/swe-2 on this host — no opus/unic-smart lane exists; reviewer-tier contract unsatisfiable. Approved by the operator for cycle C47 (same authorization as the PLAN.md override).
