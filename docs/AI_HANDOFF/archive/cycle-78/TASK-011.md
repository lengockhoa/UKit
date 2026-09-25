# TASK-011 — decision client+protocol: never-throws requestBatch + candidates guard

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-017, FR-018
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Two drift/guard bugs in the decision plane: `client.requestBatch` rethrows `encodeBatch` errors (shipped twin `unic-decision.mjs:575-586` already catches → `outcome('invalid','malformed-question')`); `protocol.validateValue` choice branch derefs `question.candidates` without `Array.isArray` (score branch at :186 already guards).

## Target Files

- `src/decision/client.js` — wrap encodeBatch/JSON.stringify (:266) + generalize assertStateBudget rethrow (:194-200) → `outcome('invalid', {fallbackCode:'malformed-question', checkpoint})` mirroring the shipped twin.
- `src/decision/protocol.js` — choice branch (:171-174): `if (!Array.isArray(question.candidates) || !question.candidates.includes(value)) return 'out-of-enum';`

## Progress

- 2026-09-25T18:58:32+07:00 · milestone: never-throws requestBatch + validateValue candidates guard · last-green: 3 verification files (43 tests) + tests/decision/ dir (134 tests) all pass · files: src/decision/client.js, src/decision/protocol.js, template_project/.claude/ukit/index/unic-decision.mjs, tests/decision/client.test.js, tests/decision/protocol.test.js, tests/index/unicDecision.test.js · drift: twin + its parity test updated per task §Interfaces "twin drift check" — twin had the same DEC-2 `.includes` deref at :187
- 2026-09-25T19:27:40+07:00 · milestone: fix round 1 — twin requestBatch cyclic-packet guard · last-green: 3 verification files (44 tests) + tests/decision/ dir (134 tests) all pass · files: template_project/.claude/ukit/index/unic-decision.mjs, src/decision/client.js, tests/index/unicDecision.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | requestBatch with valid questions | normal typed DecisionBatchResult | stub transport |
| 2 | edge (malformed question) | choice question w/o candidates → requestBatch | resolves `outcome('invalid')` fallbackCode 'malformed-question'; NO throw | question missing candidates |
| 3 | edge (non-array candidates) | parseBatchResponse tool-call for choice question, candidates=undefined | validateValue → 'out-of-enum'; no TypeError | hand-built response+question |
| 4 | regression | direct requestBatch with malformed question | promise resolves (never throws) | fixture from #2 |

## Test Files

- `tests/decision/client.test.js` — cases 1,2,4 (file exists).
- `tests/decision/protocol.test.js` — case 3 (file exists).

## Verification Commands

```bash
yarn vitest run tests/decision/client.test.js tests/decision/protocol.test.js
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
- Produces: `requestBatch(...)` → never throws; malformed input → `outcome('invalid', {fallbackCode:'malformed-question'})`. `parseBatchResponse(response, questions)` → 'out-of-enum' for non-array candidates. Parity note: after fixing client.js, check whether `template_project/.claude/ukit/index/unic-decision.mjs` needs the same protocol.js DEC-2 guard (twin drift check — if the twin has an inline protocol copy, mirror it; tests/index/unicDecision.test.js covers parity).

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec011

### RED_OUTPUT (before fix — new tests only)

```
× requestBatch > returns malformed-question (never throws) for a choice question without candidates
    TypeError: choice question requires a non-empty candidates array. (protocol.js:45, uncaught → requestBatch rejected)
× requestBatch > resolves malformed input instead of rejecting — requestBatch never throws
    AssertionError: promise rejected "TypeError: choice question requires a non…" instead of resolving
× requestBatch > returns malformed-question for a cyclic statePacket — serialization never throws
    RangeError: Maximum call stack size exceeded (statePacket.js:89 stableStringify)
× parseBatchResponse > reports out-of-enum — never TypeErrors — when a choice question lacks candidates
    TypeError: Cannot read properties of undefined (reading 'includes') (protocol.js:175)
× protocol parity > non-array candidates resolve to out-of-enum on both sides — no TypeError
    TypeError: Cannot read properties of undefined (reading 'includes') (unic-decision.mjs:187)
Test Files 3 failed (3) | Tests 5 failed | 38 passed (43)
```

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/decision/client.test.js tests/decision/protocol.test.js tests/index/unicDecision.test.js
 ✓ tests/decision/protocol.test.js (15 tests) 4ms
 ✓ tests/decision/client.test.js (17 tests) 48ms
 ✓ tests/index/unicDecision.test.js (11 tests) 357ms
 Test Files  3 passed (3)
      Tests  43 passed (43)

$ ../../node_modules/.bin/vitest run tests/decision/     # regression sweep
 Test Files  12 passed (12)
      Tests  134 passed (134)
```

- Status: DONE
- Note: DEC-1 — wrapped `JSON.stringify(encodeBatch(...))` mirroring shipped twin :575-586 (`outcome('invalid', {fallbackCode:'malformed-question', checkpoint, detail})`), and generalized the assertStateBudget rethrow: `state-too-large` code keeps its own typed outcome, every other throw inside serialize/classify/budget (e.g. cyclic packet → RangeError) resolves to 'malformed-question' instead of rejecting — `requestBatch` never throws. DEC-2 — `Array.isArray(question.candidates)` guard applied in both `src/decision/protocol.js:175` and its drifted twin `unic-decision.mjs:187` (twin had the same deref); twin parity test added.

