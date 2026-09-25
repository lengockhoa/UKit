# TASK-002 — Liveness/progress observation classifier

- Status: `in_progress`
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

- RED → GREEN: `tests/core/agentRuntime/liveness.test.js` (12 tests) written
  first, failed on missing module, then `src/core/agentRuntime/liveness.js`
  implemented; full file green.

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

- [x] `classifyObservation(sample, prev, policy)` frozen per SPEC §4.
- [x] Pure function — no I/O, no clock; all times passed in.
- [x] `stalled`/`silent_live` are non-terminal observations; policy carries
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

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done
- FILES: `src/core/agentRuntime/liveness.js` (new),
  `tests/core/agentRuntime/liveness.test.js` (new, 12 tests)
- API: `classifyObservation(sample, prev, policy)` →
  `'live_progressing'|'silent_live'|'stalled'|'exited'|'timeout'`; pure, no
  I/O/clock; also exports frozen `LIVENESS_CLASSES` array.
- Semantics: wall-clock ≥ `wallTimeoutMs` → `timeout` (dominates exit at same
  tick); `processAlive:false` → `exited`; `bytesWritten` delta > 0 →
  `live_progressing`; silence ≥ `stallTimeoutMs` → `stalled`; ≥ `silentAfterMs`
  → `silent_live`; malformed/missing fields → conservative non-terminal
  (`silent_live` / `live_progressing`), never throws, never a terminal
  operation state.
- VERIFY: `./node_modules/.bin/vitest run tests/core/agentRuntime/liveness.test.js`
  → 12/12 pass (worktree node_modules symlinked to main repo).
- Changes left UNCOMMITTED.

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25
- Model-Tier Guard Override (PLAN.md): executor == reviewer model; standing
  human-approved override applied; verification independently re-run.
- VERIFICATION_RERUN: `./node_modules/.bin/vitest run
  tests/core/agentRuntime/liveness.test.js` → 12/12 pass.
- VERDICT: **APPROVED**
- Notes: precedence order (timeout > exited > progressing > stalled >
  silent_live) is correct and boundary-pinned; pure/no-clock contract holds;
  malformed samples degrade to non-terminal classes without throwing. Minor
  (non-blocking): `processAlive !== false` treats an absent field as alive —
  consistent with the conservative-malformed contract, documented for
  downstream TASK-003 callers.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C64 precedent). Reviewer independently re-ran Verification Commands.
