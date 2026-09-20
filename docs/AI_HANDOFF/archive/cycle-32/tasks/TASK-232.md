# TASK-232 — `learning.*` config namespace + advisory tuning suggestions

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §8 (FR-206), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Phase-4 tuning loop: add the `learning.*` config namespace (defaults +
optional-present validation + template `_help` entries) and a
`computeTuningSuggestions` advisory module + `ukit metrics` learning section.
Suggestions are computed and persisted — never auto-applied.

## Target Files

- `src/core/runtimeConfig.js` — `learning` defaults block + optional-present validation.
- `src/learning/tuning.js` — NEW: `computeTuningSuggestions`.
- `templates/ukit/storage/config.json` — `learning` block + `_help.cac_chinh_sua_thuong_gap` entries.
- `src/cli/commands/metrics.js` — `learning` section (lazy import, `n/a` degrade).
- `docs/UKIT_INTERNALS.md` — `Learning loop` subsection (keys, artifacts, advisory contract).

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | defaults merge | config without `learning` → merged read carries full defaults | runtimeConfig fixture |
| 2 | edge | absent section valid | `validateRuntimeConfig` on config lacking `learning` → valid | old-config fixture |
| 3 | edge | wrong type errors | `learning:'x'` or `episodes.autoWrite:'yes'` → validation errors | malformed fixture |
| 4 | unit | weight suggestion | laneStats artifact: events≥50, lane A contribution>0.5, lane B<0.02 → suggestion `codeIntel.retriever.weights.B` +0.1 step, clamped | learning artifacts fixtures |
| 5 | unit | escalation suggestion | ≥10 repeat-stall events → suggest `debugLoopThreshold` one step lower (min 1) | feedback-events fixture |
| 6 | edge | sparse data | artifacts absent/small → `skipped` entries with reason, `suggestions:[]` | empty tmp project |
| 7 | unit | metrics learning section | prints pending suggestion count + targets; `n/a` when module/artifact absent | fixture + empty project |

## Test Files

- `tests/core/runtimeConfig.test.js` — extend with cases 1-3.
- `tests/core/learningTuning.test.js` — cases 4-6.
- `tests/cli/metricsCommand.test.js` — extend with case 7.

## Verification Commands

```bash
yarn test tests/core/runtimeConfig.test.js tests/core/learningTuning.test.js tests/cli/metricsCommand.test.js
node bin/ukit metrics   # smoke on repo's live .ukit/storage
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; existing runtimeConfig/metrics tests stay green.
- [ ] Old configs (no `learning`) remain valid; defaults merge on read.
- [ ] `tuning.applyMode` restricted to `manual|off`; no writer mutates weights/thresholds.
- [ ] Suggestions artifact `.ukit/storage/learning/suggestions.json` tmp+rename.
- [ ] `_help` entries in Vietnamese, matching existing template style.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-229 (consumes `skill-accuracy.json` + retriever-lanes stats; serializes `metrics.js` edits)

## Interfaces

- Consumes: `collectLaneStats`/`collectSkillAccuracy` shapes (SPEC §5), `feedback-events.json` (SPEC §3b), config `codeIntel.retriever.weights` + `orchestration.escalation.debugLoopThreshold`.
- Produces: `learning` namespace per SPEC §8a (consumed defensively by TASK-227's gate and TASK-231's hook — `learning?.x` reads); `computeTuningSuggestions(projectRoot)` result per SPEC §8b; artifact `.ukit/storage/learning/suggestions.json`.

---

## Discussion

(chưa có comment)

---
## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-sonnet-4-6 (generic alias: unic-code)
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT (before implementation)

```
 FAIL  tests/core/learningTuning.test.js [ module not found: src/learning/tuning.js ]
 FAIL  tests/cli/metricsCommand.test.js > ukit metrics > degrades to n/a lines and exit 0 when artifacts are absent
 FAIL  tests/cli/metricsCommand.test.js > ukit metrics > prints a learning section with pending suggestion count and targets
 FAIL  tests/cli/metricsCommand.test.js > ukit metrics > prints learning n/a when the suggestions artifact is absent
 FAIL  tests/core/runtimeConfig.test.js > learning.* namespace (TASK-232) > merges full learning defaults when config omits the section
   AssertionError: expected undefined to deeply equal { feedback:{enabled:true,maxEvents:200}, proposals:{minCount:3,minSessions:2}, episodes:{autoWrite:false}, tuning:{enabled:true,applyMode:'manual'} }
 FAIL  tests/core/runtimeConfig.test.js > learning.* namespace (TASK-232) > rejects non-object learning and malformed nested keys
   AssertionError: expected true to be false
 Test Files  3 failed (3)
      Tests  5 failed | 33 passed (38)
