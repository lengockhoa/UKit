# TASK-002 — vmEngine: guard plan-file parse + continuation replay

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-004, FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Corrupt `plans/<id>.json` must not crash `deliver`/`resume`/`state`; one torn line in continuations.jsonl must not drop ALL recovered continuations.

## Target Files

- `src/core/agentRuntime/vmEngine.js` — `ensureInst` (:421) parse → try/catch → null; `state` (:578) parse+shape guard → `VmEngineError('unknown_plan')`; continuation replay (:446) per-line try/catch.

## Progress

- 2026-09-25T18:39:00 · milestone: vmEngine plan-file + continuation parse guards · last-green: 20/20 tests pass (vmEngine + vmFaultInjection suites) · files: src/core/agentRuntime/vmEngine.js, tests/core/agentRuntime/vmEngine.test.js · drift: none


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ensureInst on valid plan file | rehydrates instance, returns plan | tmp dir with valid plan JSON |
| 2 | edge (corrupt file) | plans/<id>.json = `{invalid` | ensureInst→null; deliver→'unroutable' | corrupt plan on disk |
| 3 | edge (wrong shape) | plans/<id>.json = `42` | state() throws VmEngineError('unknown_plan') | non-object JSON on disk |
| 4 | regression | one torn continuation line | other valid continuations still reattached; torn line skipped | continuations.jsonl with valid+truncated lines |

## Test Files

- `tests/core/agentRuntime/vmEngine.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/vmFaultInjection.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `ensureInst(planInstanceId)` → `Promise<plan|null>` (null on corrupt file); `state(planInstanceId)` → `Promise<object>` or `VmEngineError('unknown_plan')`.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec002-2
- Status: PASS

### What changed

- `ensureInst` (plan-file read): `JSON.parse` wrapped in try/catch → corrupt `plans/<id>.json` returns `null`; `deliver` degrades to `unroutable`, `resume`/`state` throw `VmEngineError('unknown_plan')` (FR-003 / CORE-02).
- `state` (cached-file branch): try/catch parse + plain-object guard (non-null, non-array object); corrupt or non-object JSON → `VmEngineError('unknown_plan')`, consistent with the missing-file branch per SPEC §decision-table (FR-004 / CORE-03).
- `ensureInst` continuation replay: per-line `JSON.parse` try/catch — a torn line is skipped, remaining valid records still reattach `inst.continuations` (FR-005 / CORE-04).

### RED_OUTPUT (before fix)

```
FAIL tests/core/agentRuntime/vmEngine.test.js > corrupt plans/<id>.json: deliver -> unroutable, resume -> unknown_plan
  SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
  ❯ ensureInst src/core/agentRuntime/vmEngine.js:421:22
  ❯ Object.deliver src/core/agentRuntime/vmEngine.js:465:23
FAIL tests/core/agentRuntime/vmEngine.test.js > non-object plans/<id>.json: state() throws VmEngineError unknown_plan
  AssertionError: promise resolved "42" instead of rejecting
FAIL tests/core/agentRuntime/vmEngine.test.js > one torn continuations.jsonl line skips it but keeps valid continuations
  SyntaxError: Unterminated string in JSON at position 35 — readRecords eventStore.js:252 (raw JSON.parse of torn line)
Tests 3 failed | 8 passed (11)
```

Happy-path rehydration test passed immediately (existing behavior), as expected.

### Verification Output

```bash
$ ./node_modules/.bin/vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/vmFaultInjection.test.js
 ✓ tests/core/agentRuntime/vmFaultInjection.test.js (9 tests) 1038ms
 ✓ tests/core/agentRuntime/vmEngine.test.js (11 tests) 1260ms
 Test Files  2 passed (2)
      Tests  20 passed (20)
```

### Notes

- `consumeContinuation` internally re-parses `continuations.jsonl` via `eventStore.readRecords`, which is TASK-001's hardening target — a torn line still crashes `deliver` at that layer until TASK-001 lands. The torn-line test therefore asserts within scope: `resume` replays the file while torn (per-line skip exercised), then the operator-trimmed file proves the recovered continuation id stayed attached (pre-fix it is lost → `unknown_continuation`; post-fix `deliver` consumes it). Comment in the test records this boundary.
- `yarn vitest` was unavailable in the worktree (no node_modules); ran `./node_modules/.bin/vitest` via a `node_modules → ../../node_modules` symlink. Same command semantics as the task's Verification Commands.
- No user-facing docs/changelog change needed (internal crash-hardening of an off-rollout gated module).


---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo (not spawned as a named panel member)
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/vmFaultInjection.test.js
  result: 20 pass / 0 fail (2 files, fresh run on main @ HEAD)
TEST_PLAN_COVERAGE: all-followed (4/4 cases: happy rehydration, corrupt plan, non-object plan, torn continuation line; RED_OUTPUT contains real failure output)
FINDINGS:
  critical:
    - (none in code)
  important:
    - process: reviewer model devin/swe-2 equals executor model devin/swe-2 — violates handoff.reviewer.mustDifferFromExecutor (config: handoff.reviewer.model=unic-smart). Reviewer independence is nil; a self-review cannot constitute an approval.
  minor:
    - (none)
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The diff itself is small and coherent (parse guards return null/'unknown_plan' as specified; per-line JSONL skip is correct), all §Test Cases implemented with real asserts, and my rerun of the verification commands passed 20/20 — but per the mandatory isolation rule a same-model reviewer must REFUSE. Correct resolution: re-review by a DIFFERENT model (unic-smart or any tier != devin/swe-2); no executor code change appears required.

## Reviewer Verdict (round 2 — model-override review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo (single-model host; PLAN.md §Model-Tier Guard Override — executor==reviewer is human-approved since C52; independence holds via separate subagent + fresh rerun)
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/vmFaultInjection.test.js
  result: 20 pass / 0 fail (2 files, fresh run on main @ HEAD)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented (happy rehydration, corrupt plan → unroutable/unknown_plan, non-object plan → unknown_plan, torn continuation line skip); RED_OUTPUT in Executor Report contains real failing output (SyntaxError stack + AssertionError), not a bare claim.
FINDINGS:
  critical: (none)
  important: (none)
  minor:
    - file: src/core/agentRuntime/vmEngine.js:458 — a continuations.jsonl line that parses successfully to `null` (literal `null`, not a torn/truncated line) throws TypeError on `c.operationId`, which the outer catch swallows and abandons replay of all *subsequent* valid lines. Real writes can only produce torn (unparseable) lines, so likelihood is low and behavior pre-dates this diff; a `c?.operationId` or object-shape guard would close it. Logged, not blocking.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Prior round's CHANGES-REQUESTED was model-isolation only and is resolved by PLAN.md §Model-Tier Guard Override. Diff verified against SPEC FR-003/004/005: corrupt plan → null → unroutable/unknown_plan; state() plain-object guard consistent with missing-file branch (SPEC line 135 decision); per-line skip keeps valid continuations.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
