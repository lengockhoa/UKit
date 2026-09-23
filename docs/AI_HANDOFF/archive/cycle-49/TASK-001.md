# TASK-001 — M01.2' fragment: compile contract limits into route text (`limits=` segment)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003, FR-004; §7; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit the execution contract's numeric budget fields as an advisory `limits=`
segment on the route line whenever `routing.rigor.stage != off`, in canonical
source and both mirrors — closing the last un-shipped fragment of M01.2'
("limits as config compiled into route text"). Stage `off` stays byte-identical.

## Target Files

- `src/index/taskRouting.js` — add exports `deriveCeremonyLimits(executionContract)` and `formatLimitsSegment(limits)`; wire `limitsSegment` into `summaryLine` immediately after `riskSegment`, gated on `resolveRouteStage(runtimeConfig, 'rigor') !== 'off'` (~line 851 area).
- `template_project/.claude/ukit/index/route-task.mjs` + `.claude/ukit/index/route-task.mjs` — literal mirror of both helpers + identical summary-line wiring (cannot import `src/`); the dev mirror is re-synced via `node scripts/install/sync-installed-mirror.mjs`, not hand-edited.
- `tests/index/routeTaskLimits.test.js` (new) + `tests/consistency/executionContractSync.test.js` — new unit/emission test file; extend the existing v3 parity describe with derive/format parity rows.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->
- 2026-09-23T19:07:00+07:00 · milestone: green-implementation · last-green: routeTaskLimits.test.js 10/10, executionContractSync.test.js 32/32, riskEscalation+v3RouteCorpus+v3Ceremony 21/21, mirror sync --check clean · files: src/index/taskRouting.js, template_project/.claude/ukit/index/route-task.mjs, tests/index/routeTaskLimits.test.js, tests/consistency/executionContractSync.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `deriveCeremonyLimits` on tiny-fix contract | `{ maxReadPasses: 0, maxContextPulls: 0 }` — zero values kept | `buildExecutionContract('tiny-fix')` |
| 2 | unit (happy) | `formatLimitsSegment` full map | `'limits=reads:2,ctx:1,reassess:3'` fixed key order | `{ maxReadPasses: 2, maxContextPulls: 1, maxReadPassesBeforeReassess: 3 }` |
| 3 | unit (happy) | route line, `rigor.stage: 'shadow'`, local-fix route | line contains `limits=reads:1,ctx:1` | `buildRouteSummary` with local-fix routingContext + runtimeConfig `{ routing: { rigor: { stage: 'shadow' } } }` |
| 4 | edge (empty/absent + boundary value) | null / `{}` / review-release contract; non-number values filtered; `0` vs absent | `deriveCeremonyLimits` → `{}`, `formatLimitsSegment` → `null`, no segment on line; `{ maxReadPasses: '2' }` → `{}`; `{ maxReadPasses: 0 }` → prints `reads:0` | `null`, `{}`, `buildExecutionContract('review-release')`, literal objects |
| 5 | edge (stage boundary) | `rigor.stage: 'off'` and `'bogus'` | no `limits=` segment; route line byte-identical to pre-change baseline for the same input | same route input as #3, stage off/malformed |
| 6 | edge (partial map) | find-cause contract (reassess only) | `limits=reassess:3` | `buildExecutionContract('find-cause')` |
| 7 | parity | mirror `deriveCeremonyLimits`/`formatLimitsSegment` vs canonical | deep-equal across ≥6 fixtures (null, `{}`, tiny-fix, local-fix, find-cause, review-release, full map) | both modules imported |
| 8 | regression | stage-off route shape | no new fields, line identical to baseline | stage-off `buildRouteSummary` output |

## Test Files

- `tests/index/routeTaskLimits.test.js` (new) — cases 1–6, 8.
- `tests/consistency/executionContractSync.test.js` (extend existing v3 describe) — case 7.

## Verification Commands

```bash
yarn test tests/index/routeTaskLimits.test.js
yarn test tests/consistency/executionContractSync.test.js
yarn test tests/index/routeTaskRiskEscalation.test.js tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js
node scripts/install/sync-installed-mirror.mjs --check
yarn test:release-core
```

