# TASK-235 — project-important.sh fast path (kill the 1.5s p95 tail)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3 (FR-003)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`project-important.sh` shows p95=1539ms on SessionStart. Add an exact-invalidation
cache (keyed on PROJECT_IMPORTANT.md mtime+size, or content hash if mtime proves
unreliable) so repeat invocations skip the expensive path; first-run behavior and
injected output identical.

## Target Files

- `templates/.claude/hooks/project-important.sh` (or wherever the script lives — locate via settings.json command path) — add fast-path guard
- Its `.claude/` installed mirror — byte-synced via the same mechanism other hooks use
- Cache file under `.ukit/storage/cache/` (runtime-generated, not shipped)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | second invocation uses cache | output byte-identical to first run; elapsed <200ms | fixture PROJECT_IMPORTANT.md |
| 2 | edge | file mtime/content changes | full re-run; cache refreshed | touch/modify fixture |
| 3 | edge | cache file missing/corrupt | full re-run, no error | deleted/garbage cache |
| 4 | regression | first-run output unchanged | identical stdout vs pre-change script | recorded baseline |

## Test Files

- `tests/hooks/projectImportantFastPath.test.js` — NEW

## Verification Commands

```bash
yarn test tests/hooks/projectImportantFastPath.test.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Repeat run <200ms with byte-identical output.
- [ ] Invalidation exact: any content change → full re-run.
- [ ] No behavior change on first run; fail-open posture preserved.
- [ ] Tests green; reviewer APPROVED.

## Dependencies

- TASK-233

## Interfaces

- Consumes: findings from `docs/AI_REPORT/perf-findings.json` (what the 1.5s is spent on).
- Produces: before/after timing recorded in this task's own Executor Report (TASK-236 re-measures for the report).
---

## Discussion

(chưa có comment)

---
