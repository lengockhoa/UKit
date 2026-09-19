# TASK-218 — Dep-free embedding/vector lane (CI-301)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2, §3, §15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship a dependency-free embedding lane: a hashing-trick vectorizer provider
(`vectorProvider.js`) and a fifth `vector` lane in `retriever.js` between `bm25`
and `semantic`, with an injectable-loader seam for future real embeddings.

## Target Files

- `src/core/codeintel/vectorProvider.js` — NEW: `hashVectorize`, `cosineSimilarity`, `HashedEmbeddingProvider`, `NullEmbeddingProvider`, `createEmbeddingProvider`
- `src/core/codeintel/retriever.js` — add `vector` to `LANE_ORDER` + `DEFAULT_WEIGHTS` (0.6) + `vectorLane` + defensive `weights.vector` config read
- `tests/core/vectorProvider.test.js` — NEW
- `tests/core/retrieverRrf.test.js` — extend with vector-lane cases

## Progress

- 2026-09-19 — implemented dep-free hashed vector lane (TDD: tests first, RED→GREEN). All 7 required test cases pass; verification commands green. Full `yarn test`: only pre-existing failures on main (instructionRender DOC-102/DOC-104, packageVersion 2.6.7 vs 2.6.8) — unrelated, present on clean main.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `hashVectorize` deterministic + normalized | same input → identical vector; L2 norm ≈ 1; length = dimensions | `"route task to file"` |
| 2 | unit | `cosineSimilarity` bounds | identical vectors → 1; orthogonal-ish texts → < identical; dim mismatch → 0 | two vectors |
| 3 | edge (empty) | `hashVectorize('')` / null | zero vector, no throw | `''`, `null` |
| 4 | edge (boundary) | `resolve` with missing index artifacts | returns `null` (caller records `unavailable`) | tmp projectRoot, no `.cache/index` |
| 5 | unit | `createEmbeddingProvider` degrade | `provider:'auto'` + throwing `loader` → `HashedEmbeddingProvider`; `'null'` → NullEmbeddingProvider; `'hashed'`/unset → Hashed | config stubs |
| 6 | unit | `HashedEmbeddingProvider.resolve` ranks files | query tokens matching a file's path/symbol → that file ranks above unrelated; edges carry `kind:'vector'`, `provider:'hashed-vector'`, `to:'<file>:0'`, `confidence` = cosine | synthetic files.json/symbols.json in tmp index dir |
| 7 | regression | retriever RRF merge includes vector lane | with vector hits, merged order changes vs weights `vector:0`; `merge:'concat'` still emits exact C26/C27 lane ordering for the other lanes | existing retrieverRrf fixtures + vector lane fixture |

## Test Files

- `tests/core/vectorProvider.test.js` — cases 1-6
- `tests/core/retrieverRrf.test.js` — case 7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/vectorProvider.test.js tests/core/retrieverRrf.test.js tests/core/codeintel.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `package.json` dependencies unchanged (only `yaml`); no `import` of any non-stdlib package outside injectable `loader`.
- [ ] `retrieve()` still never throws on missing/partial index; vector lane absence lands in `omitted`.
- [ ] `merge:'concat'` ordering for exact/symbol/bm25/semantic lanes unchanged.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `INDEX_ARTIFACTS.files/symbols` + `getArtifactPath` from `src/index/paths.js`; `createEdge` from `providers.js`; `loadRuntimeConfig` from `../runtimeConfig.js` (read `config?.codeIntel?.embedding?.provider` defensively — key lands in TASK-222).
- Produces: `createEmbeddingProvider({ projectRoot?, config?, loader? }) → provider`; provider shape `{ name, available(), capabilities()→{embeddings,similarity}, embed(text)→number[], resolve(query, ctx{limit?,snapshot?})→edge[]|null }`. Retriever emits `kind:'vector'` edges; `weights.vector` default 0.6.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
-->

## Executor Report

- EXECUTOR_TOOL: Claude Code (API harness)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT (before implementation, `--root` = worktree):
  ```
  FAIL tests/core/vectorProvider.test.js — module not found: src/core/codeintel/vectorProvider.js
  FAIL tests/core/retrieverRrf.test.js > vector lane: trigram hits join the RRF merge; weights.vector:0 removes them
    AssertionError: expected false to be true // withVector.anchors.some(a.path === 'x/tasky.js')
  Test Files 2 failed (2) | Tests 1 failed | 7 passed (8)
  ```
  (first RED attempt ran against the main repo root and silently collected only retrieverRrf; rerun with `--root` worktree showed true RED)

- Verification output (after implementation):
  ```
  vitest run tests/core/vectorProvider.test.js tests/core/retrieverRrf.test.js tests/core/codeintel.test.js
  ✓ tests/core/vectorProvider.test.js (11 tests)
  ✓ tests/core/retrieverRrf.test.js (8 tests)
  ✓ tests/core/codeintel.test.js (20 tests)
  Test Files 3 passed (3) | Tests 39 passed (39)
  ```
  `yarn test` (wave-boundary net): 162 passed / 3 failed files — failures are
  `tests/consistency/instructionRender.test.js` (DOC-102/DOC-104 render drift)
  and `tests/core/packageVersion.test.js` (runtimeConfig version 2.6.7 vs pkg
  2.6.8). Confirmed identical failures on clean `main` checkout — pre-existing,
  unrelated to this task.

- Files changed:
  - NEW `src/core/codeintel/vectorProvider.js` — `hashVectorize` (FNV-1a word+trigram
    feature hashing, L2-normalized, dim default 256), `cosineSimilarity`,
    `HashedEmbeddingProvider` (resolve over files.json/symbols.json; missing index
    → null, empty → []), `NullEmbeddingProvider`, `createEmbeddingProvider`
    (`hashed` default / `auto` via injectable loader w/ degrade / `null`).
  - `src/core/codeintel/retriever.js` — `vector` lane added to `LANE_ORDER`
    between `bm25` and `semantic`; `DEFAULT_WEIGHTS.vector = 0.6`; defensive
    `weights.vector` config read; `vectorLane()` mirroring `semanticLane`
    (null → `omitted:{what:'vector-lane'}`); `rrfMerge` skips lanes with
    `w <= 0` (zero weight contributed score 0 entries that sorted last — made
    `weights.vector:0` a no-op; skipping keeps RRF math identical for
    positive weights).
  - NEW `tests/core/vectorProvider.test.js` — cases 1-6.
  - `tests/core/retrieverRrf.test.js` — case 7 (vector lane merge + concat-order
    preservation for pre-vector lanes).

- Deviations: trigram feature weight 0.1 (not specified in spec) — 0.5 let
  trigram noise rank filler docs above the BM25 top hit and broke an existing
  RRF ordering test; 0.1 preserves token dominance while still scoring
  trigram-only matches (the lane's distinctive capability). `rrfMerge` now
  skips `w<=0` lanes so explicit `weights.vector:0` truly disables the lane;
  concat merge and C26/C27 lane ordering unchanged.
