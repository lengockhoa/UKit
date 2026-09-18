# TASK-064 — Consolidate BUGS-2.6.4.md register + ≥10 confirmed gate

- Status: `done`
- Size: `M`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002/FR-009, §6 lane-assignment rules, §7 schema
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Merge the four lane audit files into `docs/AI_HANDOFF/BUGS-2.6.4.md` per SPEC §7 schema — numbering the two carried C21 residuals (R1 → `Lane: B`, R2 → `Lane: A`, `Source: carried C21 residual`, status `confirmed`) into the C22 sequence, deduping cross-lane sightings of the same mechanism, assigning each confirmed bug to exactly one lane by file ownership (majority-ownership + `Cross-lane files:` for spanning fixes), and gating on ≥10 confirmed rows.

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.4.md` — the ONLY file this task writes (sole writer this cycle; fix tasks later update only their own rows' Status/Fix commit fields per the edit protocol written into the register header).

## Progress

## Test Cases (REQUIRED — evidence procedures)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ≥10 `confirmed` rows merged | every row: root cause + evidence + Lane assigned + Source; R1/R2 numbered in; gate OPENS wave 3 | four `audit/lane-*.md` files |
| 2 | edge (gate) | <10 confirmed → widen, not fix | executor runs second-round audit INLINE on deprioritized surfaces (benchmarks helpers, adapter-presets, docs/tooling — NOT `src/stack/**`, already lane C wave-1); outcome + count recorded in register header before any fix task may start; if still <10 wave 3 opens short and the shortfall is stated honestly; never fabricate | confirmed count |
| 3 | edge (dedup) | cross-lane same-mechanism merge | two lanes reporting one mechanism → one BUG-ID, both lanes' evidence retained | duplicate sightings |
| 4 | edge (collision) | zero same-wave write collisions | for every pair of wave-3 lanes, file sets disjoint; spanning fix → `Cross-lane files:` grant recorded; one file serving two rows → granted WHOLLY to one lane which implements both rows' edits (recorded in both rows); the register itself is the single sanctioned shared write — row-scoped + append-only, lanes update only their own rows' Status/Fix commit/Regression test fields; lane with 0 rows → `cancelled_superseded` recommendation, ≥1 rows → keeps own task | lane file-family map per SPEC §6 |
| 5 | regression (schema) | every `confirmed` row complete | no `confirmed` without Root cause + Evidence; carried rows keep C21 lineage in `Source:` | register invariants |

## Test Files

- `docs/AI_HANDOFF/BUGS-2.6.4.md` — the register itself is the deliverable.

## Verification Commands

```bash
ls docs/AI_HANDOFF/audit/lane-*.md              # all four inputs present
grep -c "Status: confirmed" docs/AI_HANDOFF/BUGS-2.6.4.md   # gate count
git status --porcelain                          # only the register appears
```

## Acceptance Criteria

- [ ] Register follows SPEC §7 schema exactly (incl. `Source:` + `Cross-lane files:` fields) with the wave-3 edit protocol in its header.
- [ ] ≥10 `confirmed` rows (incl. R1, R2) OR documented second-round audit expansion before wave 3.
- [ ] Every row has exactly one `Lane:`; wave-3 lane write sets verified pairwise disjoint; grants recorded.
- [ ] Suspects section records unproven items with reason (same bar as C21).
- [ ] Lane-assignment summary table + collision-resolution notes at register tail.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-060, TASK-061, TASK-062, TASK-063

## Interfaces

- Consumes: `docs/AI_HANDOFF/audit/lane-{a-hooks,b-runtime,c-cli,d-wiring}.md` rows (Status/Severity/Surface/Symptom/Root cause/Evidence).
- Produces: `docs/AI_HANDOFF/BUGS-2.6.4.md` — per-row `Lane:` + `Cross-lane files:` consumed by TASK-065–068; edit protocol consumed by all fix tasks.

---

## Discussion

(chưa có comment)

---
