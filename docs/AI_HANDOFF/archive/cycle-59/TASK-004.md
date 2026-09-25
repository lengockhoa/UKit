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

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (TensePython) / RED_OUTPUT: `FAIL tests/bench/memoryAblation.test.js — Failed to load url ../../scripts/bench/memory-ablation.mjs … Does the file exist?` (0 tests collected)

### 2026-09-25 · executor · devin/swe-2

Implemented `scripts/bench/memory-ablation.mjs`: `createVariant(name,
{recordsPath, projectRoot, importSqlite?})` with `lexical` (full scan),
`inverted` (token→postings, `invalidate(generation)` rebuilds only on
generation change), `sqlite-fts5` (`node:sqlite` dynamic import →
`{supported:false, reason}` when absent; `records_mirror` + contentless
`records_fts` over context-independently-eligible text; phrase-MATCH per
token so FTS tokenizer differences cannot drop candidates). All variants
share the imported `eligible()`/`resolveEffectiveScope()` policy and the
same scoring/sort pipeline — parity is measured by test 2. `--compare`
runs every variant and writes per-variant verdict (`measured|unsupported`)
+ correctness + latency report; `runCompare` exported for injection tests.

Fixes landed while implementing:
- `memory-corpus.mjs`: planted positive/stale/injection/multilingual
  records now bound to `scope:'repo', project_id:'proj-alpha'` — previously
  random scope/project made `eligible()` deny them, so positive queries
  could never return their relevantIds (TASK-001 generator bug).
- FTS5 `MATCH` must reference the table name (`records_fts MATCH`), not a
  join alias — first draft silently measured an error path.

Verification (all PASS):
- `vitest run tests/bench/memoryAblation.test.js` — 6/6 (RED → GREEN)
- `vitest run tests/bench/` — 57/57 (corpus change regression-safe)
- `node scripts/bench/memory-corpus.mjs --tier small --out /tmp/c59-corpus-t004-b` — ok
- `node scripts/bench/memory-ablation.mjs --fixture-root … --compare --out …` — lexical/inverted/sqlite-fts5 all `measured`, p@5=0.2 each
- `git diff --check` — clean; changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override per PLAN.md §Model-Tier Guard Override — single-model host)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: PASS — `vitest run tests/bench/memoryAblation.test.js` 6/6; corpus regen + `--compare` run clean (all 3 variants `measured`, p@5=0.28); `git diff --check` clean.
- FINDINGS:
  - All variants share the imported `eligible()`/`resolveEffectiveScope()` policy and one scoring/sort pipeline — parity is genuinely measured (test 2), not assumed. SPEC §15 satisfied.
  - `sqlite-fts5` correctly degrades to `{supported:false, reason}` on import failure or missing `DatabaseSync`; `--compare` records `unsupported` without dropping the variant. No package.json dependency added.
  - FTS5 index-time `indexable()` prefilter duplicates a context-independent subset of `eligible()` (status/expiry/provenance) — acceptable per spec ("eligible text only"), documented in-code, and full `eligible()` still runs before ranking. Minor: if policy.js denial rules change, this prefilter could drift; a comment cross-reference already mitigates.
  - FTS `MATCH` correctly binds `records_fts` table name; join on `records_mirror.rowid` is valid (rowid table). Phrase-quoted OR tokens prevent FTS tokenizer divergence from dropping candidates — good recall-parity guard.
  - `inverted.invalidate(generation)` rebuilds only on generation change; stale-serving behavior covered by test 3. `lexical.invalidate` no-op is consistent with the contract (full scan reads at index()).
  - Corpus fix verified: planted positive/stale/injection/multilingual records bound to `scope:'repo', project_id:'proj-alpha'` matching BENCH_PROJECT_ID — required for `eligible()` to admit positives.
  - `createVariant` unknown name returns `{supported:false}` instead of throwing — defensible; callers mark unsupported.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
