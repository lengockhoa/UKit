# TASK-003 — Shadow stage semantics: stamp `riskEscalation.stage`, suppress Stop-gate enforcement under shadow

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `shadow` a real stage instead of an alias for `canary`/`default`: escalation
still computes and advises under `shadow`, but the fail-closed Stop gate must not
demand `verification-evidence` for an escalation recorded under `shadow`. Without
this, TASK-004's config flip would silently activate enforcement (accidental canary).

## Target Files

- `.claude/ukit/index/route-task.mjs` + `template_project/.claude/ukit/index/route-task.mjs` (byte-identical mirror pair) — `computeRiskEscalation` returns `{ level, sources, stage }` where `stage` is the resolved `resolveRouteStage(config, 'escalation')` value (`shadow`/`canary`/`default`); `off` still returns `null` before this point. `compactRouteSummary` needs no change (spreads `riskEscalation` wholesale — verify by test).
- `.claude/ukit/runtime/execution-ledger.mjs` + `template_project/.claude/ukit/runtime/execution-ledger.mjs` (byte-identical mirror pair) — `requiredEvidence` adds `verification-evidence` iff `routeSummary.riskEscalation?.level === 'high'` AND `routeSummary.riskEscalation?.stage !== 'shadow'`; absent/malformed `stage` enforces (fail-closed backward compat with pre-C48 persisted state).
- `tests/index/routeTaskRiskEscalation.test.js` + `tests/hooks/executionLedgerRiskGate.test.js` — extend with the cases below.

## Progress

- 2026-09-23T17:11:59+0700 · milestone: green-verify · last-green: vitest 21/21 pass on routeTaskRiskEscalation + executionLedgerRiskGate; both mirror diffs exit 0 · files: template_project/.claude/ukit/index/route-task.mjs, template_project/.claude/ukit/runtime/execution-ledger.mjs, tests/index/routeTaskRiskEscalation.test.js, tests/hooks/executionLedgerRiskGate.test.js, docs/AI_HANDOFF/tasks/TASK-003.md · drift: .claude/ukit mirror pair synced in worktree (gitignored runtime copy, required by §Verification Commands diffs)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | shadow stamps the stage | `computeRiskEscalation({routeSummary: highFloorSummary, config: {routing:{escalation:{stage:'shadow'}}}})` → `{level:'high', sources:['risk-floor'], stage:'shadow'}` | routeSummary with `riskFloor.floor==='high-risk'` |
| 2 | happy | shadow suppresses the Stop-gate demand | `evaluateCompletion` on state with `riskEscalation:{level:'high',sources:['risk-floor'],stage:'shadow'}` + write-only ledger → `missingEvidence` does NOT contain `verification-evidence`; `complete:true` | TINY_FIX_STATE fixture (existing) |
| 3 | happy | canary/default enforce | same state with `stage:'canary'` (and `'default'`) → `missingEvidence` contains `verification-evidence`, `continue:true` | same fixture |
| 4 | happy | advisory surface unchanged under shadow | end-to-end `routeTask` with escalation stage `shadow` still emits `escalate=high(risk-floor)` segment and `escalatedTier`/`tierLane` (advisory ≠ enforcement) | tmp fixture project + injected HOME (existing pattern) |
| 5 | edge (backward compat) | pre-C48 persisted state has no `stage` | `riskEscalation:{level:'high',sources:[...]}` (no `stage`) → still demands `verification-evidence` (fail-closed) | same fixture |
| 6 | edge (malformed) | `stage:'loud'` / `stage:42` persisted | treated as enforcing — `verification-evidence` demanded; no throw | same fixture |
| 7 | edge (boundary) | stage `off` mid-run | `computeRiskEscalation` with stage `off` → `null`; persisted field dropped (C47 contract unchanged) | existing test pattern |
| 8 | happy | `stage` survives compaction | `compactRouteSummary({riskEscalation:{level:'high',sources:['risk-floor'],stage:'shadow'}})` → `riskEscalation.stage === 'shadow'` | direct call |

## Test Files

- `tests/index/routeTaskRiskEscalation.test.js` — cases 1, 4, 7, 8 (extend existing file).
- `tests/hooks/executionLedgerRiskGate.test.js` — cases 2, 3, 5, 6 (extend existing file).

## Verification Commands

