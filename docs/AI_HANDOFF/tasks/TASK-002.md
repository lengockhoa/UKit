# TASK-002 — M05.1' close-out: record program-gate verdict + sync stale pstack tracking docs

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the v3 program gate: re-run the ceremony harness fresh, record the
measured delta + keep-deferred verdict in `docs/pstack/STATUS.md`, correct the
stale Program Board / Next Action, and stamp status/superseded banners on the
pstack planning docs that re-generated this cycle's already-shipped goal.

## Target Files

- `docs/pstack/STATUS.md` — Program Board v3-core rows → `Implemented`/`Evaluated`; Next Action replaced by the recorded verdict citing fresh harness numbers.
- `docs/pstack/V3_RESHAPE.md` — §4 milestone list gains per-milestone status (shipped C47, shadow-rolled C48, limits fragment + verdict C49).
- `docs/pstack/{ROADMAP,TASK_BREAKDOWN,IMPLEMENTATION_MAP,DEPENDENCY_GRAPH}.md` — one identical banner line at the top of each: superseded by V3_RESHAPE (2026-09-23), kept as design reference, milestone status lives in STATUS.md.

## Progress

- 2026-09-23T19:25:00+07:00 · milestone: docs-sync-verdict · last-green: v3-ceremony fresh run exit 0 (suppressed 0→12, eligible 3); v3Ceremony + templatePathStaleness 8/8; content assertions verified · files: docs/pstack/STATUS.md, docs/pstack/V3_RESHAPE.md, docs/pstack/ROADMAP.md, docs/pstack/TASK_BREAKDOWN.md, docs/pstack/IMPLEMENTATION_MAP.md, docs/pstack/DEPENDENCY_GRAPH.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | measurement (happy) | `node scripts/bench/v3-ceremony.mjs` fresh run | exit 0; stdout JSON contains per-case metrics + summary delta (`fastPathOn` vs `fastPathOff` totals) | repo as-is |
| 2 | edge (docs guard) | `tests/consistency/templatePathStaleness.test.js` after edits | PASS — no `templates/` token introduced in live docs | edited docs |
| 3 | edge (harness regression) | `tests/benchmarks/v3Ceremony.test.js` | PASS — harness still self-checks | repo as-is |
| 4 | content assertion | STATUS.md Program Board + Next Action | board no longer says "Next: implement the v3 specs"; verdict cites fresh numbers + keep-deferred decision | post-edit STATUS.md |

Docs task — no new test file is warranted (content is verified by the existing
staleness guard + harness test + reviewer diff read). Cases 1–4 are the
verification surface.

## Test Files

- (none new) — verification rides `tests/consistency/templatePathStaleness.test.js` and `tests/benchmarks/v3Ceremony.test.js` (both existing).

## Verification Commands

```bash
node scripts/bench/v3-ceremony.mjs
yarn test tests/benchmarks/v3Ceremony.test.js tests/consistency/templatePathStaleness.test.js
yarn test:release-core
```

Test-selection note: docs targets have no tests-map coverage and no path
convention → mandatory non-empty floor `yarn test:release-core` per RULES.md.
Lint/typecheck: none exists in `package.json` scripts.

## Acceptance Criteria

- [ ] Fresh harness output captured; summary delta numbers quoted verbatim in STATUS.md.
- [ ] STATUS.md Program Board marks v3 core milestones complete; Next Action states the keep-deferred verdict (M04.1/M04.2/M05.2-remainder/M06 stay deferred; no canary promotion on this delta).
- [ ] V3_RESHAPE.md §4 shows per-milestone status.
- [ ] One-line superseded banner present at top of ROADMAP.md, TASK_BREAKDOWN.md, IMPLEMENTATION_MAP.md, DEPENDENCY_GRAPH.md.
- [ ] `templatePathStaleness.test.js` green (no `templates/` tokens added).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 — STATUS.md must record the final v3-core state including the
  `limits=` fragment; recording "complete" before it lands would be wrong.

## Interfaces

- Consumes: TASK-001's landed `limits=` segment (referenced in STATUS/V3_RESHAPE status text); `scripts/bench/v3-ceremony.mjs` stdout JSON `{ cases: [...], summary: { fastPathOff, fastPathOn } }`.
- Produces: `(none)` — docs only; no code interface.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Verdict wording is fixed by SPEC FR-005: delta real but modest → deferred items
stay deferred, no canary promotion justified. → @executor: cite the FRESH run's
numbers, not the C47 WORKLOG line (`suppressed=12` was the C47 figure — re-measure).
Banner text must spell `template_project/` if it mentions paths — the staleness
guard fails on `templates/` tokens in live docs.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExecTask002
- RED_OUTPUT: |
  Docs-task RED = content assertions failing pre-edit (no new test file per §Test Files):
    $ grep -n "Next: implement the v3 specs" docs/pstack/STATUS.md
    60: ... Next: implement the v3 specs in order — playbook-todo + principle-index + model-roles (route-side), typed-verdicts (ledger), decision-log (ledger).
    $ grep -l "Superseded by" docs/pstack/{ROADMAP,TASK_BREAKDOWN,IMPLEMENTATION_MAP,DEPENDENCY_GRAPH}.md
    (no matches — exit 1)
    $ grep -n "shipped C4|shadow-rolled|verdict recorded" docs/pstack/V3_RESHAPE.md
    (no matches — exit 1)
  Baseline guard tests pre-edit: v3Ceremony + templatePathStaleness 8/8 PASS (they guard, not assert, the new content).
