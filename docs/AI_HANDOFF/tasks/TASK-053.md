# TASK-053 — Consolidate BUGS-2.6.2.md + gate ≥10 confirmed

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002/FR-009, §7 register schema, §6 lane map
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Merge the four lane audit files into the single register `docs/AI_HANDOFF/BUGS-2.6.2.md` (SPEC §7 schema), dedupe cross-lane sightings of the same mechanism, assign each confirmed bug to exactly one fix lane by file ownership — for fixes spanning two lanes' sets apply the SPEC §6 majority-ownership rule and record the granted foreign files in the row's `Cross-lane files:` field — and verify the ≥10-confirmed gate before wave 3 opens.

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.2.md` — sole writer of the register for the whole cycle (fix tasks update their own rows later via this file's edit protocol: status + commit fields only).

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ≥10 confirmed merged and lane-assigned | register has ≥10 `confirmed` rows; each has Lane matching its `Surface:` per SPEC §6 + PLAN cross-lane rules | 4 lane audit files |
| 2 | edge (shortfall) | <10 confirmed | trigger PLAN §3 second-round audit on deprioritized surfaces (telemetry, `src/stack/**`, adapter-presets, benchmarks helpers) BEFORE fixes open; never fabricate | partial audits |
| 3 | edge (dedup) | same mechanism in two lanes | merged to ONE BUG-ID; both evidence pointers kept; Lane = file owner | overlapping findings |
| 4 | edge (collision) | two bugs same file, different lanes | Lane reassigned so no wave-3 task pair shares a file; reassignment recorded in the row | register rows |
| 4b | edge (cross-lane fix) | confirmed bug whose fix spans two lanes' file sets | assigned WHOLLY to the majority-owning lane; `Cross-lane files:` records the granted foreign file(s); never two lanes editing one file (SPEC §6 lane-assignment rules) | register row spanning sets |
| 5 | regression (schema) | no `confirmed` without proof | every confirmed row has Root cause + Evidence (repro OR file:line mechanism); violations demoted to `suspect` | schema sweep |

## Test Files

- `docs/AI_HANDOFF/BUGS-2.6.2.md` — the register itself (schema per SPEC §7).

## Verification Commands

```bash
grep -c "Status: confirmed\|Status: fixed\|Status: verified" docs/AI_HANDOFF/BUGS-2.6.2.md   # >= 10
grep -n "Status:" docs/AI_HANDOFF/BUGS-2.6.2.md | wc -l                                      # == entry count
git status --porcelain                                                                     # only register + lane files
```

## Acceptance Criteria

- [ ] Register exists with SPEC §7 schema; every row complete for its status.
- [ ] ≥10 `confirmed` (or second-round mandate documented in Discussion).
- [ ] Every confirmed bug's Lane owns its `Surface:` file set — zero same-file cross-lane pairs; cross-lane-spanning fixes wholly assigned to the majority lane with `Cross-lane files:` recorded.
- [ ] Lane tasks with zero assigned bugs flagged `cancelled_superseded` recommendation in Discussion.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-049, TASK-050, TASK-051, TASK-052

## Interfaces

- Consumes: `docs/AI_HANDOFF/audit/lane-{a,b,c,d}-*.md` — SPEC §7 rows minus fix fields.
- Produces: `docs/AI_HANDOFF/BUGS-2.6.2.md` with `Lane:` per row — consumed by TASK-054..057 as their work list.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: claude-code (feature-implementer)
- EXECUTOR_MODEL: claude-sonnet-4-6 (exact session model id not surfaced by harness; code-tier per UKit routing)
- EXECUTOR_SUBAGENT: none — executed inline
- RED_OUTPUT: n/a (consolidation task; "RED" = each confirmed row carries audit-supplied repro/code-level evidence; 17 rows meet the FR-002 bar)
- Verification Output:
  - `grep -c "Status: confirmed|fixed|verified" docs/AI_HANDOFF/BUGS-2.6.2.md` → 17 (>=10 PASS)
  - `grep -n "Status:" docs/AI_HANDOFF/BUGS-2.6.2.md | wc -l` → 17 (== entry count, PASS; suspects table uses no `Status:` lines)
  - `git status --porcelain` → `?? docs/AI_HANDOFF/BUGS-2.6.2.md` only (lane audit files already committed)
- Status: done
- Note: 17 confirmed bugs consolidated (A:5, B:5, C:2, D:5); gate ≥10 PASSED, no second-round audit. Dedupe: lane-C provision-worktree suspect merged into BUG-C21-08 (lane B). Collision resolved: context-window-guard.sh + context-hardcap-gate.sh granted wholly to lane D (BUG-C21-15); lane A's BUG-C21-04 skips them — zero same-file cross-lane pairs. Cross-lane grants recorded: C21-07→B gains src/core/output/index.js; C21-15→D gains three hook files. 7 suspects demoted to non-fixable table. Every lane ≥2 bugs → no cancelled_superseded recommendation.
