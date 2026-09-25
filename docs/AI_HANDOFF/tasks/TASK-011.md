# TASK-011 — decision client+protocol: never-throws requestBatch + candidates guard

- Status: `ready`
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
