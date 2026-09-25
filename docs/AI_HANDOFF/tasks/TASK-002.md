# TASK-002 — G6: resource policy (selectResourcePolicy)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR03, §4, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pure `selectResourcePolicy({cpuPressure, eventClass, queueDepth})` in
`src/core/agentRuntime/resourcePolicy.js`: under CPU/storage pressure,
coalesce or boundedly defer progress-class observations while terminal,
failure, permission and user-input events always `emit` (DR-FR09 — never
drop critical). Unknown event class → `emit` (fail open for correctness).

## Target Files

- `src/core/agentRuntime/resourcePolicy.js` — new module.
- `tests/core/agentRuntime/resourcePolicy.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | progress observation, elevated pressure → `coalesce`/`defer` | `action` ∈ {`coalesce`,`defer`}, `maxDeferMs` bounded number, reason typed | `{cpuPressure:'elevated', eventClass:'progress', queueDepth:3}` |
| 2 | unit | terminal/failure/permission/user-input under `critical` → `emit` | `action:'emit'` for each critical class regardless of pressure/depth | 4 fixture rows, pressure `critical`, queueDepth 100 |
| 3 | edge | progress under `normal` pressure | `action:'emit'` (no gratuitous deferral when idle) | pressure `normal` |
| 4 | edge | unknown/malformed eventClass or malformed input | `action:'emit'`, reason `class:unknown`\|`malformed`; never throws | `eventClass:'???'`, `null` input |
| 5 | edge | progress deferral is bounded, never a drop | `defer` result always carries `maxDeferMs > 0` finite; no `action:'drop'` exists in the contract | pressure `critical`, progress |
| 6 | edge | result immutability | returned decision frozen; inputs unmutated | deep-freeze assertion |

## Test Files

- `tests/core/agentRuntime/resourcePolicy.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/resourcePolicy.test.js
yarn vitest run tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Critical classes `emit` under every pressure/queueDepth combination.
- [ ] `defer` always carries finite positive `maxDeferMs`; no drop action.
- [ ] Unknown class → `emit`; malformed input never throws.
- [ ] Pure module: no fs/config/model imports; no supervisor/scheduler edits
  in this task.