- Verification Output: |
  $ node scripts/bench/v3-ceremony.mjs          → exit 0
    summary: caseCount=28; fastPathOff {suppressed:0, elapsedMs:48}; fastPathOn {suppressed:12, elapsedMs:31};
    delta {suppressed:12, elapsedMs:-17, fastPathEligibleCount:3}   (elapsedMs timing-noisy across runs: second run 50→30/−20)
  $ yarn test tests/benchmarks/v3Ceremony.test.js tests/consistency/templatePathStaleness.test.js
    Test Files 2 passed (2) · Tests 8 passed (8)
  $ yarn test:release-core
    Test Files 239 passed (239) · Tests 3664 passed (3664) · Duration 114.39s
  Content assertions (case 4):
    "Next: implement the v3 specs" → 0 matches; banners present in all 4 docs;
    verdict cites fresh numbers (suppressed=12, eligible=3); no `templates/` tokens in edited docs.
- Status: DONE
- FILES_CHANGED:
  - docs/pstack/STATUS.md — Current State notes v3 core shipped; Program Board → M01/M02/M03 Implemented, M04/M06 Deferred, M05 Evaluated (fresh delta cited), M07 Rejected (cut → decision table v2); Next Action = program-gate verdict with fresh numbers + keep-deferred decision.
  - docs/pstack/V3_RESHAPE.md — header status → approved/core shipped; §4 per-milestone status (C46/C47/C48/C49); §8 verdict record.
  - docs/pstack/ROADMAP.md, TASK_BREAKDOWN.md, IMPLEMENTATION_MAP.md, DEPENDENCY_GRAPH.md — identical superseded banner at top.
  - docs/AI_HANDOFF/tasks/TASK-002.md — Progress milestone + this report.
- TESTS_ADDED: none (docs task — verification rides existing guards per §Test Files)
- ISSUES: |
  Worktree environment repairs (gitignored, not in diff): node_modules installed via yarn (a symlink to main's node_modules broke block-dangerous containment tests — realpath escapes root); dev mirrors synced via scripts/install/sync-installed-mirror.mjs; installed-state files copied from main repo (CLAUDE.md, AGENTS.md, .codex/, .ukit/, .claude/{agents,commands,config,skills,settings*}, docs/WORKLOG_ARCHIVE.md); copied .ukit/storage/config.json version corrected 3.0.0→3.0.1 (main repo's installed config is stale vs its own package.json — pre-existing drift in main, not caused by this task).
  elapsedMs in the verdict is marked timing-noisy; suppressed/eligible counts are the stable delta.
- Note: milestone commit eb1e1adb on handoff/task-002; working tree clean except gitignored env files.
- HANDOFF_TO_REVIEWER: yes — STATUS DONE, all verification green.
- NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: node scripts/bench/v3-ceremony.mjs
  result: exit 0 — 28 cases; fastPathOff suppressed=0 elapsedMs=46; fastPathOn suppressed=12 elapsedMs=31; delta suppressed=+12, eligible=3 (matches STATUS.md verbatim; elapsedMs correctly flagged timing-noisy)
  command: yarn test tests/benchmarks/v3Ceremony.test.js tests/consistency/templatePathStaleness.test.js
  result: 8 pass / 0 fail
  command: yarn test:release-core
  result: 3663 pass / 1 fail on first run — sole failure packageVersion.test.js on gitignored .ukit/storage/config.json drift (3.0.0 vs pkg 3.0.1, pre-existing in this checkout, outside the diff); applied executor's documented local repair → 3/3 pass, suite green
TEST_PLAN_COVERAGE: all-followed — cases 1-4 verified (fresh harness run, both guard tests green, content assertions confirmed by direct file reads)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: .ukit/storage/config.json (gitignored, not in diff) — installed-state version 3.0.0 stale vs package.json 3.0.1 in main checkout; same pre-existing drift executor repaired in worktree; not committable — consider a sync/doctor step that refreshes installed-state version post-install
NEXT_STATUS_FOR_INDEX: approved
NOTES: Same-model review unavoidable — gateway binds all tiers to devin/swe-2; PLAN.md Model-Tier Guard Override (C46 precedent) applies. Docs-only diff; all six acceptance criteria verified: Program Board rows correct (M01-M03 Implemented, M04/M06 Deferred, M05 Evaluated, M07 Rejected), verdict cites fresh numbers + keep-deferred decision, V3_RESHAPE §4 per-milestone status present, identical superseded banner atop all 4 docs, limits= claim confirmed at src/index/taskRouting.js:306.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46 precedent, recorded in PLAN.md)
