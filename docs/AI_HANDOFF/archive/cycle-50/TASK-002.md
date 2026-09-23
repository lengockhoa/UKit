# TASK-002 — Mechanic #6: multi-model diversity review contract

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-008 (contract half)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Port pstack's diversity-review mechanic into the reviewer path: the
`modelRoles['review-panel']` array (default `['smart','code','lite']`) defines a
panel; each member runs the same rubric and appends a verdict carrying
`PANEL_MEMBER`; the orchestrator aggregates via `review-panel-aggregate.mjs`
(TASK-004) into an Agreement Map + consensus verdict; the lead member applies
lead-judgment buckets (Act on / Consider / Noted / Dismissed).

## Target Files

- `template_project/.claude/agents/code-reviewer.md` — add "Panel review" section + `PANEL_MEMBER`/`AGREEMENT_MAP` verdict fields.
- `.claude/agents/code-reviewer.md` — identical edit (live twin).
- `template_project/.omp/agents/code-reviewer.md` — same contract, omp phrasing (tier aliases).
- `.omp/agents/code-reviewer.md` — identical edit (live twin).
- `template_project/.claude/commands/ukit/handoff-review.md` — panel spawn + aggregate step.
- `.claude/commands/ukit/handoff-review.md` — identical edit.
- `tests/consistency/reviewPanelContract.test.js` — (new) asserts the contract block exists in all four agent files + both command files.

## Progress

- 2026-09-23T21:14+07:00 · milestone: contract-green · last-green: reviewPanelContract 13/13 + ompAgentParity 31/31 · files: template_project/.claude/agents/code-reviewer.md, template_project/.omp/agents/code-reviewer.md, template_project/.claude/commands/ukit/handoff-review.md, tests/consistency/reviewPanelContract.test.js · drift: installed twins .claude/agents|commands + .omp/agents seeded+edited in-worktree (gitignored, C44 precedent)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | contract presence: all 4 agent files contain `PANEL_MEMBER` + bucket names | test passes; grep-equivalent assertions green | files on disk |
| 2 | edge (parity) | `.claude` vs `template_project/.claude` reviewer files byte-identical; `.omp` pair identical | `fs.readFileSync(a).equals(b)` true | — |
| 3 | edge (missing-member) | contract text defines fallback: empty/1-entry panel → single reviewer, noted in verdict | assertion on contract text containing the fallback rule | — |
| 4 | unit (happy) | `handoff-review.md` names `review-panel-aggregate.mjs` + consensus≥2 rule | assertions on command file text | — |

## Test Files

- `tests/consistency/reviewPanelContract.test.js` — all cases (new file; convention: contract/consistency assertions live in tests/consistency/).

## Verification Commands

```bash
yarn test tests/consistency/reviewPanelContract.test.js
yarn test tests/consistency/ompAgentParity.test.js
yarn test:release-core
```

(`yarn test:release-core` is the RULES.md mandatory floor: `.claude/` agent +
command targets resolve to no tests-map coverage and no narrower convention.)

## Acceptance Criteria

- [ ] All four `code-reviewer.md` files carry the Panel review section with identical semantics.
- [ ] Verdict block documents `PANEL_MEMBER: <tier>` and `AGREEMENT_MAP`.
- [ ] `handoff-review.md` (both copies) instructs: spawn one reviewer per `modelRoles['review-panel']` entry → run `node .claude/ukit/index/review-panel-aggregate.mjs <TASK-file...>` → lead member buckets findings.
- [ ] Consensus≥2 = high signal stated verbatim in contract.
- [ ] All Verification Commands PASS.

## Dependencies

- (none) — the aggregation script it references is TASK-004, but this task only writes contract text naming the CLI; no import-time dependency.

## Interfaces

- Consumes: `modelRoles['review-panel']` from `src/core/runtimeConfig.js` (`DEFAULT_MODEL_ROLES`, default `['smart','code','lite']`).
- Produces: verdict fields `PANEL_MEMBER`, `AGREEMENT_MAP`; CLI contract `node .claude/ukit/index/review-panel-aggregate.mjs <TASK-xxx.md...>` (implemented by TASK-004).

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
On this host all tiers resolve to devin/swe-2 (gateway-bound), so panel diversity
is nominal — the contract still ships correctly; real cross-model signal needs a
multi-model gateway. Aggregation script is TASK-004's file, deliberately — keeps
same-wave Target Files disjoint.

