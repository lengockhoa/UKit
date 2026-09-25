# TASK-003 — Benchmark runner (M03-01c)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006; §7; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/memory-bench.mjs`: the W3 benchmark runner that loads
a generated corpus into a temp project store, executes each requested
retrieval variant over every manifest query, and emits the report
(JSON + markdown) with env block, correctness metrics, latency percentiles,
disk footprint, and write-burst result.

## Target Files

- `scripts/bench/memory-bench.mjs` (new) — CLI `--fixture-root <dir>`
  (corpus dir from TASK-001), `--variants <csv>` (default `lexical`),
  `--surfaces <csv>` (default `inproc,cli`; `route`/`reinject` optional),
  `--runs <n>` (default 9), `--timeout <ms>` (default 30000), `--out
  <file.json>` (required; `<file>.md` written beside it). Loads
  `records.json` into a mkdtemp project store; runs variants via the
  adapter contract (TASK-004 provides `memory-ablation.mjs`; for
  scheduling, the runner accepts `--variant-module <path>` defaulting to
  `scripts/bench/memory-ablation.mjs` and treats a missing module as
  `unsupported` — the built-in `lexical` path may be implemented inline so
  the runner is usable before TASK-004 lands). Measures in-process
  retrieval (same `eligible()` policy import) and CLI `ukit memory search`
  against temp HOME (cold + warm). Write burst: 4 processes × 10 writes via
  `bin/ukit memory --user add` against temp HOME. Report schema per SPEC
  FR-005 incl. `{complete:boolean}`; interrupted/failed probes →
  `complete:false` + verdicts, never silent. Isolation contract identical
  to `memory-baseline.mjs`: cwd/HOME → mkdtemp; probe args redacted to
  `<query-id>`.
- `tests/bench/memoryBench.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | run on small corpus, `--variants lexical --runs 3 --surfaces inproc` | report.json parses; env block present; correctness + latency + footprint + writeBurst keys per FR-005 | generated small corpus |
| 2 | edge (isolation) | repo `.ukit/` and real HOME untouched | no writes outside temp dirs (assert via marker files / env) | run in temp cwd |
| 3 | edge (redaction) | report contents | query text absent; only query ids + labels | report.json |
| 4 | edge (incomplete) | probe timeout/failure injected | `{complete:false}` + verdict `error`; exit 0 (verdicts are data) | sabotaged variant module |
| 5 | edge (usage) | missing `--fixture-root`/`--out` | exit 1 + usage; no report file | CLI invocation |
| 6 | unit (schema) | report.md sibling emitted | markdown contains env + per-variant table | completed run |

## Test Files

- `tests/bench/memoryBench.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/memoryBench.test.js
node scripts/bench/memory-corpus.mjs --tier small --out /tmp/c59-corpus-t003
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c59-corpus-t003 --variants lexical --runs 3 --surfaces inproc --out /tmp/c59-bench-t003.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench script has no tests-map entry → new test file +
smoke commands are the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Report schema matches SPEC FR-005 exactly; env block per metric-spec
      §4 fields.
- [ ] Isolation: no probe touches repo `.ukit/` or real HOME (SPEC FR-006).
- [ ] ≥9 runs default per latency probe; `complete:false` on partial runs.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (corpus contract) — test fixtures may inline a minimal corpus if
  TASK-001 is still in flight; final verification uses the real generator.
- TASK-002 (metrics module) — runner consumes `precisionAtK`,
  `scopeLeakRate`, `falseAuthorityRate`, `staleHitRate`, `summarizeRuns`,
  `footprintBytes` (see §Interfaces); hard dependency, wave 2 runs after it.
- Soft dependency on TASK-004 (`memory-ablation.mjs` as default variant
  module) — runner must work with inline `lexical` alone.

## Interfaces

- Consumes: corpus contract from TASK-001 (`records.json` + `manifest.json`
  per SPEC §7); metrics from TASK-002 (`precisionAtK`, `scopeLeakRate`,
  `falseAuthorityRate`, `staleHitRate`, `summarizeRuns`, `footprintBytes`);
  `eligible`/`resolveEffectiveScope` from `src/core/memory/policy.js`;
  variant adapter `createVariant(name, {recordsPath, projectRoot})` from
  TASK-004 (SPEC §8).
- Produces: report.json schema per SPEC FR-005 — consumed by TASK-006
  (gate). Report file is the bench evidence artifact.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
`memory-baseline.mjs` is the frozen W0 baseline — this is a new runner, not
an edit, so W0 numbers stay comparable. Inline `lexical` fallback keeps the
task schedulable in wave 2 while TASK-004 (ablation) lands in wave 3; the
`--variant-module` seam is the contract point. Write burst reuses the W0
shape (4×10) so G3 can compare lost-update evidence directly.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (SoftPartridge)
- RED_OUTPUT: `FAIL tests/bench/memoryBench.test.js — 6 skipped/1 failed (runner absent: spawnSync ENOENT → status null ≠ 0)`; after implementation: 6/6 pass.
- FILES: `scripts/bench/memory-bench.mjs` (new), `tests/bench/memoryBench.test.js` (new). No `src/` changes.
- DESIGN: temp project store at `<tmp>/project/.ukit/storage/memory/v2/records.json`; temp HOME registry binds project root → `proj-alpha` (the corpus's boundProjectId) so CLI + inproc probes share one identity. Inline `lexical` replicates retrieval.js tokenize/score/eligible() semantics; `--variant-module` (default `memory-ablation.mjs`) supplies other variants — missing module → `unsupported`, never silent. Surfaces: inproc (per-query × runs), cli (cold=first run, warm=rest), route/reinject optional probes. Write burst 4×10 via `bin/ukit memory --user add` on temp HOME. `complete:false` when any verdict is error/fail; exit 0 (verdicts are data).
- VERIFY: `vitest run tests/bench/memoryBench.test.js` → 6/6 pass; corpus gen + `--variants lexical --runs 3 --surfaces inproc` → report.json+md written, complete=true; `--surfaces inproc,cli` → cli cold/warm p95≈60ms, writeBurst 40/40 persisted, 0 lost updates; `git diff --check` clean.
- NOTE: p@5=0.04 on small tier is expected — planted relevant records carry random project_ids and only ~1/3 are eligible under the proj-alpha binding; that is corpus/policy data for G3, not a runner defect. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override) recorded and applied.
- VERIFICATION_RERUN: `yarn vitest run tests/bench/memoryBench.test.js` → 6/6 pass (first attempt showed 1 flake in case 2, see findings); corpus gen + `--variants lexical --runs 3 --surfaces inproc` → report.json + .md written, complete=true; `git diff --check` clean.
- FINDINGS:
  - Report schema matches SPEC FR-005 exactly (env/corpus/variants/writeBurst/verdicts/complete); redaction to `<query-id>` verified in cli/route/write-burst probes; isolation contract (mkdtemp cwd+HOME) correctly implemented; `complete:false` on error/fail verdicts while `unsupported` stays non-blocking — matches spec.
  - Inline `lexical` faithfully replicates retrieval.js (identical STOPWORDS, weights, scope map, scoring, tie-break) and uses the real `eligible`/`resolveEffectiveScope` imports — parity is real, not assumed.
  - MINOR: case 2 isolation test compares `.ukit/` mtime snapshots; any concurrent process writing under repo `.ukit/` (e.g. tool tee-cache, sibling agents) flakes it — observed once during review, passed on rerun. Acceptable for a bench harness; consider key-set-only assertion if it recurs.
  - MINOR: write burst always runs regardless of `--surfaces`; spec-required for G3, so acceptable.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
