# TASK-003 — Bounded inverted index for retrieval (M04-J1b)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, FR-007; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `recordIndex.js` — a bounded in-memory inverted index — and wire it
into `retrieval.js` `search()` with generation-keyed validity and a
lexical-scan fallback. Identical `eligible()` policy and tokenization;
the index accelerates, never decides.

## Target Files

- `src/core/memory/recordIndex.js` (new) —
  `createIndex({maxRecords=10000, maxPostings=50000}={}) → {build(records),
  query(tokens,{limit}), invalidate(generation), stats()}`. Token→postings
  map; scoring identical to `retrieval.js` token-overlap semantics;
  bounded by eviction (lowest-score postings dropped first);
  `stats() → {generation, records, postings, evicted}`.
- `src/core/memory/retrieval.js` — `search()` consults the index when
  `index.generation === store.generation` (and same project identity +
  POLICY_VERSION); on mismatch/absence/error → existing lexical scan.
  Index is module-scoped per projectRoot, in-process only, never
  persisted. Share or exactly mirror `tokenize`/`STOPWORDS` (sync test).
- `tests/core/recordIndex.test.js` (new) — cases 1–5.
- `tests/core/memoryRetrieval.test.js` — extend: index-vs-scan parity +
  stale-generation fallback (cases 6–7).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | build + query on known records | correct ranked ids, score>0 only | synthetic records |
| 2 | edge (parity) | index.query vs scan over same records+tokens | identical id sets (order may differ pre-rank) | corpus slice |
| 3 | edge (invalidate) | build at gen G, invalidate(G+1), query | stats().generation updated; no stale hits | index instance |
| 4 | edge (bounds) | build records > maxRecords | postings ≤ cap; `stats().evicted > 0`; query still works | oversized corpus |
| 5 | edge (empty) | query empty index / empty tokens | `[]`, no throw | fresh index |
| 6 | integration (parity) | `search()` with index vs forced scan on same store | identical result ids | temp project store |
| 7 | edge (stale) | write bumps generation after index build | next `search()` rebuilds or scans — never serves pre-write hits | temp store + mutation |

## Test Files

- `tests/core/recordIndex.test.js` (new) — cases 1–5.
- `tests/core/memoryRetrieval.test.js` — cases 6–7.

## Verification Commands

