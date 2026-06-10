# PLAN — Auto-compact tighter & more reliable (v1.6.0)

Cycle: 2 · Date: 2026-06-10 · Base: main

## §1 Intent

**Problem.** Users running long conversations (many small, independent features) burn large
token budgets but auto-compact never fires. Compaction stays in `monitor` phase the whole
session, so no soft/hard compact plan is ever produced.

**Root cause (verified in code).**
`buildCompactThresholds()` in `src/core/compact/threshold.js` sets:
- `softThreshold = compact.tokenThreshold` (default **100,000**)
- `hardThreshold = round(soft * 1.2)` = 120,000

`estimatedTotalTokens` is built by `computeEstimatedTotalTokens()` from `baselineTokens`
(capped at 18k) plus only the **last 12** prompts and **last 12** outputs, each summarized
to a small token count. Across many *small* features, each prompt/output is tiny and old
entries are evicted at 12, so the running estimate almost never approaches 100k. Therefore
`resolveCompactPhase()` returns `monitor` and `buildThresholdCompactPlan()` returns
`{ active: false }`. No compaction happens.

**Success looks like.**
- A long session of many small features crosses soft/hard phases and produces an active
  compact plan (`active: true`) well before 100k tokens.
- Pressure **accumulates across the whole session** (cumulative counter) instead of being
  capped at the last 12 entries, so steady small work still triggers compaction.
- Threshold defaults are lower and the hard ratio tighter, shipped as config + runtime
  defaults, version bumped to **1.6.0**.
- All existing compact/token tests still pass; new tests prove the tighter behavior.

## §2 Scope

**In scope.**
- Tighten threshold math + add cumulative session-pressure accumulation in the canonical
  source `src/core/compact/threshold.js`.
- Mirror the identical logic change into the runtime hook
  `.claude/ukit/runtime/compact-threshold.mjs` (kept byte-for-byte in sync today).
- Lower compact defaults in `src/core/runtimeConfig.js` and
  `templates/ukit/storage/config.json`.
- Bump `package.json` version to `1.6.0`.
- Add/extend tests under `tests/core/`.

**Out of scope.**
- Rewriting the summarization / layering / memory-bridge formatting.
- Changing Codex soft-handoff line targets (`compactTarget` lines).
- Editing the live `.ukit/storage/config.json` runtime state (user-owned; defaults flow via
  `runtimeConfig.js` on next install).
- Editing agent prompt docs (CLAUDE.md) beyond what tasks require — none needed.

**Same-file constraint (wave safety).**
`src/core/compact/threshold.js` is touched only by TASK-001. The runtime mirror
`.claude/ukit/runtime/compact-threshold.mjs` is touched only by TASK-002, which **depends on**
TASK-001 (so it runs in a later wave and copies the finalized logic). Config defaults
(`runtimeConfig.js`) and `templates/.../config.json` are split into separate files in TASK-003.
`package.json` version bump is isolated in TASK-004. No two same-wave tasks share a file.

## §3 Approach

Two coordinated mechanisms, plus config/version plumbing.

**A. Lower + tighten thresholds (`buildCompactThresholds`).**
Default `softThreshold` drops from 100,000 to a realistic working budget so compaction can
actually engage in normal long sessions, and the hard band tightens. Driven by config
`compact.tokenThreshold` (new default) and a tighter `hardThreshold` multiplier.
- Trade-off: too low = compaction nags too often; too high = current bug persists. We pick a
  default that fires for genuinely long sessions but leaves short tasks in `monitor`.
- Rejected alternative: keep 100k and only fix the estimator. Rejected because real token
  budgets that matter to users are well under 100k of *summarized* pressure; the threshold
  itself is the primary blocker.

**B. Cumulative session pressure (sticky accumulator).**
Add a `sessionTokens` counter that accumulates each registered prompt/output's token cost and
is NOT evicted with the 12-entry window. `computeEstimatedTotalTokens()` factors in this
cumulative value so many small features add up and cross the threshold.
- Trade-off: cumulative value must be resettable (post-hard-compact) so it doesn't grow
  unbounded forever. We reset/decay it when a hard compact plan registers.
- Rejected alternative: raise the 12-entry window cap. Rejected — still loses old pressure and
  doesn't reflect total session cost.

