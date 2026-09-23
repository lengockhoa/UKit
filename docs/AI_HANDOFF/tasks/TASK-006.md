# TASK-006 — v3 fixture corpus EN+VI (M05.1' data)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §11 test matrix
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create the v3 route fixture corpus — representative tasks per lane + risk-floor cases +
hidden-impact escalation cases + EN/VI prompt variants — as a data module plus a test
that locks its shape, coverage minimums, and `expectedMode` classification.

## Target Files

- `tests/fixtures/v3RouteCorpus.js` — NEW: export `V3_ROUTE_CORPUS`, array of
  `{ name, lang: 'en'|'vi', prompt, targetFile, commandText?, expectedMode,
  expectedRiskFloor: 'none'|'high-risk', expectedFastPathEligible: bool, notes? }`.
  Coverage minimums per SPEC FR-007: ≥2 per execution mode (7 lanes), ≥2 informational,
  ≥1 per floor-raising reason code (6), ≥2 hidden-impact escalation cases, ≥4 VI prompts
  (≥1 per floor band), ≥3 Fast-Path-eligible. ~28 cases.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | corpus shape valid | every entry has required keys, `lang` ∈ en/vi, `expectedRiskFloor` ∈ none/high-risk, `expectedMode` ∈ ROUTE_EXECUTION_MODES | `V3_ROUTE_CORPUS` import |
| 2 | unit (happy) | coverage minimums met | counts per SPEC FR-007 (per-lane ≥2, per-code ≥1, VI ≥4, fastPath-eligible ≥3, hidden-impact ≥2) | same |
| 3 | unit (happy) | expectedMode classification green | every case routed through `deriveTaskRoute` lands on `expectedMode` | seeded fixture project (same pattern as `seedOrchestrationLadderFixtureProject` in taskRouting.test.js) |
| 4 | edge (duplicate/guard) | no duplicate case names | `new Set(names).size === cases.length` | import |
| 5 | edge (consistency) | floor/eligibility self-consistency | `expectedFastPathEligible === true` ⇒ `expectedRiskFloor === 'none'` AND `expectedMode` ∈ {tiny-fix, local-fix} | import |

## Test Files

- `tests/index/v3RouteCorpus.test.js` — NEW; reuse the `tmpDir` +
  `seedOrchestrationLadderFixtureProject`-style fixture seeding from
  `tests/index/taskRouting.test.js` (copy the small seeder — helpers are per-file here).

## Verification Commands

```bash
yarn vitest run tests/index/v3RouteCorpus.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 5 test cases PASS.
- [ ] Corpus meets every SPEC FR-007 coverage minimum.
- [ ] `expectedRiskFloor`/`expectedFastPathEligible` fields are populated for every case
  (asserted by TASK-007 once the fields exist — this task asserts shape + mode only).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — pure data + classification tests against existing `deriveTaskRoute`.

## Interfaces

- Consumes: `deriveTaskRoute` from `src/index/taskRouting.js` (existing).
- Produces: `V3_ROUTE_CORPUS` entries with `expectedRiskFloor`/`expectedFastPathEligible`
  fields — consumed by TASK-007 harness + assertions.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
VI prompts use mixed phrasing with English technical terms (real usage) or rely on
`targetFile` signals — detector regexes are English-keyword-based (SPEC §14). Keep
`expectedMode` values consistent with `ORCHESTRATION_LADDER_CASES` conventions; where a
corpus case overlaps a ladder case, reuse its proven prompt/target pairing.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