```

### Verification Output (after implementation)

```
$ yarn test tests/core/runtimeConfig.test.js tests/core/learningTuning.test.js tests/cli/metricsCommand.test.js
$ vitest run tests/core/runtimeConfig.test.js tests/core/learningTuning.test.js tests/cli/metricsCommand.test.js
 ✓ tests/core/learningTuning.test.js (7 tests) 28ms
 ✓ tests/core/runtimeConfig.test.js (31 tests) 34ms
 ✓ tests/cli/metricsCommand.test.js (7 tests) 606ms
 Test Files  3 passed (3)
      Tests  45 passed (45)
```

```
$ node bin/ukit metrics
route-outcomes
  ledgers: 0  audit rows: 0  joined: 0  coverage: 0.0%  unmatched audit: 0  unmatched ledger: 0
  mode	routes	joined	writeOk	writeFail	verifyAttempted	verifyOk	verifyFail	rescue	stalled
  (no route-audit data)

failure-patterns
  (none)

feedback
  rescue=0  re-route=0  repeat-stall=0  user-correction=0

skills
  (none)

retriever-lanes
  (no retriever-lanes.jsonl data)

learning
  n/a

memory: v2 records=0
```

### Note

- `learning` defaults live in `buildDefaultRuntimeConfig`; validation is optional-present (absent → valid; present-and-not-object → error). `learning.tuning.applyMode` restricted to `manual|off`.
- `computeTuningSuggestions` (`src/learning/tuning.js`) never throws; suggestions advisory only — `applied:[]` always; artifact `.ukit/storage/learning/suggestions.json` written tmp+rename.
- `ukit metrics` prints a `learning` section (pending count + targets; `n/a` degrade when artifact absent).
- Milestone commit on `handoff/task-232`: `milestone: TASK-232 learning.* config + tuning suggestions + metrics section`.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: claude-opus-4-5 (generic alias: unic-smart) — differs from executor
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS — 45/45 tests (runtimeConfig 31, learningTuning 7, metricsCommand 7); `node bin/ukit metrics` prints `learning n/a` degrade on live storage.
- FINDINGS:
  1. Correct vs SPEC §8: defaults block + optional-present validation (runs post-merge, so partial `learning` sub-objects stay valid via defaults fill — verified `inspectRuntimeConfig` merges before validating); `applyMode` restricted to `manual|off`; artifact written tmp+rename; `applied` always `[]`; never throws; no writer touches weights/thresholds.
  2. Minor: `metrics` reads `suggestions.json` directly rather than lazy-importing `computeTuningSuggestions` — defensible (metrics shouldn't recompute/write), still `n/a`-degrades; acceptable.
  3. Minor: `skillAccuracy` artifact read only to emit a `skipped` marker — SPEC lists it as input but defines no rule for it; acceptable.
  4. Nit: `tuningEnabled` declared `async` without awaits; escalation evidence uses `repeatStalls` count vs SPEC's `repeatCount p90` wording — cosmetic.
  5. Task file listed `docs/UKIT_INTERNALS.md` (root) but only `templates/docs/UKIT_INTERNALS.md` exists in repo — correct file updated; `_help` entries in Vietnamese match style (extra `applyMode` entry beyond spec minimum, in-style).
- NEXT_STATUS_FOR_INDEX: `done` (acceptance criteria met; advisory-only contract holds; regression risk low — additive config + new module + degrade-safe metrics section).
