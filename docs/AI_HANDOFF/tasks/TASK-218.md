# TASK-218 — Dep-free embedding/vector lane (CI-301)

- Status: `ready`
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

<!-- append per RULES.md milestone format; start empty -->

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
