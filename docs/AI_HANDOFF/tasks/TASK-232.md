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
