# TASK-003 — Gap analysis: 13 mechanisms vs audited UKit state

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §6 Frontend, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

For each of the 10 candidate pstack mechanisms plus the 3 owner-mandated additions (small-feature
fast path, review decision policy, adaptive cross-check — 13 rows), produce a decision row with:
pstack source evidence, UKit equivalent status (from TASK-001/002 findings only), real user gap,
`reuse | fix | wire | replace | drop` decision, minimal design sketch, cost estimate, failure modes,
falsifying experiment — plus the routing conflation check on routing-relevant rows.

## Target Files

- `docs/pstack/c82/GAP_ANALYSIS.md` (new) — the gap analysis deliverable.
- Read-only inputs: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md`, `docs/pstack/c82/TELEMETRY_MEASUREMENT.md`,
  `docs/pstack/uKit_pstack_Master_v6.md`, `docs/pstack/roadmaps/M0*.md`.

## Progress

<!-- append milestone entries per RULES.md -->
- 2026-09-27T03:40:00+07:00 · milestone: evidence-read · last-green: RED checks confirmed (GAP_ANALYSIS.md absent; marker greps fail); GROUND_TRUTH_AUDIT + TELEMETRY_MEASUREMENT + SPEC/PLAN + roadmaps M01-M07 + master v6 headers (incl. PB-U01..U23 @14937+) read · files: docs/pstack/c82/GAP_ANALYSIS.md · drift: none
- 2026-09-27T03:55:00+07:00 · milestone: doc-written-contract-green · last-green: all task grep checks pass (13 ### M rows, 13 falsifying-experiment, 13 Decision lines, conflation marker, owner-mandated ≥3); docs-only constraint clean · files: docs/pstack/c82/GAP_ANALYSIS.md · drift: none
- 2026-09-27T04:15:00+07:00 · milestone: owner-directives-folded · last-green: all 7 task greps pass; owner directive #3 (fix-loop→unic-decision deeper lane) + #4 (session-context routing inputs) folded into M12/M10/M13 + cross-cutting note 6 with source citations; test:release-core runs: worktree 77f/5683p vs main baseline 8f/5908p — investigating whether worktree deltas are environmental · files: docs/pstack/c82/GAP_ANALYSIS.md, docs/AI_HANDOFF/tasks/TASK-003.md · drift: none

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Mechanism Rows` + `## Summary` sections; all 13 rows headed `### M` | `test -f` pass; `grep -c '^### M'` ≥ 13 | TASK-001/002 outputs on disk |
| 2 | doc-contract-edge | every row decided + falsifiable | `grep -ciE 'falsifying experiment'` ≥ 13 AND `grep -cE '\b(reuse\|fix\|wire\|replace\|drop)\b'` ≥ 13 | doc written |
| 3 | doc-anti-pattern | no unsupported-status propagation | no row marks a mechanism `running-real` whose audit status was `unverified`/`coded-not-wired` — check by cross-reading, PLUS `grep -qi 'conflat'` present in fast-path/cross-check/intake rows | doc written |
| 4 | doc-contract-edge | owner rows carry `none — owner-mandated` or real pstack evidence | rows 11–13 each contain either `owner-mandated` or a `docs/pstack/` source ref | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/GAP_ANALYSIS.md
grep -c '^### M' docs/pstack/c82/GAP_ANALYSIS.md                            # >= 13
grep -ciE 'falsifying experiment' docs/pstack/c82/GAP_ANALYSIS.md           # >= 13
grep -cE '\b(reuse|fix|wire|replace|drop)\b' docs/pstack/c82/GAP_ANALYSIS.md # >= 13
grep -qiE 'conflat|direct.fast path.{0,30}handoff' docs/pstack/c82/GAP_ANALYSIS.md
grep -cE 'owner-mandated' docs/pstack/c82/GAP_ANALYSIS.md                   # >= 3
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] 13 mechanism rows each carry all 8 required fields; routing conflation answered on fast-path, review-policy, cross-check, and intake/playbook rows.
- [ ] UKit status claims trace to TASK-001/002 anchors (never to the stale corpus alone).
- [ ] `drop` is a legitimate outcome where no honest adoption case exists.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001
- TASK-002

## Interfaces

- Consumes: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` `## Module Status` + `## Per-Engine Findings`;
  `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` — exact section names from TASK-001/002.
- Produces: `docs/pstack/c82/GAP_ANALYSIS.md` `## Mechanism Rows` — 13 `### M<nn>: <name>` blocks,
  each with `Decision: reuse|fix|wire|replace|drop` line — consumed verbatim by TASK-004 (arch
  spec), TASK-005 (backlog), TASK-007 (roadmap), TASK-011 (integration matrix).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Row numbering: M01–M10 = the 10 brief mechanisms in brief order; M11 = small-feature fast path;
M12 = review decision policy; M13 = adaptive cross-check. Keep `### M` heading prefix so the
contract check `grep -c '^### M'` is stable.

