# PLAN — v3 Reshape Core (C47): riskFloor, Fast Path, escalation lite, fixture corpus

Cycle C47 · Base: `main` · Spec: `docs/AI_HANDOFF/SPEC.md`

## §1 Intent

Implement the remaining v3 reshape milestones per `docs/pstack/V3_RESHAPE.md` §4:
M01.2' (riskFloor + reason codes), M01.3' (Fast Path enforcement), M01.4' (monotonic
escalation lite), M05.1' (fixture corpus EN+VI + ceremony delta). M02' playbook policies
and M03.1' typed verdicts are already implemented (verified: `taskRouting.test.js` 79/79
green incl. policy emission tests; ledger verdict + decision-log tests present) —
verify-only this cycle.

Success = all three new stage keys (`routing.rigor.stage`, `routing.fastPath.stage`,
`routing.escalation.stage`) ship default `off`; stage-on routes emit riskFloor /
suppress / escalate semantics per SPEC §5; the Stop gate re-checks escalated routes;
the corpus + harness produce the ceremony-delta measurement that gates everything
deferred. Stage `off` = byte-identical route output.

## §2 Scope

**In scope:**
- TASK-001: stage-key config plumbing (3 keys, defaults + validation + template mirror).
- TASK-002: `resolveRouteStage` + `deriveRiskFloor` + reason codes + C01 field population
  (src + mirror).
- TASK-003: `deriveFastPath` + `suppress:` route-line segment (src + mirror).
- TASK-004: `computeRiskEscalation` + monotonic merge + cap-raise + persistence
  (mirror-only — escalation already lives only in `route-task.mjs`).
- TASK-005: Stop-gate `requiredEvidence` re-check on `riskEscalation.level === 'high'`.
- TASK-006: `tests/fixtures/v3RouteCorpus.js` + corpus shape/classification tests.
- TASK-007: `scripts/bench/v3-ceremony.mjs` harness + delta test.

**Out of scope (recorded, not silently dropped):**
- M02', M03.1', principle-index, modelRoles, decision-log — implemented in C46;
  verify-only via PLAN §6.
- R0–R4 ladder, C02 consumed counters, C03 capability graph, C05 invalidation,
  C13–C17/M07 — CUT by V3_RESHAPE §5.
- Decision table v2, mechanics #6/#7/#9/#10 — not in the enumerated C47 scope.
- M04.x, M05.2, M06 — deferred pending M05.1' evidence (V3 §8).
- Phase 0 sweep: INDEX empty (C46 archived), no stale task files, no `docs/TASKS.md`,
  `git status` clean except the RUN.md cursor — nothing to fold in.

**File-collision constraint:** `route-task.mjs` is touched by TASK-002, TASK-003, and
TASK-004 → serialized via dependencies (002 → 003 → 004). `taskRouting.js` is touched by
TASK-002 and TASK-003 → same chain covers it.

## §3 Approach

- **riskFloor as top-level additive field** (`routeSummary.riskFloor`), not nested only in
  the C01 groups: `fastPath` and `escalation` stages must read it when `routeSchema` is
  `off`. When `routeSchema` is on, codes mirror into `evidence.riskSignals` and
  `execution.riskFloor`. `execution.rigor` stays `null` — the R0–R4 ladder is cut, not
  renamed.
- **One generic stage resolver** (`resolveRouteStage(config, key)`) added by TASK-002 and
  consumed by TASK-003/004 — avoids three near-identical resolvers.
- **Escalation stays mirror-only**: `computeEscalation`/`advanceContinuationState` exist
  only in `route-task.mjs` today (src `deriveTaskRoute` has no continuation-advance path);
  M01.4' extends that file rather than porting escalation to src. `riskEscalation` rides
  the existing `skill-router-state.json` persistence via `compactRouteSummary` — no new
  store, no ledger read on the route hot path.
- **Stop re-check trusts persisted route state** (`routeSummary.riskEscalation.level`),
  not a config read — the ledger has no config layer; the router already resolved the
  stage.
