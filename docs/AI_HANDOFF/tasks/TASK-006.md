# TASK-006 — F-RC-2: hook-chain-runner exits after verdict

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

In-proc `.mjs` chain steps run under `Promise.race`; on timeout the verdict is
emitted but the abandoned promise keeps live libuv requests, pinning the event
loop — the host waits the full registered 30–73s timeout per tool call. After
the verdict is written, the runner process must exit promptly.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — Promise.race step
  wrapper (:166-219), verdict emit paths (:565-635)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | verdict emitted → process exits within a small bound (e.g. <2s) even when a step's promise never settles | process gone, verdict on stdout | step that hangs forever |
| 2 | edge | stdout verdict fully flushed before exit (no truncated JSON) | stdout parses as complete verdict JSON | slow/large verdict write |
| 3 | regression | timed-out in-proc step → host does NOT wait full registered timeout | RED before fix (process lingers), GREEN after | pinned-loop step |

## Test Files

- `tests/hooks/chainWiringModuleSteps.test.js` or `tests/hooks/hookChainRunner*.test.js` — extend nearest existing; else new `tests/hooks/hookChainRunnerExit.test.js`

## Verification Commands

```bash
yarn test tests/hooks/
node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs
yarn test
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none) — emit contract (verdict JSON on stdout) unchanged

---

## Discussion

(chưa có comment)

---
