# TASK-229 — Skill accuracy + lane stats collectors + metrics sections

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 (FR-203), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Roll up the phase-2 signals: per-skill trigger accuracy (audit `skillIds` ↔
exec-ledger join), per-lane retriever contribution stats, and three new
`ukit metrics` sections (feedback, skills, retriever-lanes).

## Target Files

- `src/diagnostics/skillAccuracy.js` — NEW: `collectSkillAccuracy` + artifact.
- `src/diagnostics/laneStats.js` — NEW: `collectLaneStats` over retriever-lanes.jsonl.
- `src/cli/commands/metrics.js` — add `feedback`, `skills`, `retriever-lanes` sections (lazy import, `n/a` degrade).

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | skill accuracy join | audit `skillIds:['x']` joined to ledger `writeSucceeded:true` → skills.x `{triggers:1,joined:1,writeOk:1,accuracy:1}` | audit+ledger fixtures |
| 2 | edge | audit rows without skillIds | absent field → not counted in triggers; joined totals still correct | legacy audit fixture |
| 3 | edge | unmatched ledger | ledger without audit row → ignored; `joined` unaffected | orphan ledger fixture |
| 4 | unit | lane stats | 2 events: lane A sole lane once → `exclusive:1`, `contribution` per events count | jsonl fixture |
| 5 | edge | missing jsonl | `empty:true`, zeroed lanes, no throw | empty tmp project |
| 6 | unit | metrics sections | `runMetrics` prints `skills`/`retriever-lanes`/`feedback` tables; `--json` carries all three keys | fixture artifacts |
| 7 | edge | metrics degrade | artifacts absent → `n/a` lines, exit 0 | empty tmp project |

## Test Files

- `tests/core/skillAccuracy.test.js` — cases 1-3.
- `tests/core/laneStats.test.js` — cases 4-5.
- `tests/cli/metricsCommand.test.js` — extend with cases 6-7.

## Verification Commands

```bash
yarn test tests/core/skillAccuracy.test.js tests/core/laneStats.test.js tests/cli/metricsCommand.test.js
node bin/ukit metrics   # smoke on repo's live .ukit/storage
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; existing metricsCommand tests stay green.
- [ ] `skill-accuracy.json` artifact written under `.ukit/storage/learning/` (tmp+rename).
- [ ] `lowAccuracy` list populated when triggers≥2 and accuracy<0.5.
- [ ] Sections degrade to `n/a` when collectors/artifacts missing; never exit non-zero.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-227 (feedback-events.json artifact consumed by metrics `feedback` section)
- TASK-228 (`skillIds` audit field + `retriever-lanes.jsonl` schema)

## Interfaces

- Consumes: `skillIds` field (SPEC §4a), retriever-lanes.jsonl line schema (SPEC §4b), feedback-events.json (SPEC §3b).
- Produces: `collectSkillAccuracy(projectRoot,{limitLedgers?})` and `collectLaneStats(projectRoot,{maxEvents?})` result shapes per SPEC §5; artifact `.ukit/storage/learning/skill-accuracy.json` — consumed by TASK-232 tuning.

---

## Discussion

(chưa có comment)

---