- **Fixture corpus is data-first** (`tests/fixtures/v3RouteCorpus.js`), classified through
  the real `deriveTaskRoute` against a seeded fixture project (same pattern as
  `ORCHESTRATION_LADDER_CASES`). The harness measures *planned ceremony* (emitted
  directives/skills/helpers/suppressions) — hooks cannot count model tool calls, so the
  proxy is the honest measurable surface.
- **Alternatives rejected:** new mirror helper file for escalation (would need a manifest
  entry + install surface for ~60 lines — rejected); merging TASK-002+003+004 (exceeds
  validator maxTestCases=8 and blurs review boundaries); ledger reading config directly
  (no config layer in ledger today).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | stage keys default `off`, validate clean | `buildDefaultRuntimeConfig().routing.rigor.stage === 'off'`; validator accepts all 4 stages, rejects `'loud'` |
| happy | riskFloor fires per reason code | `deriveRiskFloor` returns `high-risk` + correct code for each of 6 floor signals |
| happy | Fast Path eligible emits suppress segment | `local-fix` + local target + floor none → `fastPath=on`, `suppress: design,smart,subagents,broad-verify` |
| happy | risk-floor escalates one rung immediately | `computeRiskEscalation` level `high` → `escalatedTier` one rung up, cap `smart`; route line gains `escalate=high(risk-floor)` |
| happy | corpus classifies | every `V3_ROUTE_CORPUS` case routes to `expectedMode` |
| happy | harness emits delta report | `v3-ceremony.mjs` exits 0, prints per-case + summary delta |
| edge (malformed input) | malformed stage value | `stage: 42` / `'loud'` → resolves `off`, no throw, byte-identical route |
| edge (boundary) | stage-off byte-identical | all stages `off` → routeSummary has no `riskFloor`/`fastPath`/`riskEscalation` keys |
| edge (state/monotonic) | de-escalation attempt | previous `high` + current signals empty → stays `high`; replay → identical object |
| edge (missing data) | ledger sees no `riskEscalation` | `requiredEvidence` unchanged (backward compat) |
| edge (boundary) | Fast Path ineligible paths | no target / shared target / floor high-risk → `eligible: false`, no line segment |
| regression | M02'/M03.1' suites stay green | `executionLedgerCli.test.js`, `verificationPlan.test.js`, `taskRouting.test.js` unchanged-pass |

## §5 Verification

```bash
# Per-task narrowed selections live in each TASK file. Cycle-level:
yarn vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js
yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js
yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
yarn vitest run tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js
yarn vitest run tests/hooks/executionLedgerCli.test.js tests/index/verificationPlan.test.js   # M02'/M03.1' verify-only
node scripts/bench/v3-ceremony.mjs
yarn test   # wave-boundary full-suite regression net (RULES.md §Test selection)
```

Lint/typecheck: **none exist** — `package.json` scripts are `test`, `test:liveness`,
`test:release-core`, `test:artifact`, `docs:render*`, `index:*`, `release:verify`, etc.;
no `lint`/`typecheck` script is defined, so none is listed (explicit N/A per §5 rule).

## §6 Acceptance

- [ ] `routing.rigor.stage` / `routing.fastPath.stage` / `routing.escalation.stage` exist in defaults + template config + validator; absent/malformed → `off`.
- [ ] `deriveRiskFloor` + `ROUTE_RISK_REASON_CODES` exported from `taskRouting.js` and mirrored; `risk=` segment + C01 `evidence.riskSignals`/`execution.riskFloor`/`ceremonyBudget.limits` populated per SPEC FR-003.
- [ ] `deriveFastPath` exported + mirrored; eligible routes emit `fastPath=on` + `suppress:` segment; ineligible silent.
- [ ] `computeRiskEscalation` in `route-task.mjs`: monotonic, idempotent, per-source flags, cap→`smart` on `high`; `riskEscalation` survives `compactRouteSummary`; `escalate=<level>(<sources>)` segment emitted when level ≠ `none`.
- [ ] `requiredEvidence` adds `verification-evidence` when persisted `riskEscalation.level === 'high'`.
- [ ] `V3_ROUTE_CORPUS` meets SPEC FR-007 coverage minimums; all `expectedMode` assertions green.
- [ ] `node scripts/bench/v3-ceremony.mjs` exits 0 with a delta report.
- [ ] All stages `off` → byte-identical route (test-locked).
- [ ] M02'/M03.1' verify-only suites green (no code change).
- [ ] `yarn test` green at cycle end (wave-boundary regression net).

