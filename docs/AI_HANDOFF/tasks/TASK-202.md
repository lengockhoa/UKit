# TASK-202 — RRF hybrid rerank across retriever lanes (retriever.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3, §10, §15
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `1`

## Goal

Refactor `retrieve()` so each lane produces a ranked path list, then merge via RRF (k=60, per-lane weights from `codeIntel.retriever.weights`); `merge:'concat'` preserves the exact C26 ordering as an escape hatch.

## Target Files

- `src/core/codeintel/retriever.js` — MODIFIED: lane separation + `rrfMerge` + `merge`/`weights` options per SPEC §3. Public signature stays `retrieve(projectRoot, query, {mode, limit, snapshot, merge, weights})` — return shape `{anchors, evidence, relations, omitted}` unchanged.
- `tests/core/retrieverRrf.test.js` — NEW: tests below.

Do NOT touch `impact.js` (same-wave TASK-203) or `runtimeConfig.js` (TASK-206 owns it) — read `config.codeIntel.retriever.*` defensively with in-code defaults (`merge:'rrf'`, `rrfK:60`, weights per SPEC §10).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | RRF merge: file ranked #1 in bm25 lane and #3 in symbol lane outranks a file ranked #1 only in exact lane per weights → merged anchor order follows `Σ w/(60+rank)` | deterministic merged order | fixture index artifacts in tmp dir (files.json + symbols.json) |
| 2 | unit | weight effect: boosting `weights.bm25` 10× flips merged order vs default weights | order changes with weight | same fixture, two `weights` overrides |
| 3 | edge (missing lane) | no symbols.json → symbol lane skipped, `omitted`/`evidence` notes lane absence, merge still works over remaining lanes | no throw, anchors present | index dir without symbols.json |
| 4 | edge (single lane) | only exact lane matches → merged anchors == that lane's list (RRF over 1 lane = identity) | order preserved | query = exact path |
| 5 | edge (concat hatch) | `merge:'concat'` returns identical anchor order to C26 sequential behavior (exact→symbol→bm25) | bit-for-bit C26 order | same fixture, merge option |
| 6 | unit | tie-break: two files equal RRF score → `filePath.localeCompare` order | deterministic tie order | fixture crafted for equal scores |

## Test Files

- `tests/core/retrieverRrf.test.js`

## Verification Commands

```bash
yarn test tests/core/retrieverRrf.test.js
yarn test tests/core/codeintel.test.js tests/cli/codeCommand.test.js   # regression: packet/CLI consumers
yarn test tests/context/detectProviders.test.js                        # provider lane integration
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `merge:'concat'` reproduces C26 ordering exactly (regression contract).
- [ ] Missing/failing lane never fatal — `omitted` reason recorded.
- [ ] Return shape `{anchors, evidence, relations, omitted}` unchanged; 1-hop impact relations intact.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none blocking) — RRF is internal to retriever. Semantic lane calls `createSemanticProvider` (TASK-201, wave 0) defensively; absent provider just skips the lane.

## Interfaces

- Consumes: `INDEX_ARTIFACTS`, `getArtifactPath`, `INDEX_SCHEMA_VERSION` (`src/index/paths.js`); `loadRuntimeConfig` (`src/core/runtimeConfig.js`); `IndexFileSyntaxProvider`, `createEdge` (`providers.js`); `createSemanticProvider` (`semanticProvider.js`, SPEC §2).
- Produces: `retrieve(projectRoot, query, { mode?, limit?, snapshot?, merge?, weights? })` — same return contract; consumed by `compiler.js` (TASK-206 wires `depth`, unchanged call site for search modes).

---

## Discussion

(chưa có comment)

## Executor Report

(pending)

## Reviewer Verdict

(pending)