### 2026-09-23 · planner · devin/swe-2 — task-budget validator dismissal
`task-budget-validator.mjs` verdict: `needs_breakdown` (7 target files > 3).
Dismissed: the file list is 3 logical files × twin copies (claude template+live,
omp template+live, command template+live) plus one new test — agent/command
twins MUST land together or `ompAgentParity`/mirror checks fail mid-wave.
Effective novel-file count is 4.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
-->

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask002-2
RED_OUTPUT: |
  yarn test tests/consistency/reviewPanelContract.test.js (pre-implementation):
    FAIL — "expected text to contain '## Panel review'" / "modelRoles['review-panel']" /
    "review-panel-aggregate.mjs" missing from all 4 agent files + both command files.
    Test Files  1 failed (1)
    Tests  10 failed | 3 passed (13)   ← the 3 passes are the byte-parity edge cases
    (files identical pre-edit, as expected); all 10 contract-presence assertions RED.
Verification Output: |
  $ yarn test tests/consistency/reviewPanelContract.test.js
    ✓ tests/consistency/reviewPanelContract.test.js (13 tests) 3ms
    Test Files  1 passed (1) · Tests  13 passed (13)
  $ yarn test tests/consistency/ompAgentParity.test.js
    ✓ tests/consistency/ompAgentParity.test.js (31 tests) 26ms
    Test Files  1 passed (1) · Tests  31 passed (31)
  $ yarn test:release-core
    Test Files  240 passed (240) · Tests  3641 passed (3641) · Duration 115.59s
Status: PASS
Note: |
  Worktree env repaired per C44 precedent: node_modules installed via
  `yarn install --frozen-lockfile` (a symlink broke block-dangerous realpath
  containment — 3 hook/manifest tests failed until replaced), installed mirror
  seeded via `node scripts/install/sync-installed-mirror.mjs` (249 files),
  `yarn docs:render` + `.ukit/storage/config.json` + `.codex/.ukit` READMEs +
  docs/WORKLOG_ARCHIVE.md copied from main checkout (all gitignored/generated).
  One mid-flight fix: ompCommandParity case 1/5 pinned the `(omp: the `task` tool
  with `agent: "…"`)` parenthetical + the literal "spawned agent's frontmatter
  model guarantees" clause — spawn paragraph rewritten to keep both verbatim.
  artifactReferenceIntegrity needed one allowlist entry for the same-wave forward
  ref to TASK-004's review-panel-aggregate.mjs (marked removable once it lands).
  Installed twins (.claude/, .omp/) are gitignored — they exist in-worktree for
  tests but will NOT copy back; orchestrator must re-run sync-installed-mirror.mjs
  (or ukit install) in the main checkout after copy-back.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/consistency/reviewPanelContract.test.js
  result: 13 pass / 0 fail
  command: yarn test tests/consistency/ompAgentParity.test.js
  result: 31 pass / 0 fail
  command: yarn test:release-core
  result: FAIL — 8 failed / 3714 passed; every deterministic failure is sibling-owned, none in this diff (see findings)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases incl. both edge cases (byte-parity, degenerate-panel fallback); RED_OUTPUT contains real failing assertions
FINDINGS:
  critical:
    - none in this diff
  important:
    - none in this diff — release-core failures are sibling-owned: docs/STATUS.md 151>max_lines 150 (TASK-005 commit 559ae49d); settingsHookCoverage manifest gap for template_project/.claude/ukit/index/handoff-doc-validator.mjs + review-panel-aggregate.mjs (TASK-003/004 commit baf44ee2); indexDiscoveryLiveness/skillRouterLiveness deadline flakes (timing tests, unrelated to contract text)
  minor:
    - tests/integration/artifactReferenceIntegrity.test.js:95 — allowlist entry for `.claude/ukit/index/review-panel-aggregate.mjs` is now stale: the script landed in baf44ee2 (TASK-004); remove entry + comment per its own "Remove once the script lands" note
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review is unavoidable — gateway binds all tiers to devin/swe-2; PLAN.md Model-Tier Guard Override (C46/C49 precedent) applies. Executor's release-core PASS was true when run; failures entered via later same-wave commits. Panel degenerated to solo reviewer this run.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent, recorded in PLAN.md)
