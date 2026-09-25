# TASK-006 — Decision gate G3: ADR + verdict (M03-04)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011, FR-012; §7; §8; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/memory-gate.mjs`: consumes the bench report (TASK-003
/004) and spike report (TASK-005), applies the signed G3 decision rule, and
writes the ADR + machine-readable verdict to `docs/AI_HANDOFF/inventory/`.
Default is `json`; `sqlite` only when every condition of the rule is met;
inconclusive evidence resolves to `json` with the gap recorded.

## Target Files

- `scripts/bench/memory-gate.mjs` (new) — CLI `--bench <report.json>`
  (required), `--spike <spike.json>` (required), `--out <g3-verdict.md>`
  (default `docs/AI_HANDOFF/inventory/g3-verdict.md`; sibling `.json`
  always written). Decision rule per SPEC FR-011: `sqlite` iff (a) JSON
  variant demonstrably fails a signed threshold (correctness floor breach
  OR medium-tier CLI p95 > 150ms OR lost updates in write burst), AND (b)
  spike has no `failed` cell on availability/WAL/backup/migration, AND (c)
  FTS5 variant shows a meaningful quality or latency gain over lexical;
  else `json`. `inconclusive` (missing/`UNKNOWN` metrics, `complete:false`
  report, missing spike cells) → `json` + `inconclusiveGap` recorded.
  Thresholds per SPEC FR-012 are emitted verbatim into the ADR (signed
  before/with the verdict). ADR format follows
  `inventory/adr-storage-analytics.md` (Context / Options / Decision /
  Reversal trigger). Verdict JSON: `{decision:'json'|'sqlite',
  ruleVersion:1, evidence:{benchRef, spikeRef}, thresholds, rationale[],
  inconclusiveGap?}`.