Test-selection note: `.cache/index/tests-map.json` has no coverage of
`src/index/taskRouting.js` (3 entries, none matching) → per RULES.md the
mandatory non-empty floor `yarn test:release-core` applies on top of the
targeted files above. Lint/typecheck: none exists in `package.json` scripts.

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED first for the new test file — paste real failing output).
- [ ] `limits=` appears only when `rigor.stage != off` and the contract has ≥1 numeric budget key.
- [ ] Source↔mirror parity green; `sync-installed-mirror.mjs --check` reports no drift.
- [ ] Stage-off route byte-identical (case 9).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `buildExecutionContract(executionMode)` → contract object with optional numeric `maxReadPasses`/`maxContextPulls`/`maxReadPassesBeforeReassess` (`src/core/executionContracts.js`); `resolveRouteStage(config, 'rigor')` → `'off'|'shadow'|'canary'|'default'` (already exported).
- Produces: `deriveCeremonyLimits(executionContract = null) → { maxReadPasses?: number, maxContextPulls?: number, maxReadPassesBeforeReassess?: number }`; `formatLimitsSegment(limits = null) → string | null` — both exported from `src/index/taskRouting.js` and mirrored in `route-task.mjs`. Route line gains `limits=reads:N,ctx:N[,reassess:N]` segment after `risk=`.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Segment gated on `rigor.stage` only (not the any-risk-stage union `riskStageOn`)
because limits are the M01.2' rigor/budget advisory — see SPEC §14. The
`risk=` segment keeps its existing union gate; `limits=` must not appear when
only `fastPath`/`escalation` are on. → @executor: place `limitsSegment`
immediately after `riskSegment` in the `summaryLine` array in BOTH files; the
mirror's assembly point is its own `summaryLine` equivalent.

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
- EXECUTOR_SUBAGENT: omp:ExecTask001
- RED_OUTPUT: |
    $ vitest run tests/index/routeTaskLimits.test.js
    ❯ tests/index/routeTaskLimits.test.js (10 tests | 8 failed) 11ms
    × deriveCeremonyLimits (FR-001) > keeps zero-valued budgets from the tiny-fix contract 3ms
    × deriveCeremonyLimits (FR-001) > returns {} for null, non-object, and budget-less contracts 0ms
    × deriveCeremonyLimits (FR-001) > filters non-number values but keeps real zeros 0ms
    × formatLimitsSegment (FR-002) > prints the full map in fixed reads,ctx,reassess order 0ms
    × formatLimitsSegment (FR-002) > returns null for null, non-object, and empty maps 0ms
    × formatLimitsSegment (FR-002) > prints zero values and partial maps 0ms
    × limits= route-line segment (FR-003) > emits limits=reads:1,ctx:1 for a local-fix route under rigor shadow 4ms
    × limits= route-line segment (FR-003) > emits limits=reassess:3 for a find-cause route under rigor shadow 1ms
    FAIL  tests/index/routeTaskLimits.test.js > deriveCeremonyLimits (FR-001) > keeps zero-valued budgets from the tiny-fix contract
    → deriveCeremonyLimits is not a function
    → formatLimitsSegment is not a function
    FAIL  tests/index/routeTaskLimits.test.js > limits= route-line segment (FR-003) > emits limits=reads:1,ctx:1 for a local-fix route under rigor shadow
    AssertionError: expected 'task=simple | docs=[MEMORY.md]' to contain 'limits=reads:1,ctx:1'
    Test Files  1 failed (1)
         Tests  8 failed | 2 passed (10)
- STATUS: DONE
- SUMMARY: Added `deriveCeremonyLimits` + `formatLimitsSegment` exports to `src/index/taskRouting.js` (literal mirror in `template_project/.claude/ukit/index/route-task.mjs`) and wired `limitsSegment` into `summaryLine` immediately after `riskSegment`, gated on `resolveRouteStage(runtimeConfig, 'rigor') !== 'off'`. Dev mirror `.claude/` re-synced via `scripts/install/sync-installed-mirror.mjs` (252 written, --check clean). Also registered the pre-existing orphan `docs/ENGINE_CONFORMANCE.md` in `manifests/documentation.yaml` — it was added in commit b16c5bb9 without a registry entry and was the only remaining release-core failure (verified failing on main baseline before fixing).
- TEST_PLAN_FOLLOWED: task §Test Cases — cases 1-6, 8 in tests/index/routeTaskLimits.test.js; case 7 parity rows appended to the v3 describe in tests/consistency/executionContractSync.test.js.
- FILES_CHANGED:
    - src/index/taskRouting.js: new exports deriveCeremonyLimits/formatLimitsSegment after formatRiskFloorSegment; limitsSegment computed after riskSegment and inserted into summaryLine right after it.
    - template_project/.claude/ukit/index/route-task.mjs: literal mirror of both helpers + identical wiring (limitsSegment after riskSegment in the line array).
    - .claude/ukit/index/route-task.mjs: re-synced via sync-installed-mirror.mjs (gitignored dev mirror, not committed).
    - tests/index/routeTaskLimits.test.js: new — cases 1-6, 8.
    - tests/consistency/executionContractSync.test.js: new imports (buildExecutionContract, deriveCeremonyLimits, formatLimitsSegment) + 'mirrors the ceremony-limits helpers (FR-001/FR-002)' parity test — 8 contract fixtures, 5 limits fixtures.
    - manifests/documentation.yaml: new docs-engine-conformance entry (drift fix — file outside §Target Files; required to make the mandated yarn test:release-core floor green; failure pre-existed on main).
