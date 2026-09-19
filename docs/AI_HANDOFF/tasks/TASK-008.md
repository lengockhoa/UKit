# TASK-008 — Manifest scanner + hybrid retriever v1 (manifest.js, retriever.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1, §8, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the Scanner (`manifest.js`: file manifest + ignore rules + sha1 per-file hashes, cached at `getIndexDir()/manifest.json`) and the Hybrid Retriever v1 (`retriever.js`: exact + symbol + BM25-lite lanes over existing index artifacts, 1-hop, every edge with confidence+provider+evidence+snapshot).

## Target Files

- `src/core/codeintel/manifest.js` — NEW: `scanManifest(projectRoot,{ignore})` → `{files:[{path,sha1,mtime,size}],generatedAt}`; respects `.gitignore`+`.cache` excludes; cache read/write via `getIndexDir()`.
- `src/core/codeintel/retriever.js` — NEW: `retrieve(projectRoot, query, {mode, limit, snapshot})` → `{anchors, evidence, relations, omitted}`; lanes: exact-path, symbol-name (via providers), BM25-lite over `files.json`/`symbols.json` tokens (`codeIntel.retriever.bm25` params); `impact` mode adds reverse-import edges from `imports.json`/`relations.json` (1-hop).
- `tests/core/codeintel.test.js` — EXTEND (created by TASK-005, earlier wave — no same-wave conflict).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `scanManifest` lists repo files with sha1, skips `.git`/`.cache`/`node_modules` | manifest files ⊇ fixture sources, excludes ignored | tmp dir with 3 files + `.gitignore` |
| 2 | edge | manifest cache reused when unchanged; invalidated when file mtime changes | second scan `fromCache:true`, third re-scans | same fixture, then `touch` one file |
| 3 | unit | `retrieve` for exact filename → anchor + `evidence[level:'L1',source:'index']` | anchor path matches | index artifacts fixture |
| 4 | edge | query with no match → `{anchors:[],evidence:[]}` + `omitted` notes 'no-match' — never fabricates | empty + omitted reason | nonsense query |
| 5 | edge | missing index artifacts → empty result + `omitted:[{why:'index-missing'}]`, no throw | graceful empty | no `.cache/index/` |
| 6 | unit | `mode:'impact'` on imported file → 1-hop reverse-import relations each carrying `confidence,provider,evidence` | relation edges complete | `imports.json` fixture with A→B |

## Test Files

- `tests/core/codeintel.test.js`

## Verification Commands

```bash
yarn test tests/core/codeintel.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Selective retrieval may return NONE — empty lanes documented in `omitted`.
- [ ] 1-hop default; every edge has confidence+provider+evidence+snapshot.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (packet evidence/omitted shapes it fills), TASK-005 (`IndexFileSyntaxProvider` for symbol lane)

## Interfaces

- Consumes: `getSyntaxProvider` (TASK-005); `queryCodeIndex`, `getFileOutline` (`src/index/queryIndex.js`); `getIndexDir`, `INDEX_ARTIFACTS` (`src/index/paths.js`); `loadRuntimeConfig` budgets (TASK-007 lands parallel — read `codeIntel.retriever` defensively with inline defaults if absent).
- Produces: `scanManifest`, `retrieve(projectRoot, query, {mode,limit,snapshot}) → {anchors,evidence,relations,omitted}`. Used by TASK-010, TASK-011 (`ukit code search|impact`).

---

## Discussion

(chưa có comment)
