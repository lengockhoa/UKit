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
