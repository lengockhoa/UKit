# TASK-076 — Consolidate BUGS-2.6.5.md register + ≥10 NEW confirmed gate

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002/FR-009/FR-011, §6 lane-assignment rules, §7 schema, §14 second-round rule
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Merge the five lane audit files into `docs/AI_HANDOFF/BUGS-2.6.5.md` per SPEC §7 schema — deduping cross-lane sightings of the same mechanism, assigning each confirmed bug to exactly one lane by file ownership (lane-E rows ALWAYS reassign to A–D; majority-ownership + `Cross-lane files:` for spanning fixes), carrying `Source:` lineage (`new` / `C22-suspect <id>` / `C22-regression <id>`), and gating on ≥10 confirmed NEW-mechanism rows (clean `holds` re-verifications do NOT count).

## Target Files

- `docs/AI_HANDOFF/BUGS-2.6.5.md` — the ONLY file this task writes (sole writer this cycle; fix tasks later update only their own rows' Status/Fix commit/Regression test fields per the edit protocol written into the register header).

## Progress

## Test Cases (REQUIRED — evidence procedures)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ≥10 `confirmed` NEW-mechanism rows merged | every row: root cause + evidence + Lane assigned + Source; gate OPENS wave 3 | five `audit/lane-*.md` files |
| 2 | edge (gate) | <10 confirmed → widen, not fix | executor runs second-round audit INLINE on deprioritized surfaces (benchmarks helpers, adapter-presets, docs/tooling, `templates/.codex/**` — NOT `src/stack/**`, already lane C wave-1); outcome + count recorded in register header before any fix task may start; if still <10 wave 3 opens short and the shortfall is stated honestly; never fabricate | confirmed count |
| 3 | edge (dedup) | cross-lane same-mechanism merge | two lanes reporting one mechanism → one BUG-ID, both lanes' evidence retained | duplicate sightings |
| 4 | edge (collision) | zero same-wave write collisions | for every pair of wave-3 lanes, file sets disjoint; spanning fix → `Cross-lane files:` grant recorded; one file serving two rows → granted WHOLLY to one lane which implements both rows' edits (recorded in both rows); lane-E rows always reassign; the register itself is the single sanctioned shared write — row-scoped + append-only; lane with 0 rows → `cancelled_superseded` recommendation, ≥1 rows → keeps own task | lane file-family map per SPEC §6 |
| 5 | regression (schema) | every `confirmed` row complete | no `confirmed` without Root cause + Evidence; `C22-*` lineage preserved in `Source:`; `holds` verdicts NOT turned into register rows | register invariants |

## Test Files

- `docs/AI_HANDOFF/BUGS-2.6.5.md` — the register itself is the deliverable.

## Verification Commands

```bash
ls docs/AI_HANDOFF/audit/lane-*.md              # all five inputs present (a,b,c,d,e)
grep -c "Status: confirmed" docs/AI_HANDOFF/BUGS-2.6.5.md   # gate count
git status --porcelain                          # only the register appears
```

## Acceptance Criteria

- [ ] Register follows SPEC §7 schema exactly (incl. `Source:` + `Cross-lane files:` fields) with the wave-3 edit protocol in its header.
- [ ] ≥10 `confirmed` NEW-mechanism rows OR documented second-round audit expansion before wave 3.
- [ ] Every row has exactly one `Lane:` in {A,B,C,D}; wave-3 lane write sets verified pairwise disjoint; grants recorded.
- [ ] Lane-E `holds` verdicts summarized (not as bug rows); `regressed`/`incomplete` rows carried in with `C22-regression` lineage.
- [ ] Suspects section records unproven items with reason (same bar as C22).
- [ ] Lane-assignment summary table + collision-resolution notes at register tail.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-071, TASK-072, TASK-073, TASK-074, TASK-075

## Interfaces

- Consumes: `docs/AI_HANDOFF/audit/lane-{a-hooks,b-runtime,c-cli,d-wiring,e-residual}.md` rows (Status/Severity/Surface/Symptom/Root cause/Evidence/Source).
- Produces: `docs/AI_HANDOFF/BUGS-2.6.5.md` — per-row `Lane:` + `Cross-lane files:` consumed by TASK-077–080; edit protocol consumed by all fix tasks.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS · Note: Register `docs/AI_HANDOFF/BUGS-2.6.5.md` written — **15 confirmed NEW rows** (gate ≥10 PASS, no second-round needed). Per-lane: A=5 (C23-05,06,07,12,15), B=8 (C23-01,02,03,04,08,09,10,13), C=2 (C23-11,14), D=0 → recommend `cancelled_superseded` for TASK-080. Dedupe merges: A01+B4(crash)→C23-01, A04+B4(deadline)→C23-04, B2+C1→C23-09. Cross-lane grant: `handoff-resume.sh`→lane B (C23-04); `stop-coordinator.mjs` wholly lane B with C23-06 scoped shell-side; E1 reassigned lane A (C23-15). Lane-E: 25/25 C22 holds summarized; 4 suspects recorded. Edit protocol + write sets + collision notes in register header/tail.

---
