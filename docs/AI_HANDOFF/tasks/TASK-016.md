# TASK-016 — Doctor: flight-recorder health section

- Status: `ready`
- Size: `S`
- Wave: `8`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR16, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`ukit doctor` gains a flight-recorder block: observability stage + per-seam
stages, segment count/bytes, queue + drop counters, last-projection lag,
crash count — every value `unknown` when unavailable; FAIL-class only on
hard faults (segment root unwritable at stage≠off), WARN on lag/degraded.

## Target Files

- `src/cli/commands/doctor.js` — add `[UKit] Flight recorder:` section after existing user-layer block; reads recorderHealth-equivalent disk state (segments + last-projection.json + crashes/) — must work WITHOUT a live recorder (cold process).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | doctor on seeded observability root → counters + lag printed | lines contain stage/sectors/counts | tmp projectRoot |
| 2 | edge-empty | no observability dir | all fields `unknown`; no crash; exit unchanged | empty root |
| 3 | edge-degraded | unwritable segment root + stage canary | WARN/FAIL line with typed reason | chmod-0 root |
| 4 | unit | crash files present → `crashes: N` | count matches dir | seeded crashes/ |
| 5 | unit | `--json` output includes flight-recorder object | parseable; keys present | same fixture |

## Test Files

- `tests/cli/doctorCommand.test.js` — extend existing file.

## Verification Commands

```bash
npx vitest run tests/cli/doctorCommand.test.js tests/cli/hookChainDoctor.test.js
npx vitest run tests/cli
```

## Acceptance Criteria

- [ ] All Test Cases PASS; cli suite green.
- [ ] Doctor read-only: never writes/rotates/queues — verify no fs writes in the section.
- [ ] `unknown` convention preserved; never 0-for-unknown.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-005 (health/segment-root convention), TASK-012 (`last-projection.json` format — functional dep for lag field; field shows `unknown` until that lands)

## Interfaces

- Consumes: segment root convention `.ukit/storage/observability/segments` (TASK-005), `last-projection.json` (TASK-012), crashes/ dir (TASK-004), `resolveSeamStages` (rollout.js).
- Produces: doctor section lines + JSON keys — user-facing diagnostics contract.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Doctor must NOT import lifecycle/getRecorder (that spawns a live recorder + queue). Read disk state directly — if TASK-012 hasn't landed, read the stamp file defensively (`unknown` when absent); do not hard-depend on the other task's completion.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