## §7 Global Constraints

- Multi-engine: every change works on Claude Code / Codex / omp; `route-task.mjs` cannot
  import `src/` — mirror literals stay parity-locked.
- Stage keys: absence = `off`; malformed = `off`; never repurpose existing keys.
- Route telemetry carries enum codes only — no prompt text, paths, or secrets.
- No new hooks, stores, network calls, or engine-specific paths.
- `execution.rigor` stays `null`; do not revive R0–R4.
- Mode selection is unchanged — all new fields are additive/advisory except the Stop-gate
  re-check (FR-006).
- Node ESM, no new dependencies; tests are Vitest under `tests/`.
- Every task inherits this section; do not restate inside task files.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

## Planner Report
PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2 (round 2)

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: merged all three stage keys into TASK-001 (config-file collision);
serialized TASK-002→003→004 on the route-task.mjs/taskRouting.js collision; moved
escalation Stop re-check to its own ledger-only task (TASK-005) so it parallelizes;
split corpus (006) from harness (007) so data lands before assertions; recorded
verify-only status for M02'/M03.1' instead of a weightless task.
Known gaps: detector regexes are English-keyword-based — VI corpus cases rely on
targetFile signals or mixed phrasing (recorded in SPEC §14); planned-ceremony is a proxy
metric, not real model tool-call counts (structural — hooks cannot observe model calls);
`established-precedent` detection depends on context-preview availability (degraded
routes simply omit the code).

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - SPEC FR-005 + PLAN §6 require an `escalate=<level>(<sources>)` route-line segment, but no TASK-004 test case asserts its emission (cases 1–7 cover level/sources/cap/persistence/stage-off only). Add a case asserting the segment appears when level ≠ `none`.
  - TASK-002 test case 1 expects codes ⊇ {`destructive-action`,`schema-change`} from prompt "drop the sessions table", but per FR-003's detector table that prompt only matches `destructive-action` — `schema-change` requires `migration|migrate|schema|alter table|add column|drop column` or a matching targetFile. The test needs a `targetFile` under migrations/db or a prompt containing a schema keyword, else the executor may wrongly broaden the regex (e.g. bare `table`) and create false positives.
CONSISTENCY:
  - SPEC FR-003 `established-precedent` detector reads `contextPreview?.relatedFiles`, but the real preview shape is `{primaryTargets, analogFiles, sharedAbstractions, relatedTests, styleFiles}` (taskRouting.js:1610-1618; mirror route-task.mjs:2443-2449) — `relatedFiles` does not exist, so that clause silently never fires. Spec should name real fields (e.g. `analogFiles`/`relatedTests`) or define the param shape explicitly.
  - SPEC FR-005 `computeRiskEscalation({routeSummary, previousRouteSummary, config})` lists no `continuationState` param though the `stuck-risk` source reads `continuationState.stuckRisk` — derivable via `routeSummary.continuationState.stuckRisk`, but the spec should say so.
  - SPEC FR-005 return contract is ambiguous for "stage off AND previous `riskEscalation` exists": `off → return null` vs `null when stage off AND no previous state`. If a stage flips off mid-run, does the field persist (Stop gate keeps demanding evidence) or get dropped? Pin one behavior; TASK-004 test 5 covers only the no-previous case.
CLARITY:
  - SPEC FR-003 emission rule says `risk=<floor>` when floor is `high-risk`, but §4 journey shows `risk=high-risk(destructive-action)` — pick one format (codes-in-parens on high-risk matches the journey and is more useful).
