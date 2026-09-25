# TASK-004 — Retrieval ablation: lexical vs inverted vs SQLite+FTS5 (M03-02)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008; §8; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/memory-ablation.mjs`: the variant adapter
implementations (`lexical`, `inverted`, `sqlite-fts5`) behind one
`createVariant` contract, plus a `--compare` mode that runs all available
variants over a corpus and emits a per-variant correctness+latency table.
All variants apply the same imported `eligible()` policy — correctness
parity is measured, not assumed.

## Target Files

- `scripts/bench/memory-ablation.mjs` (new) — exports `createVariant(name,
  {recordsPath, projectRoot}) → {name, index(), query(text, {scope,
  projectId, limit}) → hits[], invalidate(generation), close()}` where
  `name ∈ 'lexical'|'inverted'|'sqlite-fts5'` and hits are `{id,
  project_id, status, labels[], score}`. `lexical`: load records via
  `readRecordStore`, filter by `eligible()` (imported from
  `src/core/memory/policy.js`), score by token overlap mirroring
  `retrieval.js` semantics. `inverted`: token→postings map built in
  `index()`, invalidated when `invalidate(generation)` sees a doc
  generation change. `sqlite-fts5`: dynamic `import('node:sqlite')` in
  try/catch → unavailable ⇒ `createVariant` returns `{name, supported:false,
  reason}` and callers mark the variant `unsupported`; when available,
  FTS5 table over eligible text only (records mirror table + `records_fts`),
  same `eligible()` filter before ranking. CLI mode: `--fixture-root <dir>
  --compare --out <file.json>` runs every variant (available or not —
  unavailable recorded as `unsupported`, never silently dropped) over all
  manifest queries and writes the comparison report.
- `tests/bench/memoryAblation.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | lexical variant on small corpus | positive queries return their relevantIds in top-k; hits carry `{id, project_id, status, labels}` | generated small corpus |
| 2 | edge (parity) | all available variants, same corpus+policy | identical eligible-id sets before ranking (order may differ) | small corpus |
| 3 | edge (invalidation) | inverted index + doc generation bump | `invalidate(gen)` rebuilds; stale results not served | corpus + generation bump |
| 4 | edge (sqlite absent) | `node:sqlite` import fails (mocked) | `supported:false` + reason; `--compare` marks `unsupported`, no crash | import failure injected |
| 5 | edge (policy) | scope-boundary + stale + injection queries | in-scope stale/archived/candidate records never in eligible set; injection text retrieved only as data | labeled corpus |
| 6 | integration (compare) | `--compare` on small corpus | report has one entry per variant with verdict `measured|unsupported` + correctness metrics | small corpus |

## Test Files

- `tests/bench/memoryAblation.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/memoryAblation.test.js
node scripts/bench/memory-corpus.mjs --tier small --out /tmp/c59-corpus-t004
node scripts/bench/memory-ablation.mjs --fixture-root /tmp/c59-corpus-t004 --compare --out /tmp/c59-ablation-t004.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench script has no tests-map entry → new test file +
smoke commands are the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] All variants apply the imported `eligible()` policy — no
      reimplemented scope/status logic (SPEC §15).
- [ ] `sqlite-fts5` unavailable → `unsupported` verdict, never a crash;
      no `package.json` dependency added.
- [ ] `--compare` report covers every variant with explicit verdicts.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (corpus contract), TASK-002 (metrics for the compare report).
- Wave 3 — runs parallel with TASK-005 (disjoint files).

## Interfaces

- Consumes: corpus contract (TASK-001); metrics (TASK-002);
  `eligible`/`resolveEffectiveScope`/`POLICY_VERSION` from
  `src/core/memory/policy.js`; `readRecordStore` from
  `src/core/memory/recordStore.js`.
- Produces: `createVariant(name, {recordsPath, projectRoot})` adapter per
  SPEC §8 — consumed by TASK-003 runner (`--variant-module`) and TASK-006
  gate evidence; compare report consumed by TASK-006.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Budget validator flagged `needs_breakdown`; dismissed: the three variants
exist only to be compared behind one adapter — splitting them would ship an
ablation without its comparison and multiply the policy-parity test
surface. `sqlite-fts5` indexes eligible text only (FTS is a ranking aid,
never the authority — blueprint §W3). Vector/graph variants are explicitly
excluded (SPEC §3).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