- TESTS_ADDED:
    - tests/index/routeTaskLimits.test.js: deriveCeremonyLimits (3 tests), formatLimitsSegment (3 tests), limits= route-line segment (4 tests)
    - tests/consistency/executionContractSync.test.js: mirrors the ceremony-limits helpers (FR-001/FR-002)
- VERIFICATION:
    command: yarn test tests/index/routeTaskLimits.test.js
    result: 10 pass / 0 fail
    output_excerpt: |
      ✓ tests/index/routeTaskLimits.test.js (10 tests) 6ms
      Test Files  1 passed (1)
           Tests  10 passed (10)
    command: yarn test tests/consistency/executionContractSync.test.js
    result: 32 pass / 0 fail
    output_excerpt: |
      ✓ tests/consistency/executionContractSync.test.js (32 tests) 88ms
      Test Files  1 passed (1)
           Tests  32 passed (32)
    command: yarn test tests/index/routeTaskRiskEscalation.test.js tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js
    result: 21 pass / 0 fail
    output_excerpt: |
      ✓ tests/index/routeTaskRiskEscalation.test.js (11 tests) 214ms
      ✓ tests/index/v3RouteCorpus.test.js (6 tests) 139ms
      ✓ tests/benchmarks/v3Ceremony.test.js (4 tests) 658ms
      Test Files  3 passed (3)
           Tests  21 passed (21)
    command: node scripts/install/sync-installed-mirror.mjs --check
    result: exit 0, no drift
    output_excerpt: |
      ukit mirror check: clean (253 scoped targets)
    command: yarn test:release-core
    result: 3628 pass / 0 fail / 2 skipped (239 files)
    output_excerpt: |
      Test Files  239 passed (239)
           Tests  3628 passed (3628)
      Duration  115.06s
- ISSUES: Fresh-worktree environment gaps (not code defects): node_modules absent (yarn install run), gitignored generated files absent (yarn docs:render, .claude/.omp mirror sync, .ukit/storage + .codex/README.md seeded from main's installed copies, docs/WORKLOG_ARCHIVE.md copied). Pre-existing on main: docs/ENGINE_CONFORMANCE.md lacked a docRegistry entry (fixed here — see FILES_CHANGED). Note: deriveCeremonyLimits filters with Number.isFinite (SPEC FR-001 'finite number'), which additionally drops NaN/Infinity vs the ceremonyBudget.limits builder's typeof check — same result on every shipped contract.
- HANDOFF_TO_REVIEWER: yes — STATUS DONE, all verification green.
- NEXT: ready for review


## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/index/routeTaskLimits.test.js tests/consistency/executionContractSync.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js
  result: 63 pass / 0 fail (5 files)
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: initially DRIFT on gitignored .claude/ukit/index/route-task.mjs (stale local install in this checkout; committed template correct — re-synced, clean). Residual .omp/config.yml drift is pre-existing local customization; diff never touched template_project/.omp/.
  command: yarn test:release-core
  result: 3662 pass / 2 fail — both flaky timing tests (tests/hooks/asyncLock.test.js backoff-abort, tests/index/skillRouterLiveness.test.js deadline); different tests failed across two runs and both pass standalone; unrelated to this diff.
TEST_PLAN_COVERAGE: all-followed — cases 1-6,8 in routeTaskLimits.test.js with real assertions incl. byte-identical stage-off baseline (toEqual on full summary); case 7 parity rows (8 contract + 5 limits fixtures) in executionContractSync.test.js. RED_OUTPUT shows real failing output.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/index/taskRouting.js:288 vs :456 — deriveCeremonyLimits filters Number.isFinite while ceremonyBudget.limits builder uses typeof === 'number'; the two views diverge on NaN/Infinity. Spec FR-001 says "finite number" so new code is correct; latent inconsistency only, no shipped contract produces non-finite values (disclosed by executor).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review is covered by the human-approved Model-Tier Guard Override (PLAN.md §137, C46 precedent) — gateway binds all tiers to devin/swe-2. manifests/documentation.yaml entry (docs-engine-conformance) is outside §Target Files but fixes a pre-existing main-baseline release-core failure; well-formed and consistent with sibling entries.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46 precedent, recorded in PLAN.md)
