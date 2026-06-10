# TASK-002 — Mirror threshold logic into runtime hook (parity)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (Sync invariant)

## Goal

Carry TASK-001's threshold + cumulative-pressure change into the runtime hook
`.claude/ukit/runtime/compact-threshold.mjs`, which today holds a byte-for-byte copy of the
threshold logic. After this task, the runtime mirror and the source produce identical default
soft/hard thresholds and the same accumulation/decay behavior.

## Target Files

- `.claude/ukit/runtime/compact-threshold.mjs` — apply the same edits TASK-001 made to
  `buildCompactThresholds`, `registerPromptPressure`, `registerOutputPressure`,
  `buildCompactPressureState`, `computeEstimatedTotalTokens`, and `registerThresholdCompactPlan`.
  (Do NOT touch `src/core/compact/threshold.js` here — TASK-001 owns it.)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `runtime mirror default thresholds match source` | `runtime.buildCompactThresholds({})` equals `source.buildCompactThresholds({})` for `softThreshold` and `hardThreshold` | import both modules |
| 2 | unit (edge) | `runtime mirror accumulates session pressure like source` | feeding the same small prompts into both modules yields the same `phase` transition (monitor → soft) | identical prompt loop, lowered threshold |
| 3 | parity (cli) | parity command exits 0 | the §5 parity node one-liner prints `PARITY OK` and exits 0 | run command |

## Test Files

- `tests/core/compactRuntimeParity.test.js` — new file: imports
  `../../.claude/ukit/runtime/compact-threshold.mjs` and `../../src/core/compact/threshold.js`,
  asserts tests 1–2.

## Verification Commands

```bash
yarn test tests/core/compactRuntimeParity.test.js
node -e "Promise.all([import('./src/core/compact/threshold.js'), import('./.claude/ukit/runtime/compact-threshold.mjs')]).then(([s, r]) => { const a = s.buildCompactThresholds({}); const b = r.buildCompactThresholds({}); if (a.softThreshold !== b.softThreshold || a.hardThreshold !== b.hardThreshold) { console.error('PARITY FAIL', a, b); process.exit(1); } console.log('PARITY OK', a); })"
```

## Acceptance Criteria

- [ ] `runtime.buildCompactThresholds({})` defaults equal source defaults (test 1).
- [ ] Runtime mirror accumulates session pressure identically (test 2).
- [ ] Parity node command prints `PARITY OK` and exits 0 (test 3).
- [ ] No edits to `src/core/compact/threshold.js` in this task.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 <!-- must be finalized first; this task copies its logic -->

---

## Discussion

### 2026-06-10 · planner · claude-opus-4-8
Separate wave from TASK-001 so the two copies of the same file-content are never edited in the
same wave. Copy the FINAL TASK-001 logic, then assert parity. If TASK-001's variable/function
shape changed, mirror exactly.

---
