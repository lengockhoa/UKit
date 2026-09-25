# TASK-002 — G6: resource policy (selectResourcePolicy)

- Status: `pending_review`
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
---

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: AccessibleWildfowl (feature-implementer worktree)
- RED_OUTPUT: `FAIL tests/core/agentRuntime/resourcePolicy.test.js — Failed to load url ../../../src/core/agentRuntime/resourcePolicy.js … Does the file exist?` (module absent → 0 tests collected)
- GREEN: `yarn vitest run tests/core/agentRuntime/resourcePolicy.test.js` → 9/9 pass; regression `yarn vitest run tests/core/agentRuntime/` → 18 files / 177 tests pass.
- Implemented `selectResourcePolicy` (pure, frozen decision, no 'drop' action): critical classes (`terminal|failure|permission|user-input`) always `emit` under any pressure/depth; `progress` defers under `critical` or `elevated`+deep queue (≥8), else coalesces under `elevated` — both with bounded `maxDeferMs` (500/2000ms); `normal` → `emit`; unknown class → `emit`/`class:unknown`; malformed input → `emit`/`malformed`, never throws.
- Files: `src/core/agentRuntime/resourcePolicy.js`, `tests/core/agentRuntime/resourcePolicy.test.js`. Changes UNCOMMITTED.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · VERDICT: **APPROVED**
- EXECUTOR_MODEL == REVIEWER_MODEL: standing Model-Tier Guard Override (PLAN.md §"Model-Tier Guard Override") applies — single-model host, human-approved.
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/resourcePolicy.test.js` → 9/9 pass; `yarn vitest run tests/core/agentRuntime/` → 22 files / 215 tests pass.
- Findings: (a) implementation satisfies all 6 required test cases plus spec invariants — critical classes `emit` under every pressure/depth matrix (2b covers 48 combos); `defer`/`coalesce` always carry finite positive `maxDeferMs`; no `drop` action exists. (b) Pure module confirmed — no fs/config/model imports; frozen decisions; never throws on malformed input (fail-open to `emit` is the correct correctness-first choice). (c) Minor non-blocking nit: `defer` at exactly `queueDepth >= 8` under `elevated` uses the 500ms ceiling shared with `coalesce`, so the coalesce/defer distinction is semantic only — acceptable since the contract only requires the action vocabulary + bounded deferral. (d) `cpuPressure` values outside the known set resolve `malformed` → `emit`, consistent with fail-open.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C68 precedent). Reviewer independently re-ran Verification Commands.
