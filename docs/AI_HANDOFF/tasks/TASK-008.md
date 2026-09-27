# TASK-008 — Advisor report (with risks register) + STATUS.md pointer

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008, FR-013, §7, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Consolidate the cycle's findings into a readable `ADVISOR_REPORT.md` (per-mechanism +
per-playbook-group decisions + phase plan + backlog summary + routing-taxonomy answer) ending
with a `## Risks and Open Questions` section (every unverifiable claim + the experiment that
resolves it), and append one dated C83 pointer block to `docs/pstack/STATUS.md`. This is
consolidation, not new analysis.

## Target Files

- `docs/pstack/c82/ADVISOR_REPORT.md` (new) — consolidated report incl. `## Risks and Open
  Questions` section.
- `docs/pstack/STATUS.md` — append ONE dated `## C83 — pstack advisor study` block; no other edits.
- Read-only inputs: all other `docs/pstack/c82/*.md` deliverables.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Decisions` + `## Roadmap` + `## Backlog` + `## Risks and Open Questions` sections; STATUS.md has C83 block | `test -f` + `grep -q` ×4 + `grep -q 'C83' docs/pstack/STATUS.md` | all c82 docs on disk |
| 2 | doc-contract-edge | all 13 mechanism + 23 playbook decisions named | `grep -cE 'M(0[1-9]\|1[0-3])'` ≥ 13 AND `grep -c 'PB-U'` ≥ 23 in Decisions section — every gap row + census row summarized | doc written |
| 3 | doc-anti-pattern | no new claims beyond source docs | report contains no status strings absent from GAP_ANALYSIS/CENSUS (no upgraded verdicts); cross-check `grep -c 'unverified'` in report ≤ count in audit+gap+census combined | doc written |
| 4 | doc-contract-edge | STATUS.md single-block append | `git diff docs/pstack/STATUS.md` shows only added lines (no deletions of prior content) | doc written |
| 5 | doc-contract-edge | risks actionable | every `## Risks and Open Questions` entry names the experiment/observation that resolves it — `grep -ciE 'experiment\|to resolve'` ≥ number of risk rows | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/ADVISOR_REPORT.md && for s in '## Decisions' '## Roadmap' '## Backlog' '## Risks and Open Questions'; do grep -q "$s" docs/pstack/c82/ADVISOR_REPORT.md || echo "MISSING: $s"; done
grep -cE 'M(0[1-9]|1[0-3])' docs/pstack/c82/ADVISOR_REPORT.md        # >= 13
grep -c 'PB-U' docs/pstack/c82/ADVISOR_REPORT.md                     # >= 23
grep -ciE 'experiment|to resolve' docs/pstack/c82/ADVISOR_REPORT.md  # >= number of risk rows
grep -q 'C83' docs/pstack/STATUS.md && grep -qE 'docs/pstack/c82/' docs/pstack/STATUS.md
git status --porcelain -- src scripts bin .claude template_project template_user | wc -l   # = 0
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Report summarizes all 13 mechanism decisions, all 23 census decisions, the 6-phase plan,
      backlog groups, integration-matrix status summary, and the direct-path-vs-handoff
      conflation answer.
- [ ] `## Risks and Open Questions` lists every unverifiable item (corpus staleness, Cursor-only
      deps, engine gaps, mirror drift, calibration limits) each with a resolving experiment.
- [ ] `STATUS.md` diff is append-only, one dated block.
- [ ] No file outside `docs/pstack/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-007

## Interfaces

- Consumes: all `docs/pstack/c82/*.md` (audit, measurement, gap analysis, census, arch spec,
  drafts, eval matrix + fixture corpus, integration matrix, tasks, roadmap — `BL-`/`P<nn>`/
  `M<nn>`/`PB-U<nn>` IDs).
- Produces: `docs/pstack/c82/ADVISOR_REPORT.md` (incl. `## Risks and Open Questions`);
  `## C83` block in `docs/pstack/STATUS.md`.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Report is for the owner — lead with decisions + what to fund first, details link into the c82
docs. Keep under ~250 lines; it is a summary surface, not a copy of the corpus. Round-2: the
risks register is a named section inside this file (SPEC §14) rather than a separate file — keeps
the task inside the validator's target-file budget while FR-013's content requirement is
unchanged; the report must carry the economics framing (what the recommended path costs vs buys)
since that's the owner's stated decision criterion.
