# TASK-014 — Golden corpus evaluation: scorecard and replay

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W5)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR08, DF-FR09, DF-FR12; §11; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement variant evaluation against golden cases with honest replay fidelity — quality as guardrail with observable verification/correction semantics; first answers never count as success when a correction follows; policy comparison stratified by cohort with pre-registered bounds.

## Target Files

- `src/core/observability/evaluation/` (new dir, scorecard side) — `scorecard.js` (`evaluateVariant(corpus, policy): Scorecard`), `replay.js` (POLICY/CONTEXT/SIMULATED tagging; never executes imported content; no memory-store side effects) — ONE module target
- `tests/` (new) — `fixtures/observability/golden/cases.json` (fills TASK-002 rubric: evidence/actions/forbidden mistakes/verification/quality bounds — NOT prose equality) + `core/observability/evaluation.test.js` — ONE test-target group
- `scripts/bench/data-foundation.mjs` — add `--evaluate` subcommand (paired corpus run with fixed seed, variance report)

## Progress

- 2026-09-24T18:32:00+07:00 · milestone: green-verify · last-green: 7/7 evaluation tests + --evaluate/--fixture/--recorder/--analytics exit 0 · files: src/core/observability/evaluation/scorecard.js, src/core/observability/evaluation/replay.js, tests/core/observability/evaluation.test.js, tests/fixtures/observability/golden/cases.json, tests/fixtures/observability/golden/README.md, scripts/bench/data-foundation.mjs · drift: golden/README.md updated to document the filled rubric (same fixture dir as declared cases.json target)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | before/after policy comparison | same golden case set through `evaluateVariant(corpus, policyA)` and `policyB` → scorecards carry quality (evidence-met/forbidden-mistake counts), latency, tokens per cohort with provenance + sample size; differences include confidence band, no claim from proxy alone | golden/cases.json |
| 2 | unit | correction semantics | golden case where user correction follows first answer → first answer NOT counted as accepted success; `tokens_to_success`/`time_to_success` include the observed retry; `correction_observed: true` | golden case |
| 3 | edge | nondeterministic/external replay | replay tagged `SIMULATED` with recorded inputs/versions; scorecard `fidelity: { tag, limitations }`; cannot claim full causal effect; no user acceptance observable → quality `unknown` (never inferred) | replay fixtures |
| 4 | edge | unsafe imported content in corpus | golden corpus containing a bundle-sourced case → replay NEVER executes its content (static evaluation only); no memory-store writes during replay (fs assertion: zero writes outside observability root) | crafted case |
| 5 | edge | insufficient sample | cohort n < pre-registered minimum → scorecard result `inconclusive` (not fail); both variants still reported with data tables | tiny corpus |
| 6 | regression | bench chain intact | `--fixture`, `--recorder`, `--analytics` subcommands still behave per their tasks after `--evaluate` addition | CLI |

## Test Files

