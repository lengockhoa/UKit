# TASK-032 — Add liveness integration suite and classifier

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H01–H25

## Goal
Create deterministic integration coverage that distinguishes hook, process-tree, index, lock/Stop, context, and upstream streaming stalls and proves all C19 latency bounds.

## Target Files
- `tests/liveness/hangScenarios.test.js` — isolated scenario harness.
- `src/diagnostics/classifyHang.js` — evidence-only classifier.
- `tests/liveness/classifyHang.test.js` — classification matrix.
- `package.json` — add `test:liveness` only if project convention permits.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | reproduced C19 hang fixtures | all formerly unbounded paths finish within scenario ceilings |
| happy | normal prompt/tool/Stop lifecycle | no false hang classification; behavior preserved |
| edge | grandchild ignores TERM | no surviving PID after escalation |
| edge | hung Git plus symlink escape | bounded abort and no outside-root output |
| state | concurrent Stop/lock contention | no lost update or duplicate decision |
| context | large transcript/cap mismatch | bounded read and correct threshold |
| upstream | no hook active, stream idle | classify `gateway-stream-idle`, not UKit hook |

## Test Files
- `tests/liveness/hangScenarios.test.js`
- `tests/liveness/classifyHang.test.js`

## Verification Commands
```bash
yarn vitest run tests/liveness/hangScenarios.test.js tests/liveness/classifyHang.test.js
yarn test
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Tests use fake clocks/processes/filesystems where possible and leave no child behind.
- [ ] Every C19 finding maps to a scenario or targeted test reference.
- [ ] Classifier returns `unknown` when evidence is insufficient; never guesses.
- [ ] Full suite passes at cycle boundary.

## Dependencies
- TASK-013 through TASK-031

## Interfaces
- Consumes: redacted hook telemetry, process result, index error, stream timing.
- Produces: `{class,confidence,evidenceIds,recommendedNextCheck}`.

## Discussion
This is the final wave gate, not a substitute for each task's RED→GREEN regression test.
