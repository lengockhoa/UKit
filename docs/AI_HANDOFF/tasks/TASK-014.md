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

<!-- milestone entries per template format -->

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
