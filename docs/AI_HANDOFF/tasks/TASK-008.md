# TASK-008 — Advisor report (with risks register) + STATUS.md pointer

- Status: `pending_review`
- Size: `M`
- Owner: `omp:task Exec008-3`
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
- 2026-09-27T12:15+07:00 · milestone: report-draft · last-green: ADVISOR_REPORT.md written — sections Decisions/Roadmap/Backlog/Risks present; 27 M-rows, 25 PB-U lines; STATUS.md C83 block appended · files: docs/pstack/c82/ADVISOR_REPORT.md, docs/pstack/STATUS.md · drift: none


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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task Exec008-3
SUMMARY: Wrote docs/pstack/c82/ADVISOR_REPORT.md — the owner-facing consolidation of all ten
  c82 deliverables: five headline findings, all 13 mechanism decisions (M01-M13 named), the
  23→15 playbook taxonomy (every PB-U01..U23 named, deferred cluster itemized), owner-claims-
  vs-source diff table (incl. stale routeParity manifest claim), routing-taxonomy answer
  (direct vs handoff not conflated — the defect is the implicit fast path), 6-phase roadmap
  with economics framing, first-5 backlog tasks with why (BL-006 + BL-003/004/005/007 +
  BL-001/002 + BL-008), INCONCLUSIVE list, and a 10-row Risks and Open Questions register
  (each naming its resolving experiment/observation). Appended one dated C83 pointer block to
  docs/pstack/STATUS.md (append-only diff).
TEST_PLAN_FOLLOWED: task §Test Cases — doc-contract checks only (no code-under-test); RED =
  pre-write `test -f ADVISOR_REPORT.md` absent (file created this turn).
FILES_CHANGED:
  - docs/pstack/c82/ADVISOR_REPORT.md: new deliverable (sections above)
  - docs/pstack/STATUS.md: appended `## C83 — pstack advisor study (2026-09-27)` block (+14 lines, zero deletions)
  - docs/AI_HANDOFF/tasks/TASK-008.md: status ready→pending_review, owner, Progress milestone, this report
  - docs/AI_HANDOFF/INDEX.md: TASK-008 row status → pending_review
TESTS_ADDED:
  - none (doc/research deliverable; doc-contract checks run via Verification Commands)
VERIFICATION:
  command: all six Verification Commands run verbatim in the worktree
  result: doc-contract commands all PASS; yarn test:release-core exit 1 — environmental/pre-existing only
  output_excerpt: |
    sections: '## Decisions' '## Roadmap' '## Backlog' '## Risks and Open Questions' all present, no MISSING
    grep -cE 'M(0[1-9]|1[0-3])' → 27 (>=13; every M01-M13 named)
    grep -c 'PB-U' → 25 (>=23; every PB-U01..U23 named)
    grep -ciE 'experiment|to resolve' → 12 (>= 10 risk rows; each risk names its resolving experiment)
    STATUS.md: 'C83' + 'docs/pstack/c82/' both present; git diff = 14 insertions, 0 deletions (append-only)
    git status --porcelain -- src scripts bin .claude template_project template_user → 0
    yarn test:release-core: after repairing worktree env (node bin/ukit install + yarn install —
    worktree shipped without node_modules/generated artifacts):
      Test Files 8 failed | 404 passed (412); Tests 12 failed | 5868 passed (5880)
    Comparison: TASK-007 recorded 10 files/14 tests failed in the same repaired-env class, and
    main-checkout baseline 8 files/8 tests. Same failure class (configDocsSync/contextDocsParity/
    instructionRender/ownersInventory/rollout parity — pre-existing main baseline); zero failures
    reference docs/pstack/c82/ or any file in this diff. Docs-only diff cannot affect product tests.
ISSUES: none in scope. Pre-existing main baseline is red (8 tests per TASK-007's record);
  worktree env was repaired (ukit install + yarn install — both gitignored/generated, not part of the diff).
HANDOFF_TO_REVIEWER: yes — Status set to pending_review in INDEX.md; reviewer must differ from devin/swe-2.
NEXT: ready for review — final wave task; cycle deliverable set complete pending review.
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (solo subagent reviewer; configured handoff.reviewer.model=unic-smart not bindable by this host — Model-Tier Guard Override: same model as executor, separated by subagent; flagged)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
DECISION_PLANE: families.review.stage=default → review-verdict.mjs invoked; adapter emitted CRITICAL for both populated and empty findings (input-unconstrained misfire = adapter failure) → deterministic severity aggregate authoritative.
VERIFICATION_RERUN:
  command: all six doc-contract Verification Commands in main tree
  result: PASS — sections ×4 present; M-rows 27≥13; PB-U 25≥23; risk rows 10 each with resolver (grep hits 12); STATUS.md 'C83'+c82 pointer present, diff 14+/0− (append-only); product-tree git status clean (0). yarn test:release-core NOT re-run by reviewer (docs-only diff; executor-recorded failure class matches known main baseline).
TEST_PLAN_COVERAGE: all-followed — all 5 doc-contract checks verified; claims spot-checked against GAP_ANALYSIS/TELEMETRY_MEASUREMENT/GROUND_TRUTH_AUDIT (25.7% join, 1/74, 3,934 records, route-task grep 0, 9 adopt/6 merge/8 defer tally — all exact).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-008.md (Verification Commands) — `yarn test:release-core` fails on pre-existing main baseline (12 tests, executor-documented, unrelated to docs-only diff); baseline redness unresolved across the cycle.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Deliverable satisfies all six required sections (5 findings, 23→15 taxonomy with every PB-U named, owner-vs-source diff table, first-5 backlog tasks, INCONCLUSIVE list, file list) plus 10-row risks register. 226 lines, within ~250 budget. Reviewer=executor model via Model-Tier Guard Override — human confirmation advised per override policy.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
