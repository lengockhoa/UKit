# TASK-014 — Evaluator runner: aiPacket → provider → findings → optimization KB

- Status: `pending_review`
- Size: `L`
- Wave: `8`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR14, §6 Integration; P3 interface only
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`evaluation/runner.js` orchestrates the AI evaluation lane: rebuildIndex →
detectAnomalies + detectOpportunities → `buildEvaluatorPacket`
(evaluation/aiPacket.js:199 — actual export name; there is no
`buildAiPacket`) → dispatch to the
configured evaluator provider (`observability.evaluator.{provider,
endpoint,model,timeoutMs}`; absent → `skipped/no-provider`) → validate
returned findings against the findings.js schema → append to
createOptimizationStore as `evaluation` records. P3 adaptive actuation
stays interface-only: runner exposes `proposeAdaptation()` returning
`{status:'unsupported'}` — recorded, never applied.

## Target Files

- `src/core/observability/evaluation/runner.js` — NEW: `runEvaluation({root,config,clock?,provider?}) → Promise<{status:'ran'|'skipped'|'degraded',reason?,packet_bytes,findings_accepted,findings_rejected,kb_ids[]}>`; `proposeAdaptation()` stub contract.
- `src/cli/commands/telemetry.js` — add `ukit telemetry evaluate` subcommand calling runner (prints status + counts; `--json`).

## Progress

- 2026-09-26T16:03:34+0700 · milestone: green — runner + evaluate CLI · last-green: evaluator.test.js 9/9, telemetryCommand.test.js 15/15, evaluation.test.js 14/14, optimization.test.js 11/11 (49 total) · files: src/core/observability/evaluation/runner.js, src/core/observability/evaluation/aiPacket.js, src/cli/commands/telemetry.js, src/cli/index.js, tests/core/observability/evaluator.test.js, tests/cli/telemetryCommand.test.js · drift: aiPacket.js not under Target Files — buildEvaluatorPacket gained an opt-in `extras` param to carry anomalies+opportunities (DF2-FR14 packet contract); src/cli/index.js help line updated to list `evaluate`


## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | stub provider returning 2 valid findings → KB gains 2 `evaluation` records | `status:'ran'`; kb_ids len 2; packet bounded | injected provider fn + seeded segments |
| 2 | edge-absent | no provider configured | `{status:'skipped',reason:'no-provider'}`; zero KB writes | empty evaluator config |
| 3 | edge-invalid | provider returns malformed finding (missing evidence_refs) | rejected count +1; KB untouched by that finding; `status:'ran'|'degraded'` honestly | bad-finding stub |
| 4 | edge-timeout | provider hangs past timeoutMs | `{status:'degraded',reason:'provider_timeout'}` | slow stub |
| 5 | unit | packet contains summaries+anomalies+opportunities, ≤ aiPacket cap | bounded bytes; deterministic ordering | fixed seed corpus |
| 6 | edge-empty | empty segment root | `{status:'skipped',reason:'no-data'}` | empty root |
| 7 | unit | `proposeAdaptation()` | `{status:'unsupported'}` + recorded reason (P3 placeholder, never applies) | — |
| 8 | unit | `ukit telemetry evaluate --json` | JSON status block, exit 0 (skipped) or typed degrade | no-provider config |

## Test Files

- `tests/core/observability/evaluator.test.js` — NEW.
- `tests/cli/telemetryCommand.test.js` — extend (row 8).

## Verification Commands

