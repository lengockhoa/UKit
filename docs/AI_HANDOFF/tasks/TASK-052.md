# TASK-052 — Lane-D audit: wiring, state machinery, config drift

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-004, §6 lane D, §10 edge cases
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit hook wiring (settings matchers/timeouts/duplicates), manifest↔shipped-file coverage, omp config, handoff state machinery (RUN.md cursor staleness, task state machine), and runtime-config defaults drift for defects that produce silent blocking or idle loops. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/settings.json` (SHARED-READ with lane A — lane A reads it for the registration/timeout table; audit reads may overlap, only writes must be disjoint), `.claude/settings.local.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` + `docs/AI_HANDOFF/ACTIVE.md` + `docs/AI_HANDOFF/INDEX.md` state semantics (staleness, stuck `in_progress`, live cursor blocking stops), `.ukit/storage/config.json` defaults vs `src/core/runtimeConfig.js`, `templates/adapter-presets/**` wiring.

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-D seed resolved | stale RUN.md cursor block, settings/matcher duplication, config drift each `confirmed` or `cleared` with proof | seed list in SPEC §1 |
| 2 | edge (block-loop) | every indefinite-block mechanism has a loud terminal path | RUN.md cursor, watchdog hard-block, continuation cap, stale in_progress tasks each reach release-with-notice or block-with-instructions within cap (SPEC FR-004) | state-machine trace |
| 3 | edge (drift) | template↔installed wiring divergence found or cleared | every registration/matcher/timeout diff between `templates/` and installed files is either manifest-explained or `confirmed` | side-by-side diff |
| 4 | regression (scope) | docs-state only audited, not "fixed" | stale task rows in INDEX/history noted as data, not code bugs | audit file only |

## Test Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — SPEC §7 row shape minus fix fields.

## Verification Commands

```bash
git status --porcelain    # only the audit file appears
diff -rq templates/.claude/settings.json .claude/settings.json   # drift check (read-only)
```

## Acceptance Criteria

- [ ] All wiring surfaces enumerated; every indefinite-block mechanism has a terminal-path verdict.
- [ ] RUN.md stale-cursor mechanism resolved (confirmed bug or proven safe) — this is the prime "does nothing forever" suspect.
- [ ] Template↔installed drift list complete with verdicts.
- [ ] No shipped source modified.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, FR-004 terminal-state contract.
- Produces: `docs/AI_HANDOFF/audit/lane-d-wiring.md` — consumed by TASK-053 merge.

---

## Discussion

(chưa có comment)