Round-2 note: the mechanism-level rows here stay 13 (M01–M13); the *playbook-level* 23-row
inventory lives in TASK-009's `PSTACK_PLAYBOOK_CENSUS.md`, which runs in the same wave — do not
consume it here, and do not duplicate its per-playbook adopt/merge/defer/drop decisions. Owner
economics mandate applies: each row's cost estimate must name the latency/token overhead the
mechanism would add, not just implementation effort.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec003-4 (feature-implementer)
SUMMARY: Wrote `docs/pstack/c82/GAP_ANALYSIS.md` — 13 mechanism rows (M01-M10 brief order + M11-M13 owner-mandated), each with the 8 required fields (pstack source evidence, UKit status traced to GTA/TM anchors only, real user gap, Decision `reuse|fix|wire|replace|drop`, design sketch, latency/token cost estimate, failure modes, falsifying experiment); conflation check answered on M01/M11/M12/M13 (+M02/M05/M08). Owner directive #3 (fix-loop → unic-decision deeper-lane escalation) folded into M12 + M10 question-family; owner directive #4 (session-context routing inputs) folded into M12/M13 + cross-cutting note 6 — both with source citations (`feedbackEvents.js:155-158`, `runtimeConfig.js:377-382`, `route-task.mjs:1614-1643`, `ukit-bridge.js:210-236`, `skill-router.sh:77,624-625`).
TEST_PLAN_FOLLOWED: task §4 doc-contract table — all 4 cases verified via Verification Commands
FILES_CHANGED:
  - docs/pstack/c82/GAP_ANALYSIS.md: new — the 13-row gap analysis deliverable
  - docs/AI_HANDOFF/tasks/TASK-003.md: `## Progress` milestones + this report
TESTS_ADDED: none — doc/research deliverable; contract checks are the Verification Commands
RED_OUTPUT: |
  $ test -f docs/pstack/c82/GAP_ANALYSIS.md          → exit 1 (absent)
  $ grep -c '^### M' docs/pstack/c82/GAP_ANALYSIS.md → grep: No such file or directory
  $ grep -ciE 'falsifying experiment' ...            → grep: No such file or directory
VERIFICATION:
  command: task-file Verification Commands (7 checks) + yarn test:release-core
  result: |
    test -f GAP_ANALYSIS.md                          → exists: PASS
    grep -c '^### M'                                 → 13 (>= 13 PASS)
    grep -ciE 'falsifying experiment'                → 13 (>= 13 PASS)
    grep -cE '\b(reuse|fix|wire|replace|drop)\b'     → 77 (>= 13 PASS); 13 distinct `Decision: \`x\`` lines, one per row
    grep -qiE 'conflat|direct.fast path.{0,30}handoff' → PASS (9 'Conflation check' blocks)
    grep -cE 'owner-mandated'                        → 5 (>= 3 PASS; rows M11-M13 each carry 'none — owner-mandated')
    git status --porcelain (src scripts bin .claude template_project template_user) → 0 diffs
    yarn test:release-core → 5 files / 8 tests FAILED — IDENTICAL to main baseline (5f/8t: configDocsSync, contextDocsParity, instructionRender, ownersInventory, rollout — pre-existing doc-drift/policy-section reds, unfixable from a docs-only task). Fresh worktrees need `node bin/ukit install` + real `yarn install` (not a node_modules symlink — realpath-based hook tests fail through it) + `.omp/config.yml`/`WORKLOG_ARCHIVE.md` to reach parity; first naive run was 43f/77t purely environmental.
  output_excerpt: |
     Test Files  5 failed | 407 passed (412)
         Tests  8 failed | 5872 passed (5880)
     (main baseline run in parallel: Test Files 5 failed | 407 passed; Tests 8 failed | 5908 passed — same 5 files)
ISSUES: test:release-core is red on main itself (pre-existing: CLAUDE.md/AGENTS.md Release-Policy drift, WORKLOG archive registry, owners-baseline sha, docs:render drift). Row statuses never upgrade unverified/coded-not-wired audit cells (anti-pattern check #3 honored by construction). Codex cells kept honest (unverified/docs-only carried through).
HANDOFF_TO_REVIEWER: yes — docs deliverable, all contract checks green; reviewer should re-run the greps + spot-check that no row marks a mechanism running-real beyond GTA status
NEXT: ready for review (pending_review)

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp task Exec003-4) — same model on single-model host; separation via independent subagent per standing Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override, since C52)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: all 7 task-file Verification Commands (fresh, main tree)
  result: PASS — file exists; `### M` rows 13/13; `falsifying experiment` 13/13; decision-enum hits 77 (13 distinct `Decision:` lines); conflation marker present (blocks on M01-M03,M05,M08,M11-M13); `owner-mandated` 5 hits (rows M11-M13); `yarn test:release-core` → 5 files/8 tests FAIL — identical to main baseline (same 5 files as executor's parallel baseline run + TASK-002 approved rerun: configDocsSync/contextDocsParity/instructionRender/ownersInventory/rollout; pre-existing Release-Policy drift, unfixable from a docs-only task)
TEST_PLAN_COVERAGE: all-followed — all 4 doc-contract cases exercised; RED evidence in Executor Report is genuine absent-file grep failures (doc-contract RED)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/GAP_ANALYSIS.md (rows M01/M03/M10/M11 cite `route-task.mjs:80-123` for route schema emissions) — anchor is inherited from GTA :41 but the schema/comment block has drifted (routeSummary is actually built at `route-task.mjs:3356`, version field at :537); cite semantically ("routeSummary schema") or refresh the anchor in a future pass — all other spot-checked anchors (`feedbackEvents.js:155-158`, `runtimeConfig.js:377-382`, `ukit-bridge.js:210-236`, `skillAccuracy.js:123-142`, `taskRouting.js:1578`) verified exact
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Docs-only boundary clean (git status: no src/scripts/bin/.claude/template diffs). No row upgrades an `unverified`/`coded-not-wired` audit cell — anti-pattern case #3 honored. All 13 rows carry the 8 required fields; conflation check correctly answers "not conflated, inverse risk = under-ceremony". Owner directives #3/#4 folded with real source citations. Concurrent fix-agent edit to 'no router integration' phrasing (M01) not yet landed in file at review time — evaluated committed state per orchestrator note; that specific wording is not re-flagged. Decision distribution honest: 10 wire / 2 reuse / 1 fix / 0 drop — `drop` documented as considered (M07) and deferred to TASK-009 per-playbook level.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