- `tests/bench/memoryGate.test.js` (new) — cases below.
- `docs/AI_HANDOFF/inventory/g3-verdict.md` + `g3-verdict.json` (new,
  generated artifacts committed as the cycle's decision record).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | JSON passes all thresholds | decision `json`; rationale cites thresholds | synthetic passing bench+spike reports |
| 2 | edge (sqlite path) | JSON p95 > budget + spike clean + FTS gain | decision `sqlite` with all three conditions cited | synthetic failing-JSON reports |
| 3 | edge (speed alone) | JSON passes correctness but FTS is faster | decision `json` — speed alone never forces SQLite | synthetic reports |
| 4 | edge (inconclusive) | `UNKNOWN` metrics / `complete:false` / missing spike cells | decision `json` + `inconclusiveGap` lists gaps | degraded reports |
| 5 | edge (spike failed) | JSON fails threshold but spike has `failed` WAL cell | decision `json` — condition (b) unmet | synthetic reports |
| 6 | unit (artifacts) | ADR + verdict JSON emitted | ADR has Context/Options/Decision/Reversal-trigger; JSON has ruleVersion+evidence refs | any run |

## Test Files

- `tests/bench/memoryGate.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/memoryGate.test.js
node scripts/bench/memory-gate.mjs --bench /tmp/c59-bench-t003.json --spike /tmp/c59-spike-t005.json --out /tmp/c59-g3-verdict.md
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench script has no tests-map entry → new test file +
smoke command are the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Decision rule implemented exactly per SPEC FR-011 — `sqlite` requires
      all three conditions; inconclusive → `json`.
- [ ] ADR + verdict JSON written to `docs/AI_HANDOFF/inventory/` from the
      real bench + spike reports produced this cycle.
- [ ] Gate input is a real multi-variant medium-tier bench run (lexical +
      inverted-index + sqlite-fts5 where supported) executed this cycle —
      a lexical-only smoke run does not satisfy gate condition (c).
- [ ] Thresholds (SPEC FR-012) recorded verbatim in the ADR.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (bench report), TASK-004 (ablation compare — FTS gain evidence),
  TASK-005 (spike report). Wave 4 — runs last.

## Interfaces

- Consumes: bench report schema (TASK-003, SPEC FR-005); compare report
  (TASK-004); spike report `{env, cells, summary}` (TASK-005, SPEC §7).
- Produces: `docs/AI_HANDOFF/inventory/g3-verdict.{md,json}` — the G3 gate
  record consumed by the W4 planning cycle (queued blueprint §W4).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
The gate is a separate task (not folded into the spike) because it consumes
two upstream artifacts and owns the ADR — the reviewable decision record.
The 150ms medium-tier p95 budget is the first signed budget (SPEC §14,
provisional, ~3× the W0 small-corpus p95 of 56ms); if reviewers dispute it,
the ADR records the dispute rather than silently re-deriving. Real-run
invocation: after TASK-003/004/005 land, the executor runs the full chain
(corpus → bench → ablation → spike → gate) on the medium tier and commits
the generated verdict artifacts.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (BlankLouse)
- RED_OUTPUT: `tests/bench/memoryGate.test.js` — 6/6 failed (spawnSync status≠0, script absent) before implementation.
- Implemented `scripts/bench/memory-gate.mjs` (evaluateGate + ADR renderer + CLI) and `tests/bench/memoryGate.test.js` (cases 1–6, all PASS).
- Real chain run this cycle on medium tier (2000 records, seed 20260925): corpus → `memory-bench.mjs --variants lexical,inverted,sqlite-fts5 --surfaces cli` → `memory-ablation.mjs --compare` → `sqlite-spike.mjs` → `memory-gate.mjs`. Reports committed to `docs/AI_HANDOFF/inventory/c59-{bench,ablation,sqlite-spike}-medium.*` + `g3-verdict.{md,json}`.
- Verdict: `json`. Measured: lexical p@5=0.2 scopeLeak=0.3125 falseAuth=0.0625 (breaches, identical across all 3 variants → shared eligible()/corpus issue, noted in ADR); CLI warm p95=70ms ≤150ms; write burst 0 lost; FTS5 p95 gain 2.74→0.87ms; spike 8 tested / 1 unsupported (`backup` — no DatabaseSync.backup() on Node 22.22) / 0 failed → inconclusive gap resolves to `json` per FR-011.
- VERIFY: `vitest run tests/bench/memoryGate.test.js` 6/6 PASS; gate CLI smoke on real reports exit 0; `git diff --check` clean. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (code-reviewer, ScientificAlbatross)
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md) recorded and applied.
- VERIFICATION_RERUN: `vitest run tests/bench/memoryGate.test.js` 6/6 PASS; gate CLI on `/tmp/c59-{bench-t003,spike-t005}.json` exit 0 (decision=json, gaps=3); rerun on committed `c59-*-medium` reports reproduces `g3-verdict.json` byte-identical; `git diff --check` clean.
- FINDINGS:
  - Real multi-variant medium-tier run confirmed: `c59-bench-medium.json` has corpus tier=medium, recordCount=2000, seed=20260925, variants lexical+inverted+sqlite-fts5, cli surface, writeBurst 40/40 lost=0 — satisfies gate condition (c) evidence requirement (not a lexical-only smoke).
  - Verdict `json` correctly derived per FR-011: breaches=true, spikeClean=true, ftsGain=true, but spike cell `backup` is `unsupported` (no DatabaseSync.backup() on Node 22.22) → treated as missing spike cell → inconclusive resolves to `json` with `inconclusiveGap` recorded. Conservative fallback matches spec intent; ADR documents it transparently.
  - FR-012 thresholds emitted verbatim into ADR; ADR has Context/Options/Decision/Reversal-trigger sections; verdict JSON has ruleVersion=1 + evidence refs.
  - MINOR: correctness breaches (p@5=0.2, scopeLeak=0.3125, falseAuth=0.0625) are identical across all 3 variants — shared `eligible()`/corpus-labeling issue, not storage-layer; correctly noted in ADR as W4 policy-fix item rather than SQLite evidence. No action required for this gate.
  - MINOR: treating `unsupported` spike cells as inconclusive gaps (vs. a third status) is a judgment call; acceptable since it errs toward incumbent and is recorded.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