**C. Config + version plumbing.**
Update default `compact.tokenThreshold` in `runtimeConfig.js` and the template config so fresh
installs ship the tighter value; bump version to 1.6.0.

**Sync invariant.** `src/core/compact/threshold.js` and
`.claude/ukit/runtime/compact-threshold.mjs` currently contain identical threshold logic. Any
change in one MUST be mirrored in the other. TASK-002 exists solely to carry TASK-001's change
into the runtime mirror and assert parity.

## §4 Test Plan (non-negotiable)

| Type | Test Name | Expected |
|------|-----------|----------|
| happy (unit) | `buildCompactThresholds applies new lower default soft threshold` | `softThreshold` equals new default (< 100,000); `hardThreshold` = tightened multiple of soft |
| happy (unit) | `cumulative session pressure escalates monitor → soft over many small prompts` | After N small prompts whose individual cost is below threshold, `estimatedTotalTokens` accumulates and `phase` becomes `soft` (was `monitor` before fix) |
| happy (unit) | `long small-feature session yields an active compact plan` | `buildThresholdCompactPlan` returns `active: true` for an accumulated session that previously returned `active: false` |
| edge (unit) | `cumulative pressure resets/decays after a hard compact plan registers` | After `registerThresholdCompactPlan` with a hard plan, accumulated `sessionTokens` is reduced so it does not grow unbounded |
| edge (unit) | `explicit config tokenThreshold still overrides the new default` | Passing `compact.tokenThreshold` returns that exact soft threshold (config precedence preserved) |
| regression (unit) | `existing soft/hard hysteresis + cooldown tests still pass` | All current `tests/core/compactThreshold.test.js` assertions remain green |
| parity (unit) | `runtime mirror threshold logic matches source defaults` | `.claude/ukit/runtime/compact-threshold.mjs` `buildCompactThresholds` produces the same soft/hard defaults as `src/core/compact/threshold.js` |
| config (unit) | `runtimeConfig default compact.tokenThreshold equals new tightened value` | default merge returns the new default threshold |

Edge case ≥1: cumulative reset after hard compact (unbounded-growth guard) + config override precedence.
Regression: full existing `compactThreshold.test.js` suite must stay green.

## §5 Verification

```bash
# Per-task targeted
yarn test tests/core/compactThreshold.test.js
yarn test tests/core/tokenPipeline.test.js

# Parity check between source and runtime mirror (TASK-002)
node -e "Promise.all([import('./src/core/compact/threshold.js'), import('./.claude/ukit/runtime/compact-threshold.mjs')]).then(([s, r]) => { const a = s.buildCompactThresholds({}); const b = r.buildCompactThresholds({}); if (a.softThreshold !== b.softThreshold || a.hardThreshold !== b.hardThreshold) { console.error('PARITY FAIL', a, b); process.exit(1); } console.log('PARITY OK', a); })"

# Config defaults (TASK-003)
node -e "import('./src/core/runtimeConfig.js').then(m => { const c = (m.buildRuntimeConfig ? m.buildRuntimeConfig({}) : m.default({})); console.log(c.compact.tokenThreshold); })"

# Version bump (TASK-004)
node -p "require('./package.json').version"   # expect 1.6.0

# Full suite (final gate)
yarn test
```

## §6 Acceptance

- [ ] `yarn test tests/core/compactThreshold.test.js` passes (new + existing assertions).
- [ ] New default `compact.tokenThreshold` < 100,000 and `hardThreshold` tightened, asserted by test.
- [ ] Cumulative session pressure makes a many-small-feature session reach `soft`/`hard` and
      yield an `active: true` compact plan (asserted by test that previously expected `monitor`).
- [ ] Cumulative pressure resets/decays after a hard compact plan registers (no unbounded growth).
- [ ] Explicit `compact.tokenThreshold` config still overrides the new default.
- [ ] `.claude/ukit/runtime/compact-threshold.mjs` parity command exits 0.
- [ ] `src/core/runtimeConfig.js` and `templates/ukit/storage/config.json` ship the new default.
- [ ] `node -p "require('./package.json').version"` prints `1.6.0`.
- [ ] `yarn test` (full suite) is green — no regressions.
