# TASK-002 — Bounded priority scheduler with burst coalescing (runtimeScheduler.js)

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G3-FR02), §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/decision/runtimeScheduler.js`: `createScheduler` — a 3-tier
queue (critical / decision / progress) with coalesce window for redundant
progress, `maxQueue` bound that critical bypasses, serial drain through
injected `decideFn`/`emitFn`, and `stats()`. Terminal/critical events are
never dropped, never coalesced, never starved.

## Target Files

- `src/decision/runtimeScheduler.js` — new module per SPEC §4.
- `tests/decision/runtimeScheduler.test.js` — new test file.

## Progress

- RED: `tests/decision/runtimeScheduler.test.js` (5 tests) failed on missing module.
- GREEN: `src/decision/runtimeScheduler.js` implemented; all 5 tests pass.


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | classified critical item submitted then `flush()` → emitFn called with item; decision item → decideFn called once | order: critical drained before lower tiers | fake decideFn/emitFn spies |
| 2 | edge | 1,000 progress items, same coalesceKey, inside window + 1 interleaved `failed` critical → decideFn calls ≤1 per key, critical emitted, `stats().coalesced` ≥ 999 | terminal never dropped/starved | fake clock, coalesceWindowMs=250 |
| 3 | edge | queue at `maxQueue` (256), non-critical submit → `{accepted:false, code:'queue_full'}`; critical submit → accepted | typed reject; bound enforced | prefilled queue |
| 4 | edge | decideFn rejects/throws → Fallback `{decidedBy:'fallback', code:'invalid'}` emitted; drain continues; timeout via fake clock → `code:'timeout'` | zero unhandled rejections | throwing decideFn |
| 5 | edge | `close()` mid-burst → pending progress summarized in DrainReport/stats; no dangling timers | clean shutdown, no leak | open window pending |

## Test Files

- `tests/decision/runtimeScheduler.test.js`

## Verification Commands

```bash
yarn vitest run tests/decision/runtimeScheduler.test.js
```

## Acceptance Criteria

- [ ] `createScheduler(opts)` + `submit`/`flush`/`stats`/`close` per SPEC §4.
- [ ] Critical bypasses `maxQueue` and coalescing; progress coalesces by key.
- [ ] decideFn failure → typed Fallback emitted via emitFn; scheduler survives.
- [ ] No I/O/config inside module; all deps injected (`now`, decideFn, emitFn).
- [ ] No regression; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none — consumes SPEC §4 classified-item shape via fixture literals)

## Interfaces

- Consumes: classified item `{ action, priority, coalesceKey?, decisionKey?,
  reason }` (SPEC §4 — same shape TASK-001 produces; do not import
  runtimeFilter).
- Produces: `Scheduler` consumed by TASK-003 wiring (`decideFn` =
  `runtimeDecider.decide`, `emitFn` = host boundary) and any future G4
  scheduler host. `Fallback` object shape: `{decidedBy:'fallback', code,
  action}` with `code ∈ timeout|invalid|unavailable|low_confidence|abstained`.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- RED: new `tests/decision/runtimeScheduler.test.js` failed (module not found) before implementation.
- GREEN: `src/decision/runtimeScheduler.js` — 3-tier queue (critical/decision/progress), coalesce-by-key with `coalesceWindowMs` maturation (latest wins), `maxQueue` bound bypassed by critical, serial drain, decideFn throw→`invalid` fallback, timeout→`timeout` fallback, `close()` clears timers and records `closedWith`.
- VERIFY: `yarn vitest run tests/decision/runtimeScheduler.test.js` → 5/5 passed (in-worktree, node_modules symlinked).
- Notes: no I/O/config; all deps injected (`decideFn`, `emitFn`, `now`, `coalesceWindowMs`, `maxQueue`, `decisionTimeoutMs`); changes left UNCOMMITTED.
