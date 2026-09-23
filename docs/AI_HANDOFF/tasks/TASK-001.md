# TASK-001 — M01.2' fragment: compile contract limits into route text (`limits=` segment)

- Status: `ready`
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