SCOPE:
  - none — four remaining milestones map 1:1 to tasks; M02'/M03.1' verify-only is justified (WORKFLOW_POLICIES at taskRouting.js:27 and verdictCurrent at execution-ledger.mjs:558 confirmed present); cuts recorded explicitly.
YAGNI:
  - none — single shared `resolveRouteStage` is justified by three consumers; rejected alternatives documented with reasons.

NOTES: Reviewer model devin/swe-2 equals planner model — single-model gateway, executor-model-unverified flag applies per run config; human should confirm before merge. Findings are spec-precision fixes, not structural flaws; none require re-planning, all are executor-actionable.

#### Revision notes (planner, 2026-09-23)

- `escalate=` segment: TASK-004 gained test 8 (end-to-end `routeTask` → line contains
  `escalate=high(risk-floor)`); PLAN §4 row + §6 criterion updated. SPEC FR-005 pins the
  emission point (appended in `finalizeTaskRoute` + cached-route rescue path —
  `buildRouteSummary` runs before `riskEscalation` exists).
- TASK-002 test 1: prompt `drop the sessions table` now paired with target
  `migrations/0042_drop_sessions.sql` so `schema-change` fires via the real detector
  (prompt alone only yields `destructive-action`); test 3 asserts the exact segment.
- SPEC FR-003 `established-precedent` now reads `analogFiles`/`styleFiles` — the real
  `contextRecommendation.preview` fields; `relatedFiles` never existed. Preview shape
  documented inline. TASK-002 test 2 updated.
- SPEC FR-005: `stuck-risk` source pinned to `routeSummary.continuationState?.stuckRisk`
  (post-`advanceContinuationState`); return contract pinned — `null` iff stage `off`
  (unconditional, drops persisted state so the Stop gate goes silent), `{level,sources}`
  otherwise. Edge case + §14 default recorded; TASK-004 test 5 extended.
- SPEC FR-003 `risk=` format unified to `risk=<floor>(<codes>)` — floor-raising codes
  only on `high-risk`, informational codes on `none`; matches §4 journey.

### Round 2 — 2026-09-23 · devin/swe-2
Status: Approved

COMPLETENESS:
  - Round-1 gaps closed: TASK-004 test 8 asserts `escalate=high(risk-floor)` end-to-end via `routeTask`; TASK-002 test 1 pairs the `drop` prompt with a `migrations/` target so `schema-change` fires via the real detector (no regex broadening needed). No remaining gaps.
CONSISTENCY:
  - Round-1 items resolved: FR-003 `established-precedent` now reads real preview fields `analogFiles`/`styleFiles` (verified taskRouting.js:1613-1617, route-task.mjs:2444-2448 — no `relatedFiles` exists); FR-005 `stuck-risk` pinned to `routeSummary.continuationState?.stuckRisk` post-`advanceContinuationState` (ordering verified route-task.mjs:1664-1680); stage-off return contract pinned `null` unconditionally (SPEC §10 edge + §14 + TASK-004 test 5 extended).
CLARITY:
  - Round-1 item resolved: `risk=` format unified to `risk=<floor>(<codes>)`, matching §4 journey and §14 empty-codes rule.
  - minor/non-blocking: FR-005 mandates `escalationReason` prefixed `risk-floor:` on any `high` level, but `stuck-risk` alone can produce `high` — a literal implementation misnames the source; executor should prefix with the triggering source(s).
  - minor/non-blocking: `elevated` is unreachable under the two specified sources (both map to `high`); harmless enum headroom.
SCOPE:
  - none — unchanged; four milestones map 1:1 to tasks, M02'/M03.1' verify-only still justified.
YAGNI:
  - none.

NOTES: Reviewer model devin/swe-2 equals planner model — single-model gateway (override approved by human in PLAN §Model-Tier Guard); human should confirm before merge. All four Round-1 findings verified resolved against task files and source; residual items are cosmetic spec polish, not plan flaws.