---

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md §Model-Tier Guard Override applies; separation via independent subagent + fresh rerun)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/decision/client.test.js tests/decision/protocol.test.js tests/index/unicDecision.test.js
  result: 43 pass / 0 fail (plus tests/decision/ sweep: 134 pass / 0 fail)
TEST_PLAN_COVERAGE: all-followed — cases 1,2,4 in client.test.js, case 3 in protocol.test.js, twin parity test added; ≥2 edge cases satisfied; RED_OUTPUT contains real assertion/stack failures
FINDINGS:
  critical: (none)
  important:
    - file: template_project/.claude/ukit/index/unic-decision.mjs:547-548 — twin `requestBatch` still calls `stableStringify(batch?.statePacket)` unguarded; cyclic statePacket → `RangeError: Maximum call stack size exceeded` (verified via direct module invocation). src/decision/client.js:224-242 now resolves the same input to `outcome('invalid','malformed-question')`, so the two sides diverge on the exact input class this task's tests exercise. Fix: wrap twin's serialize→questionText→budget section (~:546-556) in try/catch returning `outcome('invalid', {fallbackCode:'malformed-question', checkpoint, detail})`, keep `stateBudgetExceeded` → 'state-too-large' typed outcome, extend tests/index/unicDecision.test.js parity test to a cyclic packet.
  minor:
    - file: src/decision/client.js:238 — fallback outcome includes `checkpoint: undefined` when serialize throws before resolveCheckpoint; everywhere else checkpoint is a string. Cosmetic — consider `checkpoint ?? null` for result-shape consistency.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Lint/typecheck gate N/A (no such script in package.json). Executor-model override per PLAN.md honored — same-model is expected on this host.

---

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Fix011

### FINDING ADDRESSED

- important: `unic-decision.mjs:547-548` — twin `requestBatch` called `stableStringify(batch?.statePacket)` unguarded; cyclic statePacket → `RangeError`. Wrapped the serialize→questionText→classify→checkpoint→budget section (~:552-572) in try/catch mirroring `src/decision/client.js:219-246`: throws inside that region resolve `outcome('invalid', {fallbackCode:'malformed-question', checkpoint: checkpoint ?? null, detail})`; the `stateBudgetExceeded` → 'state-too-large' typed outcome is preserved inside the try. `sensitiveGate` onward unchanged.
- minor: `src/decision/client.js:238` — applied `checkpoint ?? null` on both catch-branch outcomes for result-shape consistency (string | null, never `undefined`).

### RED_OUTPUT (new parity test vs pre-fix twin — captured by stashing the twin fix)

```
× requestBatch resolves malformed-question — never throws — on a cyclic statePacket
    RangeError: Maximum call stack size exceeded (unic-decision.mjs:114 stableStringify, recursive :119)
Test Files 1 failed (1) | Tests 1 failed | 11 passed (12)
```

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/decision/client.test.js tests/decision/protocol.test.js tests/index/unicDecision.test.js
 ✓ tests/decision/protocol.test.js (15 tests)
 ✓ tests/decision/client.test.js (17 tests)
 ✓ tests/index/unicDecision.test.js (12 tests)   # +1 new cyclic-packet parity test
 Test Files  3 passed (3)
      Tests  44 passed (44)

$ ../../node_modules/.bin/vitest run tests/decision/     # regression sweep
 Test Files  12 passed (12)
      Tests  134 passed (134)
```

- Status: DONE
- FILES_CHANGED: `template_project/.claude/ukit/index/unic-decision.mjs` (try/catch around serialize→budget), `src/decision/client.js` (checkpoint ?? null, minor), `tests/index/unicDecision.test.js` (cyclic statePacket requestBatch parity test).

---

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (single-model host — PLAN.md §Model-Tier Guard Override applies; separation via independent subagent + fresh rerun)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/decision/client.test.js tests/decision/protocol.test.js tests/index/unicDecision.test.js
  result: 44 pass / 0 fail (plus tests/decision/ sweep: 134 pass / 0 fail) — re-run on main this round
TEST_PLAN_COVERAGE: all-followed — fix-round parity test (cyclic statePacket requestBatch, never throws → 'malformed-question') verified RED in executor's stash-capture and present in tests/index/unicDecision.test.js:259-279 with real assertions
FINDINGS:
  critical: (none)
  important: (none — prior important finding verified fixed: twin serialize→questionText→classify→checkpoint→budget block is inside try at unic-decision.mjs:550-572; stateBudgetExceeded 'state-too-large' early return preserved inside the try; catch resolves outcome('invalid','malformed-question') with checkpoint ?? null; cyclic packet now resolves without throwing on both sides)
  minor: (none — prior minor finding verified fixed: checkpoint ?? null applied on both catch-branch outcomes in src/decision/client.js:236-243 and in twin catch :570-573)
NEXT_STATUS_FOR_INDEX: approved
NOTES: Both round-1 findings verified in code and by test rerun; requestBatch never-throws contract is now symmetric across src/ and the twin.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
