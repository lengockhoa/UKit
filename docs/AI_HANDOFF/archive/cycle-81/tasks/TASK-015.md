# TASK-015 — Golden corpus expansion: anomaly + multi-agent + outcome cases

- Status: `pending_review`
- Size: `M`
- Wave: `6`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Expand `tests/fixtures/observability/golden/cases.json` by ≥4 deterministic
cases: (a) multi-span failure cascade, (b) retry-storm anomaly-positive,
(c) cache-miss anomaly-positive, (d) clean multi-agent trace (agent_id
linkage). Add `--anomalies` flag to `scripts/bench/data-foundation.mjs`
reporting detection counts per case (wired once detectAnomalies exists —
flag degrades to `detector: unavailable` before TASK-011 lands).

## Target Files

- `tests/fixtures/observability/golden/cases.json` — append 4 cases in existing compact format (dt_ms encoding, fidelity tags, expected scorecard fields).
- `tests/fixtures/observability/corpus.json` — regenerate via `--fixture` (seeded) to include memory/outcome semantic records so rebuildIndex/anomalies exercise the new names.
- `scripts/bench/data-foundation.mjs` — extend fixture generator for new semantic names + `--anomalies` reporting flag.

## Progress


- 2026-09-26T15:15+07:00 · milestone: executor-complete · last-green: baseline.test.js 14/14, evaluation.test.js 14/14, observability suite 518/519 (1 pre-existing rollout env failure at base) · files: tests/fixtures/observability/golden/cases.json, tests/fixtures/observability/golden/README.md, tests/fixtures/observability/corpus.json, scripts/bench/data-foundation.mjs, tests/core/observability/baseline.test.js, tests/core/observability/recorder.test.js · drift: recorder.test.js — removed stale hardcoded corpus counts (`accepted: 24`, `traces: 5`) that corpus regen would re-break every run; golden/README.md — documents new cohorts + --anomalies contract.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | replay each new case → canonical records validate | all records pass validateSemanticRecord | new cases |
| 2 | unit | failure-cascade case scorecard shows failed spans + verdict | expected fields from case file match computed summary | case (a) |
| 3 | unit | anomaly-positive cases trigger detectors; clean multi-agent does not | retry/cache detectors fire on (b),(c), zero on (d) | cases (b,c,d) + detectAnomalies |
| 4 | edge-ordering | multi-agent trace spans across two agent_ids stay in one trace | single trace_id, spans grouped per agent_id | case (d) |
| 5 | edge-malformed | case file entry with broken JSON shape / missing required keys | loader rejects with typed error; other cases unaffected | forged corrupt case |
| 6 | regression | existing golden cases unchanged: scorecards byte-identical vs baseline | baseline.test.js expectations still hold | old cases |

## Test Files

