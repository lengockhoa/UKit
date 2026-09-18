# TASK-049 — Lane-A audit: hook scripts + stdin staging + registration

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-003, §6 lane A, §8 contract
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 22 hook scripts, the shared stdin-staging helper, and their settings registration for remaining hang/idle/silent-block defects, producing a lane audit file with confirmed-or-cleared verdicts per SPEC §7 style rows. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/hooks/*.sh` (22 scripts), `templates/.claude/hooks/*.sh`, `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` (registration/timeout table only — lane D owns wiring semantics; SHARED-READ with lane D — audit reads may overlap across lanes, only writes must be disjoint; `hook-input.*` is also shared-read with lane B).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-A seed resolved | each seed is `confirmed` (root cause + evidence) or `cleared` (proof of why safe) | seed list in SPEC §1 |
| 2 | edge (completeness) | every `exit 0` path classified | each exit path labeled `legal-silent` (irrelevant event/no-op per SPEC §8) or `silent-block`/`silent-skip` (bug) | exit-path enumeration per script |
| 3 | edge (proof) | no unproven confirmation | every `confirmed` row carries repro output OR file:line + mechanism | register rows |
| 4 | regression (scope) | C19 posture respected | no re-flag of C19-fixed mechanisms without NEW regression evidence | C19 task files |

## Test Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — rows follow SPEC §7 entry shape minus fix fields (Status, Severity, Lane: A, Surface, Symptom, Root cause, Evidence).

## Verification Commands

```bash
git status --porcelain          # only the audit file appears
bash -n .claude/hooks/*.sh      # parse-check while auditing (no mutation)
```

## Acceptance Criteria

- [ ] All 22 scripts + hook-input helpers enumerated; each exit path classified per SPEC §8.
- [ ] Every lane-A seed in SPEC §1 has a verdict with evidence.
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §8 output contract.
- Produces: `docs/AI_HANDOFF/audit/lane-a-hooks.md` — consumed by TASK-053 merge.

---

## Discussion

(chưa có comment)
