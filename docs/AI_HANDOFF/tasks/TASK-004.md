# TASK-004 — Benchmark corpus + baseline runner (DR-01b)

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006, §7, §8, §10
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Define the versioned synthetic corpus (single fixture/metric owner shared with
data-foundation) and the baseline runner that replays it through the TASK-003 metric
module into a schema-valid JSON report.

## Target Files

- `docs/AI_HANDOFF/benchmark/corpus.yaml` (new) — `version: 1`; `owner:
  decision-first-runtime (shared with data-foundation)`; `coordination:` note naming
  this file the single fixture/metric owner (DF-00/01 append scenarios, never fork);
  ≥6 scenarios across classes `short-known`, `long-known`, `ambiguous-branch`,
  `false-completion`, `unsupported-host`, `crash-mid-operation`; each scenario `{id,
  class, description, steps:[{run, expectExit?}], oracle:{type:exit-code|output-match|
  file-exists, ...}, eligibleTransitions, expectedExternalWakes}` — schema per SPEC §7.
  Synthetic inline commands only; no secrets/real prompts.
- `scripts/bench/decision-runtime-baseline.mjs` (new) — CLI `--corpus <path>
  --runs <n=9> --out <path>`; `--help` exits 0; replays scenarios (bounded per-step
  timeout 30s), computes metrics via `decision-runtime-metrics.mjs`, writes report
  JSON per SPEC §5 FR-006 schema; exit 2 + stderr on malformed corpus (missing
  `version`, missing required scenario field, duplicate `id`).
- `tests/bench/decisionRuntimeBaseline.test.js` (new) — harness smoke + schema tests
  (precedent: `tests/bench/memoryBaseline.test.js`); smoke uses `--runs 1`.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>

Each entry must re-state the files changed since the last entry. If a file appears that is NOT
under `## Target Files`, the `drift:` field MUST carry a one-line reason — otherwise the guard
reports `undeclared-drift`. The newest entry (max parsed timestamp) must be within
`2 × handoff.milestoneIntervalMin` of `now`; one minute beyond → `stale-milestone`.
A respawned executor reads this section and resumes from the last green milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `--runs 1` on real corpus | exit 0; report parses; has `version`, `env{sha,package,node,os,arch,fs}`, `runs:1`, `scenarios[]` (one entry per corpus scenario, each with `id,verdict,wallMs,wakes,eligible,quality,tokens`), `summary{externalWakeRate,qualityScore,p50,p95}` | real `corpus.yaml`, tmp `--out` |
| 2 | edge (malformed input) | corpus missing `version` or with duplicate scenario `id` | exit 2; stderr names the defect; no report written | synthetic bad corpus in tmpdir |
| 3 | edge (absent-data) | provider token data unavailable | every scenario `tokens` field is `'UNKNOWN'` — never `0` or an estimate | real corpus (no provider configured) |

## Test Files

- `tests/bench/decisionRuntimeBaseline.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/bench/decisionRuntimeBaseline.test.js
node scripts/bench/decision-runtime-baseline.mjs --corpus docs/AI_HANDOFF/benchmark/corpus.yaml --runs 3 --out /tmp/c56-baseline.json
yarn test:release-core
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new file under `scripts/` → tests-map.json has no entry → mandatory
floor `yarn test:release-core` per RULES.md step 3, plus the new harness test.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first: runner absent → spawn fails).
- [ ] Không regression ở suite liên quan (`yarn test:release-core` green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (N/A — dev tooling).
- [ ] Corpus has ≥6 scenarios covering all 6 classes; coordination note present.
- [ ] `--runs 3` verification run exits 0 and report records env + measured variance.
- [ ] No secrets/real prompts in corpus or report (spot-check: report contains scenario IDs, not raw payloads).

## Dependencies

- TASK-003 — imports `computeExternalWakeRate`, `computeQualityScore`, `summarizeRuns`
  from `scripts/bench/decision-runtime-metrics.mjs`.

## Interfaces

- Consumes: `scripts/bench/decision-runtime-metrics.mjs` exports (exact signatures in
  TASK-003 Produces / SPEC §8).
- Produces: `scripts/bench/decision-runtime-baseline.mjs` CLI
  (`--corpus <path> --runs <n> --out <path>`, exit 0/2) and report schema
  `{version, env, runs, scenarios[], summary}` — consumed by TASK-005 (verdict
  measurement-readiness ref) and later gates' A/B comparisons.

---

## Discussion

### 2026-09-24 · planner · devin/swe-2
Fixtures inline in `corpus.yaml` (not `tests/fixtures/decision-runtime/`) to keep a
single fixture owner and ≤3 target files — SPEC §14 records the split trigger (~40-line
payloads). Runner executes only synthetic inline commands; per-step timeout 30s matches
the memory-baseline harness convention.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