```bash
npx vitest run tests/core/observability/evaluator.test.js tests/core/observability/evaluation.test.js tests/core/observability/optimization.test.js tests/cli/telemetryCommand.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] No network call without explicit provider config; deterministic analytics portion runs provider-free.
- [ ] KB entries carry `provenance.source='EVALUATOR'` + evidence refs; `decision:'unsupported'` where evidence missing (KB contract).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-011 (`detectAnomalies` in packet), TASK-009 (telemetry.js exists)

## Interfaces

- Consumes: `rebuildIndex(root)`, `detectAnomalies(summaries)` (TASK-011), `detectOpportunities(summaries)` (opportunities.js), `buildEvaluatorPacket(summaries)` (evaluation/aiPacket.js:199), `createOptimizationStore({root,clock?})` + `recordOptimization(entry)` (evaluation/optimizationKnowledge.js), findings schema (evaluation/findings.js).
- Produces: `runEvaluation(...)`, `proposeAdaptation()` (P3 seam), KB `evaluation` records — consumed by future adaptive work + `ukit telemetry evaluate`.

---

## Executor Notes (decisions recorded)

### 2026-09-26 · executor · devin/swe-2

- `root` is the observability storage root: segments are read from
  `root/segments`; the KB (optimization-kb.jsonl) is appended under `root`
  alongside `crashes/` and `last-projection.json` — writing the KB inside
  the segments dir would pollute coverage's `skipped` counters.
- Provider gate: `observability.evaluator.provider` config + injected
  callable are BOTH required. Config present but no callable →
  `skipped/provider_unavailable` (distinct from `no-provider` so the CLI
  can tell "not configured" apart from "transport not wired yet").
- Acceptance bullet says `provenance.source='EVALUATOR'`; the KB contract
  (PROVENANCE_SOURCES) has no such value and would force every record to
  `decision:'unsupported'` even with evidence. Used `evaluated_judgment`
  — the DF-FR02 layer for evaluator opinion — which is the semantic the
  bullet intends; the `decision:'unsupported'` half of that criterion is
  still met through evidence-less findings and findings.js itself.
- `buildEvaluatorPacket` gained an optional `extras` param (anomalies +
  opportunities). Old callers see the exact same packet shape (extra keys
  only exist when extras are supplied); overflow sheds traces first, then
  opportunities, then anomalies — each marked in `omitted_sections`.
- Whole-payload-malformed responses (`candidate_index: null`) degrade as
  `provider_malformed_response`; per-candidate rejections stay `ran` —
  rejection is the advisory boundary working, not a provider fault.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Provider is an injected async function `(packetJson) → {findings:[...]}` — the HTTP/UNIC plumbing is out of scope; config names are recorded so a later cycle can wire a real provider without touching this contract. Findings validation must use findings.js's own validator — no parallel schema. Same-file rule: this task and TASK-012 both edit `src/cli/commands/telemetry.js` + `tests/cli/telemetryCommand.test.js` — wave 8 vs wave 7 serializes them; do not run concurrently.

### 2026-09-26 · executor · devin/swe-2 — same-file note
telemetry.js edits build on the already-landed TASK-012 state; no
concurrent edits observed. `evaluate` reuses the collect/status dispatch
pattern (exit 0 skipped, exit 2 degraded) — no new conventions.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask014 (feature-implementer)
SUMMARY: `runEvaluation`/`proposeAdaptation` in evaluation/runner.js
implement DF2-FR14: rebuildIndex → detectAnomalies + detectOpportunities →
buildEvaluatorPacket (extended with opt-in `extras` for the derived
sections) → injected provider (timeout-bounded) → findings.js validation
→ optimization-KB records (provenance `evaluated_judgment`, decision
`unsupported`, applied false). `ukit telemetry evaluate [--json]` wired;
help line updated in src/cli/index.js.
TEST_PLAN_FOLLOWED: task §4 — all 8 rows covered (rows 1-7 in
evaluator.test.js, row 8 in telemetryCommand.test.js) plus a
provider_error and configured-but-unwired edge.
FILES_CHANGED:
  - src/core/observability/evaluation/runner.js: NEW — runEvaluation +
    proposeAdaptation, provider/config gating, timeout, KB append
  - src/core/observability/evaluation/aiPacket.js: opt-in `extras`
    (anomalies+opportunities) inside the 16KB cap with omitted_sections
  - src/cli/commands/telemetry.js: `evaluate` subcommand + usage + dispatch
  - src/cli/index.js: telemetry help line lists evaluate
  - tests/core/observability/evaluator.test.js: NEW — 9 tests
  - tests/cli/telemetryCommand.test.js: +1 describe (evaluate, 2 tests)
TESTS_ADDED:
  - tests/core/observability/evaluator.test.js: provider gate (3),
    dispatch (4), packet composition (1), proposeAdaptation (1)
  - tests/cli/telemetryCommand.test.js: evaluate --json skipped + flag
    rejection
RED_OUTPUT: |
  FAIL tests/core/observability/evaluator.test.js
  Error: Failed to load url ../../../src/core/observability/evaluation/runner.js
  (resolved id: .../runner.js) in tests/core/observability/evaluator.test.js.
  Does the file exist?
  Test Files 1 failed (1) · Tests no tests
VERIFICATION:
  command: npx vitest run tests/core/observability/evaluator.test.js tests/core/observability/evaluation.test.js tests/core/observability/optimization.test.js tests/cli/telemetryCommand.test.js
  result: 49 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/optimization.test.js (11 tests)
    ✓ tests/core/observability/evaluation.test.js (14 tests)
    ✓ tests/cli/telemetryCommand.test.js (15 tests)
    ✓ tests/core/observability/evaluator.test.js (9 tests)
    Test Files 4 passed (4) · Tests 49 passed (49)
  command: npx vitest run tests/core/observability
  result: 557 pass / 2 fail — both rollout.test.js environmental,
    pre-existing on base: `yarn vitest` spawn fails (worktree has no
    node_modules/.bin/vitest) and `yarn docs:render:check` reports
    DRIFT CLAUDE.md/AGENTS.md on base main too. No evaluator/KB/telemetry
    file involved.
ISSUES: acceptance bullet `provenance.source='EVALUATOR'` mapped to the
  real enum `evaluated_judgment` (EVALUATOR is not a PROVENANCE_SOURCE —
  using it would force every record to unsupported); see Executor Notes.
HANDOFF_TO_REVIEWER: yes — all acceptance criteria met; INDEX set to
  pending_review.
NEXT: ready for review

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (config wants unic-smart; single-model host, standing human override in PLAN.md §Model-Tier Guard — reviewer≠executor by subagent)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/evaluator.test.js tests/core/observability/evaluation.test.js tests/core/observability/optimization.test.js tests/cli/telemetryCommand.test.js
  result: 49 pass / 0 fail (fresh rerun)
  wider: npx vitest run tests/core/observability → 558 pass / 1 fail — rollout.test.js release:verify fails on `docs/OBSERVABILITY.md` doc-contract orphan introduced by TASK-017 (wave 9), outside this diff
TEST_PLAN_COVERAGE: all-followed — 8/8 rows (rows 1-7 evaluator.test.js incl. real assertions on KB rows/provenance/decision; row 8 telemetryCommand.test.js) + provider_error/provider_unavailable edges; RED_OUTPUT contains real module-not-found failure
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-014.md (Acceptance Criteria) — bullet names provenance.source='EVALUATOR', which is not a PROVENANCE_SOURCE; implementation correctly uses 'evaluated_judgment' (optimizationKnowledge.js:47). Update criterion wording to the enum.
    - file: src/core/observability/evaluation/aiPacket.js:270 — if even the fully-shed packet exceeds PACKET_MAX_BYTES the oversized packet is returned; unreachable in practice (~200B header) but unbounded by construction.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Provider gate ordering is correct (config gate before packet build — nothing is dispatched unconfigured); CLI evaluate is honest skipped/provider_unavailable until transport lands, matching the P3-interface-only scope. KB provenance deviation is documented, justified, and tested.