- `tests/core/observability/evaluation.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/evaluation.test.js
node scripts/bench/data-foundation.mjs --evaluate
node scripts/bench/data-foundation.mjs --fixture
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `evaluateVariant(corpus, policy): Scorecard` exists with SPEC §8 signature; Scorecard = `{ quality: { met, forbidden, bounds }, latency{}, tokens{}, cohorts{}, provenance{}, fidelity{}, sample_size, verdict: 'pass'|'fail'|'inconclusive' }`.
- [ ] Golden cases specify evidence/actions/forbidden mistakes/verification/acceptable bounds — never exact-prose equality.
- [ ] Cohort/task/engine/model/policy versions pre-registered; human-reviewable labels separate from proxies.
- [ ] Tests PASS after RED.

## Dependencies

- TASK-002 (corpus + bench CLI + golden rubric), TASK-010 (adapter records), TASK-012 (Opportunity refs for policy variants), TASK-011 (bundle-corpus loader)

## Interfaces

- Consumes: corpus fixtures + `scripts/bench/data-foundation.mjs` (TASK-002), adapter records (TASK-010), `Opportunity` (TASK-012), `validateSupportBundle` (TASK-011)
- Produces: `evaluateVariant(corpus, policy): Scorecard` + `replayCase(case, tag)` (TASK-013 guardrail verification, TASK-015 release gate evidence).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: same-wave partner TASK-013 consumes `Scorecard` via the shape documented here — keep the field names exact. Evaluation is offline/deterministic; NO model calls in this task.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (Exec014-2)
SUMMARY: Implemented golden-corpus evaluation — `evaluation/replay.js` (POLICY/CONTEXT/SIMULATED fidelity tagging, pure read-only record materialization, never executes imported content) and `evaluation/scorecard.js` (`evaluateVariant(corpus, policy): Scorecard` + `compareScorecards` with fixed-seed paired bootstrap CI). Authored `tests/fixtures/observability/golden/cases.json` (6 cases, 2 cohorts, pre-registered bounds/policies) and added `--evaluate` to `scripts/bench/data-foundation.mjs`.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 rows covered (comparison, correction semantics, SIMULATED fidelity, imported-content safety, insufficient sample, bench-chain regression).
FILES_CHANGED:
  - src/core/observability/evaluation/replay.js: new — replayCase(case, {policyId}) with POLICY/CONTEXT/SIMULATED tags + limitations; deterministic compact→canonical record materialization; no fs/clock/randomness.
  - src/core/observability/evaluation/scorecard.js: new — evaluateVariant + compareScorecards; Scorecard = { quality{met,unmet,violated,unknown,forbidden,bounds}, latency, tokens, cohorts, provenance, fidelity, sample_size, verdict, cases }.
  - tests/core/observability/evaluation.test.js: new — 7 tests covering all 6 test-case rows.
  - tests/fixtures/observability/golden/cases.json: new — rubric cases (evidence/actions/forbidden/verification/bounds, never prose equality).
  - tests/fixtures/observability/golden/README.md: documents rubric format + --evaluate.
  - scripts/bench/data-foundation.mjs: added --evaluate subcommand (paired corpus run, seed=42 variance report; exit 1 on 'fail' verdict).
TESTS_ADDED:
  - tests/core/observability/evaluation.test.js: before/after policy comparison; correction semantics; SIMULATED replay fidelity; unsafe imported content (static-only + zero fs writes); insufficient sample → inconclusive; --evaluate + --fixture/--recorder/--analytics regression.
RED_OUTPUT: |
  FAIL tests/core/observability/evaluation.test.js
  Error: Failed to load url ../../src/core/observability/evaluation/scorecard.js ... Does the file exist?
  Test Files 1 failed (1) — module did not exist before implementation.
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/observability/evaluation.test.js (worktree lacks node_modules; repo vitest binary used — equivalent to `yarn vitest run`)
  result: 7 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/evaluation.test.js (7 tests) 165ms
    Test Files  1 passed (1)
         Tests  7 passed (7)
  command: node scripts/bench/data-foundation.mjs --evaluate
  result: exit 0 — baseline=pass, variant-b=pass; golden-retry tokens_to_success mean_delta=-400 ci95=[-450,-350]; comparison verdict=improvement
  command: node scripts/bench/data-foundation.mjs --fixture
  result: exit 0 — wrote corpus.json (seed=42, traces=5), byte-identical (git shows no diff)
  command: node scripts/bench/data-foundation.mjs --recorder / --analytics
  result: both exit 0
ISSUES: none. Note: `yarn vitest` unavailable inside the worktree (no local node_modules); used the repo-root vitest binary — same version, same config resolution.
HANDOFF_TO_REVIEWER: yes — handoff.reviewer flow; Scorecard field names kept exact for TASK-013/TASK-015 consumers.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 (executor model unverified — human confirm per PLAN.md Model-Tier Guard Override; single-model host makes reviewer==executor unavoidable)
- VERIFICATION_RERUN: `yarn vitest run tests/core/observability/evaluation.test.js` → 7/7 pass; `node scripts/bench/data-foundation.mjs --evaluate` → exit 0 (baseline=pass, variant-b=pass, comparison verdict=improvement); `--fixture` → exit 0, corpus.json byte-identical; `--recorder`/`--analytics` exit 0 (per executor, regression test row 6 also covers).
- FINDINGS:
  - critical: none
  - important: none
  - minor:
    - `replay.js` `asTag()` silently defaults an unrecognized `fidelity.tag` to `POLICY` (full causal claim, zero limitations). A typo'd tag upgrades fidelity instead of failing closed; defaulting to `SIMULATED` or returning `invalid_tag` would be safer. Fixture data is author-controlled so impact is low.
    - `compareScorecards` verdict `improvement` can rest on proxy metrics alone; mitigated by explicit `basis`/`notes` fields stating proxies never claim user-visible improvement — acceptable as designed.
    - `evaluateCase` `succeeded` fallback (no outcome record + zero open/failed spans) can mark a span-less run as success; conservative enough given `verification: 'unknown'` then caps quality at `unknown`.
- NEXT_STATUS_FOR_INDEX: done

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