```bash
yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs
diff .claude/ukit/runtime/execution-ledger.mjs template_project/.claude/ukit/runtime/execution-ledger.mjs
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `computeRiskEscalation` returns `stage` on every non-`off` result; `off` → `null` (unchanged).
- [ ] `requiredEvidence` enforces iff `level==='high' && stage!=='shadow'`; absent/malformed `stage` enforces.
- [ ] Both mirror pairs byte-identical (`diff` exits 0).
- [ ] Advisory segments (`escalate=`, `escalatedTier`/`tierLane`) unchanged under shadow.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `resolveRouteStage(config, 'escalation')` → `'off'|'shadow'|'canary'|'default'` (existing export in `route-task.mjs`); `routeSummary.riskEscalation` persisted via `compactRouteSummary` (existing).
- Produces: `routeSummary.riskEscalation.stage: 'shadow'|'canary'|'default'` — read by `requiredEvidence` in `execution-ledger.mjs`; relied on by TASK-004's config flip (shadow must not enforce before the keys roll).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Design choice recorded in SPEC §14: shadow suppresses only state-checked
enforcement (the Stop-gate evidence demand). Advisory text stays identical to
canary/default — suppressing it would make shadow invisible and break the M05.1
ceremony-delta measurement. Fail-closed on absent/malformed `stage` so pre-C48
persisted records keep enforcing until re-stamped.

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

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (ExT003)
RED_OUTPUT: |
  $ ../../node_modules/.bin/vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
   × FR-006: high risk escalation re-checks verification at Stop > stage shadow suppresses the verification-evidence demand (advisory only)
   × computeRiskEscalation (FR-005) > risk-floor escalates immediately — one rung, risk-floor: reason
   × computeRiskEscalation (FR-005) > stuck-risk fires from the advanced continuationState
   × computeRiskEscalation (FR-005) > never de-escalates — previous high survives empty current signals
   × computeRiskEscalation (FR-005) > replay is a no-op — identical inputs yield an identical result
   × computeRiskEscalation (FR-005) > per-source flag disables that source
   × computeRiskEscalation (FR-005) > stamps the resolved stage on every non-off result (canary/default)
   × routeTask — escalate= segment (FR-005) > emits escalate=high(risk-floor) on the route line for a high-risk route
  AssertionError: expected { level: 'high', …(1) } to deeply equal { level: 'high', …(2) }
  - Expected  + Received
    Object { "level": "high", "sources": Array ["risk-floor"], - "stage": "shadow" }
   Test Files  2 failed (2)
        Tests  8 failed | 13 passed (21)

SUMMARY: `computeRiskEscalation` now returns `{ level, sources, stage }` with `stage` = resolved `resolveRouteStage(config, 'escalation')` (`off` still returns `null` first); `requiredEvidence` demands `verification-evidence` iff `level === 'high' && stage !== 'shadow'` — absent/malformed stage fails closed. Advisory surface (`escalate=` segment, `escalatedTier`, `tierLane`) unchanged under shadow; `compactRouteSummary` spreads `riskEscalation` wholesale so `stage` persists with no whitelist change.

TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases covered (cases 5 and 7 already existed and still pass; case 4 extended the existing e2e test with escalatedTier/tierLane assertions).

FILES_CHANGED:
  - template_project/.claude/ukit/index/route-task.mjs: computeRiskEscalation resolves stage once, returns it on every non-off result
  - template_project/.claude/ukit/runtime/execution-ledger.mjs: requiredEvidence suppresses verification-evidence when persisted stage === 'shadow'
  - .claude/ukit/index/route-task.mjs + .claude/ukit/runtime/execution-ledger.mjs: gitignored runtime mirror synced byte-identical (worktree-local, not committed)
  - tests/index/routeTaskRiskEscalation.test.js: stage stamped on all toEqual shapes; new canary/default stamping test; new compaction-survival test; e2e asserts advisory lane under shadow
  - tests/hooks/executionLedgerRiskGate.test.js: new shadow-suppression, canary/default enforcement, malformed-stage fail-closed tests

TESTS_ADDED:
  - tests/index/routeTaskRiskEscalation.test.js: 'stamps the resolved stage on every non-off result (canary/default)', 'riskEscalation.stage survives compaction for the Stop-gate re-check'
  - tests/hooks/executionLedgerRiskGate.test.js: 'stage shadow suppresses the verification-evidence demand (advisory only)', 'stage %s still enforces the verification-evidence demand' (canary, default), 'a malformed stage %p fails closed — still enforces' ('loud', 42)

VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
  result: 21 pass / 0 fail
  output_excerpt: |
     ✓ tests/hooks/executionLedgerRiskGate.test.js (10 tests) 6ms
     ✓ tests/index/routeTaskRiskEscalation.test.js (11 tests) 189ms
     Test Files  2 passed (2)
          Tests  21 passed (21)
  command: diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs
  result: exit 0 (byte-identical)
  command: diff .claude/ukit/runtime/execution-ledger.mjs template_project/.claude/ukit/runtime/execution-ledger.mjs
  result: exit 0 (byte-identical)

ISSUES: none — note the root `.claude/ukit` tree is gitignored, so the worktree mirror was populated by copying the main checkout's tree then overlaying the two edited files; only template_project copies are committed.

Status: PASS
Note: none

HANDOFF_TO_REVIEWER: yes — orchestrator flips INDEX.md to pending_review per pipeline contract.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model refusal waived — task file carries human-approved Model-Tier Guard Override: gateway binds all tiers to devin/swe-2)
VERIFICATION_RERUN:
  command: yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
  result: 21 pass / 0 fail
  command: diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs
  result: exit 0 (byte-identical)
  command: diff .claude/ukit/runtime/execution-ledger.mjs template_project/.claude/ukit/runtime/execution-ledger.mjs
  result: exit 0 (byte-identical)
TEST_PLAN_COVERAGE: all-followed — 8/8 cases; cases 5 (no-stage fail-closed) and 7 (off→null) pre-existed and still pass; RED_OUTPUT contains real vitest assertion failures
FINDINGS:
  critical: none
  important: none
  minor:
    - file: template_project/.claude/ukit/index/route-task.mjs:3715-3725 — FR-005 comment block above computeRiskEscalation documents sources/levels/off but not the new `stage` field on the return shape; one-line mention would keep the doc comment complete
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model unverified (same gateway-bound model as reviewer) — human please confirm before merge per isolation contract. Diff is minimal and correct: additive `stage` field, fail-closed on absent/malformed stage, all riskEscalation consumers (applyEscalationToRouteSummary, appendRiskEscalationSegment, compactRouteSummary) verified unaffected.
