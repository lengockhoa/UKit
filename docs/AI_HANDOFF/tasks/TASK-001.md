# TASK-001 — Tighten thresholds + cumulative session pressure (source)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (A + B)

## Goal

Make auto-compact actually fire during long sessions of many small features. Lower the default
soft threshold + tighten the hard ratio in `buildCompactThresholds`, and add a cumulative
`sessionTokens` accumulator so steady small prompts/outputs add up and cross soft/hard phases
(instead of being capped at the last 12 entries). All changes in the canonical source only.

## Target Files

- `src/core/compact/threshold.js` —
  - `buildCompactThresholds()`: lower default `softThreshold` (config `compact.tokenThreshold`
    default) below 100,000 and tighten the `hardThreshold` multiplier.
  - Add a cumulative `sessionTokens` field: accumulate prompt/output token cost in
    `registerPromptPressure` / `registerOutputPressure`; surface it through
    `buildCompactPressureState`; include it in `computeEstimatedTotalTokens`.
  - Decay/reset `sessionTokens` inside `registerThresholdCompactPlan` when a hard plan registers
    (unbounded-growth guard).
  - Keep config precedence: explicit `compact.tokenThreshold` still wins.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `buildCompactThresholds uses new lower default soft threshold` | `softThreshold` < 100,000 and equals new default; `hardThreshold` = tightened multiple of soft | `buildCompactThresholds({})` |
| 2 | unit (happy) | `cumulative pressure escalates monitor → soft over many small prompts` | After N small prompts (each individually below threshold), `phase` becomes `soft`; before the fix it stayed `monitor` | loop `registerPromptPressure` with small prompt text, lowered `tokenThreshold` |
| 3 | unit (happy) | `accumulated small session yields active compact plan` | `buildThresholdCompactPlan(...).active === true` for the accumulated state | state from test 2 |
| 4 | unit (edge) | `sessionTokens decays after hard compact plan registers` | accumulated `sessionTokens` after `registerThresholdCompactPlan({active:true,phase:'hard',...})` is strictly less than before | high-pressure hard state |
| 5 | unit (edge) | `explicit config tokenThreshold overrides new default` | `buildCompactThresholds({compact:{tokenThreshold:600}}).softThreshold === 600` | explicit config |
| 6 | regression | existing hysteresis + cooldown assertions | all current `compactThreshold.test.js` cases stay green | existing suite |

## Test Files

- `tests/core/compactThreshold.test.js` — extend with tests 1–5 above; keep existing cases (test 6).

## Verification Commands

```bash
yarn test tests/core/compactThreshold.test.js
yarn test tests/core/tokenPipeline.test.js
```

## Acceptance Criteria

- [ ] Default `softThreshold` < 100,000 and `hardThreshold` tightened (asserted by test 1).
- [ ] Cumulative `sessionTokens` accumulates across many small prompts → `phase` reaches `soft`
      (test 2) and `buildThresholdCompactPlan` returns `active: true` (test 3).
- [ ] `sessionTokens` decays/resets after a hard compact plan registers (test 4).
- [ ] Explicit `compact.tokenThreshold` still overrides the default (test 5).
- [ ] All existing `compactThreshold.test.js` assertions still pass (test 6).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-06-10 · planner · claude-opus-4-8
Root cause: `softThreshold` default 100,000 + estimate capped at last 12 entries → `monitor`
forever. This task owns `src/core/compact/threshold.js` exclusively. The identical change must be
mirrored into the runtime hook by TASK-002 (which depends on this). Do NOT edit
`.claude/ukit/runtime/compact-threshold.mjs` here.

---