- `tests/core/observability/baseline.test.js` — extend (cases assertions follow existing golden convention).
- `tests/core/observability/anomalies.test.js` — may reuse new cases (created in TASK-011; this task adds fixture-side assertions only into baseline/golden test files, no anomalies.test.js edit — that file belongs to TASK-011's wave).

## Verification Commands

```bash
npx vitest run tests/core/observability/baseline.test.js tests/core/observability/evaluation.test.js
node scripts/bench/data-foundation.mjs --fixture --recorder --analytics --evaluate
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Fixture remains fully deterministic — regeneration produces identical bytes (seed preserved).
- [ ] Old cases untouched (append-only).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (new semantic names used in corpus); soft-uses TASK-011 (`--anomalies` flag degrades until detector lands — case files don't depend on it)

## Interfaces

- Consumes: case format + `replayCase(goldenCase,{policyId})` (evaluation/replay.js), scorecard schema (evaluation/scorecard.js), registry names (TASK-001).
- Produces: enriched golden corpus + `--anomalies` bench flag — consumed by anomaly/evaluator testing (TASK-011/014) and future regression gates.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
If `--anomalies` can't import detectAnomalies yet (TASK-011 same/later wave ordering), ship the flag with the degrade line — do NOT stub a fake detector. Case (d) multi-agent uses `agent_id` field from TASK-001; if that lands after this task runs, the case still validates (field optional).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (ExecTask015)
SUMMARY: Appended 4 golden cases (`golden-cascade-failure-01` multi-span failure cascade, `golden-anomaly-retry-storm-01` 4-attempt RATE_LIMITED storm, `golden-anomaly-cache-miss-01` 5-miss/0-hit spike, `golden-multi-agent-01` two-agent trace via `agent_id`), regenerated corpus.json with `memory_outcome` + `multi_agent` scenarios (memory.write/memory.retrieved/retrieval.query/outcome.observed records + agent_id envelope), and added `--anomalies` to data-foundation.mjs — per-case signals + detection counts, degrading to `detector: 'unavailable'` until TASK-011 lands, with `expect.anomalies.expected_kinds` as a regression gate once it exists. Also fixed `main()` to run flags in argument order (PLAN §5 chains `--recorder --analytics --evaluate`) and replaced `process.exit()` with `process.exitCode` (stdout was truncated at 64 KiB pipe buffer).
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 rows landed in baseline.test.js 'golden corpus expansion (TASK-015)' describe (a test block for this task was already staged uncommitted in the worktree from an earlier interrupted stage; converged case ids/report shape on its conventions).
FILES_CHANGED:
  - tests/fixtures/observability/golden/cases.json: +4 cases appended (old 14 untouched), pre_registered.cohorts += golden-anomaly/golden-multiagent.
  - tests/fixtures/observability/golden/README.md: documented new cohorts, expected_kinds, --anomalies.
  - tests/fixtures/observability/corpus.json: regenerated via --fixture (seed=42), now 7 traces incl. memory_outcome + multi_agent.
  - scripts/bench/data-foundation.mjs: agentId through record/execSpan/modelAttempt/execEnd/buildTrace; memory_outcome + multi_agent scenarios; runAnomaliesBench; multi-flag main; process.exitCode flush fix.
  - tests/core/observability/baseline.test.js: 'golden corpus expansion' describe — 7 tests covering all 6 task test cases.
  - tests/core/observability/recorder.test.js: derive bench expectations from corpus.json (was hardcoded 24/5).
TESTS_ADDED:
  - tests/core/observability/baseline.test.js: replay-validate-all-new-cases; failure-cascade scorecard; anomaly-positive signals + clean negative (+conditional detector firing when anomalies.js exists); multi-agent single-trace_id; malformed-case typed rejection; append-only regression; corpus memory/outcome/agent_id presence; --anomalies degrade/upgrade; multi-flag order.
RED_OUTPUT: |
  npx vitest run tests/core/observability/baseline.test.js
  FAIL — new-case tests: missing golden-cascade-failure-01 / golden-multi-agent-01
  (fixtures not yet appended), report.cases[...].signals undefined
  (--anomalies flag absent). Implementation then applied → all green.
VERIFICATION:
  command: npx vitest run tests/core/observability/baseline.test.js tests/core/observability/evaluation.test.js
  result: 28 pass / 0 fail (exit 0)
  output_excerpt: |
    ✓ tests/core/observability/evaluation.test.js (14 tests)
    ✓ tests/core/observability/baseline.test.js (14 tests)
    Test Files  2 passed (2) — Tests 28 passed (28)
  command: node scripts/bench/data-foundation.mjs --fixture --recorder --analytics --evaluate
  result: exit 1 — all four benches ran in order; exit code is --evaluate's
    honest fail verdict (expected-negative strata, pre-existing TASK-014
    contract: evaluation.test.js asserts --evaluate exits 1).
  output_excerpt: |
    wrote tests/fixtures/observability/corpus.json (seed=42, traces=7)
    "bench": "recorder" (accepted=39 dropped=0 flush_status=ok)
    "bench": "analytics" (equivalent_to_direct=true, traces=7)
    "bench": "evaluate" (verdict=fail: recall+repair negative strata; new
    cohorts failure_cascade/retry_storm/cache_miss_spike/multi_agent
    inconclusive at n=1<min_cohort_n=3 — honest small-sample rule)
  command: npx vitest run tests/core/observability (corpus regen regression gate)
  result: 518 pass / 1 fail — sole failure rollout.test.js docs:render:check
    (DRIFT CLAUDE.md/AGENTS.md) reproduces identically on clean HEAD worktree:
    pre-existing, unrelated to this task.
ISSUES: none — corpus regeneration byte-identical confirmed (existing seed-42 test); --anomalies exits 0 degraded until TASK-011 lands.
HANDOFF_TO_REVIEWER: yes — Status: pending_review; reviewer must re-run the two Verification Commands (chain exits 1 by design on --evaluate).
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host bound; configured unic-smart unavailable on single-model host — standing same-tier override per PLAN.md §Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/baseline.test.js tests/core/observability/evaluation.test.js
  result: 28 pass / 0 fail (exit 0)
  command: node scripts/bench/data-foundation.mjs --fixture --recorder --analytics --evaluate
  result: all 4 benches ran in order; exit 1 = --evaluate honest fail verdict (contract asserted at evaluation.test.js:239)
  command: node scripts/bench/data-foundation.mjs --anomalies
  result: exit 0; detector=detectAnomalies, 4 anomalies, 0 unattributed, unmet=[] (retry-storm=2, cache-miss=2, clean multi-agent=0)
TEST_PLAN_COVERAGE: all-followed — 6 task test cases covered by 7 tests in baseline.test.js 'golden corpus expansion (TASK-015)' describe
FINDINGS:
  critical: none
  important: none
  minor:
    - file: tests/core/observability/baseline.test.js:8-15,149-152 — import block duplicated twice more (replayCase/evaluateVariant/summarizeTrace/validateSemanticRecord imported 3x total, once mid-file after line 146). Passes under vitest's esbuild transform but is an early SyntaxError under native node ESM and pure dead weight; dedupe to a single import block at top.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review per human-approved PLAN.md override. Attribution verified — replayCase namespaces trace_id/record_id per policy, so --anomalies byTrace/byRecordId maps do not collide. Corpus regen deterministic; recorder.test.js expectation now derives from corpus.json (accepted=39, traces=7) — correct fix.