```bash
yarn vitest run tests/core/recordIndex.test.js tests/core/memoryRetrieval.test.js
node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c60-corpus-t003
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c60-corpus-t003 --variants lexical,inverted --runs 9 --surfaces inproc --out /tmp/c60-bench-t003.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `retrieval.js` →
`memoryRetrieval.test.js`; new module gets a new test file.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Index path returns identical eligible-id sets as scan on the same
      corpus+policy (SPEC FR-007); generation mismatch → safe fallback.
- [ ] Bounds enforced; index never persisted; cache key includes
      project identity + generation + policy version.
- [ ] Bench smoke: `inverted` variant measured; no correctness
      regression vs `lexical`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (generation monotonicity is the invalidation contract) —
  soft: index code is correct regardless, but the stale-generation test
  relies on the wave-1 guarantee.

## Interfaces

- Consumes: `eligible`/`resolveEffectiveScope`/`POLICY_VERSION` from
  `policy.js`; `queryV2Records` state shape in `retrieval.js`; generation
  from `readRecordStore` doc (TASK-002 guarantee).
- Produces: `createIndex({maxRecords?,maxPostings?}) → {build, query,
  invalidate, stats}` (SPEC §8) — internal to retrieval; no external
  consumer this cycle.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
The C59 ablation already proved the `inverted` algorithm (p95 0.53ms vs
2.74ms, identical correctness) — this task productionizes it inside
`retrieval.js` rather than shipping the bench adapter. Keep the index
behind the same `eligible()` filter: index narrows candidates by tokens,
`eligible()` still gates — never index-then-trust. If wiring into
`getContextInjection` is trivially the same call path, include it;
otherwise search-only is acceptable this cycle (note in Executor Report).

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (LengthyGazelle) / RED_OUTPUT: `FAIL tests/core/recordIndex.test.js — Failed to load url ../../src/core/memory/recordIndex.js … Does the file exist?` (memoryRetrieval.test.js 23 passed pre-change; new cases 6–7 failed only via missing module seam)

### What changed

- `src/core/memory/recordIndex.js` (new): `createIndex({maxRecords=10000, maxPostings=50000})` → `{build, query, invalidate, stats}`. Token→postings map; eviction drops lowest base-score (typeWeight×confidence, oldest first) records until both caps hold; `invalidate(G)` records the store generation and drops postings when it differs from the built generation so no stale hits are served. Owns `tokenize`/`normalize`/`STOPWORDS`/`scoreRecordTokens` — single source imported by `retrieval.js` (no second copy).
- `src/core/memory/retrieval.js`: `search()` gains `index` opt (default on). V2 lane consults a module-scoped `recordIndexes` map keyed `projectRoot::projectId::POLICY_VERSION`; index used only when `index.generation === store generation` (rebuild on mismatch), non-empty query tokens, and any error → lexical scan. `eligible()` still gates every candidate — index narrows, never decides. `resetRecordIndexForTests()` exported for suite isolation. `getContextInjection` covered automatically (it calls `search()`).
- `src/core/memory/storeV2.js` + `storeV2Loader.js`: `loadRecordsDetailed`/`loadV2Records` now return `generation` (additive passthrough from `readRecordStore`).
- Tests: `tests/core/recordIndex.test.js` (cases 1–5); `memoryRetrieval.test.js` mock returns `generation`, `writeV2Records` accepts `{generation}`, cases 6–7 added.

### Verification

- `yarn vitest run tests/core/recordIndex.test.js tests/core/memoryRetrieval.test.js` → 28/28 PASS.
- `memory-corpus --tier medium` → 2000 records; `memory-bench --variants lexical,inverted --runs 9 --surfaces inproc` → lexical p@5=0.28 p95=2.64ms, inverted p@5=0.28 p95=0.54ms, both `measured`, complete=true — parity held, no correctness regression.
- `git diff --check` clean. Changes left UNCOMMITTED.

### Notes

- Empty-token queries bypass the index by design (index `query([])` → `[]` per spec; scan scores all records) — parity preserved.
- `index: false` search option added as the deterministic forced-scan lane used by case 6.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (code-reviewer, NationalHawk) — EXECUTOR_MODEL equals reviewer model; standing Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human) applied.
- EXECUTOR_MODEL: devin/swe-2 (feature-implementer LengthyGazelle)
- VERIFICATION_RERUN: `yarn vitest run tests/core/recordIndex.test.js tests/core/memoryRetrieval.test.js` → 28/28 PASS. `memory-corpus --tier medium` corpus already present at /tmp/c60-corpus-t003 (reused); `memory-bench --variants lexical,inverted --runs 9 --surfaces inproc` → lexical p@5=0.24 p95=2.71ms, inverted p@5=0.24 p95=0.55ms, both `measured`, complete=true — parity held. `git diff --check` clean.
- FINDINGS:
  - Correctness confirmed: index narrows candidates only; `eligible()` + `recordMatchesRequestedScope` still gate every hit, and results are re-scored/sorted through the same comparator as the scan path — identical eligible-id sets (FR-007). Empty-token queries bypass to scan; generation mismatch triggers rebuild; any index error falls back to `searchRecords` — never serves stale hits.
  - `tokenize`/`STOPWORDS`/`scoreRecordTokens` single-sourced in `recordIndex.js` and imported by `retrieval.js` — no second copy to drift (spec requirement met).
  - Cache key `projectRoot::projectId::POLICY_VERSION` + generation check satisfies the cache-key acceptance criterion; index is module-scoped, never persisted.
  - Minor (non-blocking): `enforceBounds` calls `records.filter(Boolean).length` inside the eviction loop → O(n²) worst case; bounded by maxRecords=10000 so acceptable, but a live-count variable would be cheaper.
  - Minor (non-blocking): `invalidate()` is part of the spec'd API but is never invoked by `retrieval.js` (generation mismatch rebuilds instead); kept for the SPEC §8 contract — fine.
  - Minor (non-blocking): indexKey includes `effective.projectId`, so distinct projectIds under one root build duplicate indexes over the same record set — memory overhead only, no correctness impact.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
