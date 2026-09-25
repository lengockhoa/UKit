# TASK-002 — Liveness/progress observation classifier

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G2-FR03), §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/liveness.js`: a pure function classifying a
sampled observation (`processAlive`, output-byte delta, elapsed times) into
`live_progressing | silent_live | stalled | exited | timeout`. Never returns
an operation terminal state; silence alone never implies death.

## Target Files

- `src/core/agentRuntime/liveness.js` — new module per SPEC §4.
- `tests/core/agentRuntime/liveness.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | alive + new output bytes → `live_progressing` | correct class | sample with bytesDelta>0 |
| 2 | edge | alive, zero output past `silentAfterMs` but < `stallTimeoutMs` → `silent_live`; past stall → `stalled` | two non-terminal classes, never `exited` | fake elapsed times |
| 3 | edge | wall clock ≥ `wallTimeoutMs` → `timeout` regardless of liveness; dead process → `exited` | `timeout`, `exited` | boundary ±1 ms |
| 4 | edge | malformed sample (missing fields) → conservative non-terminal class `silent_live`, no throw | typed result pinned to `silent_live` | `{}` input |

## Test Files

- `tests/core/agentRuntime/liveness.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/liveness.test.js
```

## Acceptance Criteria

- [ ] `classifyObservation(sample, prev, policy)` frozen per SPEC §4.
- [ ] Pure function — no I/O, no clock; all times passed in.
- [ ] `stalled`/`silent_live` are non-terminal observations; policy carries
  `silentAfterMs`, `stallTimeoutMs`, `wallTimeoutMs`, `stallAction`.
- [ ] No regression; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`.
- Produces: `classifyObservation(sample, prev, policy)` where
  `sample = { processAlive, bytesWritten, lastOutputAt, startedAt, now }` →
  one of `'live_progressing'|'silent_live'|'stalled'|'exited'|'timeout'` —
  consumed by TASK-003 supervisor tick loop.

---

## Discussion

(chưa có comment)

---
