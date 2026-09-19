# TASK-202 — RRF hybrid rerank across retriever lanes (retriever.js)

- Status: `done`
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

- EXECUTOR_TOOL: Claude Code (API)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)

### Files changed

- `src/core/codeintel/retriever.js` — MODIFIED: lanes now produce ranked `{path, why, extra}` lists (`exactLane`, `symbolLane`, `bm25Lane`, `semanticLane`); merged via `rrfMerge` (k=`codeIntel.retriever.rrfK`, default 60) or `concatMerge` (C26 order escape hatch). New options `merge`/`weights`; config read defensively (no runtimeConfig.js touch, per task). Missing lanes → `omitted` (`symbol-lane`/`semantic-lane`), never fatal.
- `tests/core/retrieverRrf.test.js` — NEW: 6 tests (RRF order, weight flip, missing symbols.json, single-lane identity, concat C26 parity, localeCompare tie-break).

### TDD evidence

RED_OUTPUT (first run, before implementation):
```
FAIL tests/core/retrieverRrf.test.js > rrf: file bm25#1 + symbol#3 outranks file exact#1-only-ish
FAIL tests/core/retrieverRrf.test.js > missing symbols.json → symbol lane skipped ... ArrayContaining [{what:"symbol-lane"}] vs []
FAIL tests/core/retrieverRrf.test.js > merge:'concat' reproduces C26 ordering → rrf equals concat (old impl)
Tests 4 failed | 2 passed (6)
```
Mid-run: weight-flip test exposed bm25 lane capped at limit=20 dropping deep-ranked files → widened lane pool to `max(limit,100)` (deep ranks still earn RRF weight).

GREEN + verification (fresh runs, cwd=worktree, main-repo vitest binary):
```
vitest run tests/core/retrieverRrf.test.js
  ✓ tests/core/retrieverRrf.test.js (6 tests)
vitest run tests/core/codeintel.test.js tests/cli/codeCommand.test.js tests/context/detectProviders.test.js
  ✓ detectProviders (1) ✓ codeCommand (8) ✓ codeintel (20) — 29 passed
```

### Deviations

- `runtimeConfig.js` untouched per task file (TASK-206 owns); in-code defaults `merge:'rrf'`, `rrfK:60`, `weights {exact:1.0, symbol:1.2, bm25:0.8, semantic:1.0}`.
- Semantic lane resolves via `getSemanticProvider()` → `createSemanticProvider` fallback; absent/null provider → `omitted: {what:'semantic-lane'}`.
- BM25 lane kept at wider pool (≥100 entries) so rank-30+ hits still contribute to RRF; output still capped at `limit`.
- `'concat'` merge order: exact → symbol → bm25 → semantic (semantic appended last; absent by default → bit-for-bit C26).

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved`

### Findings

- RRF merge conforms to SPEC §3: `Σ w/(k+rank)`, k from `codeIntel.retriever.rrfK` (default 60), per-lane weights defensive (`?? DEFAULT_WEIGHTS`), tie-break `filePath.localeCompare`. Verified in `rrfMerge`.
- `merge:'concat'` parity checked against C26 source (`git show 9136840:src/core/codeintel/retriever.js`): C26 order exact→symbol→bm25 with first-wins dedupe; new `concatMerge` iterates same LANE_ORDER and appends semantic last (absent by default → bit-for-bit C26). Regression contract holds.
- Missing lanes never fatal: symbols.json absent → `omitted:{what:'symbol-lane'}`; semantic lane null/absent → `omitted:{what:'semantic-lane', why}`; return shape `{anchors,evidence,relations,omitted}` unchanged; 1-hop impact relations preserved verbatim.
- BM25 lane pool widened to `max(limit,100)` — correct fix for deep-ranked hits contributing RRF weight; output still capped at `effectiveLimit`.
- Nit (non-blocking): semantic lane reduces `edge.to` via `split(':')[0]` — fine for posix rel paths and macOS abs paths; would mis-parse Windows `C:` prefixes (not a target platform path shape for index relPaths).
- `runtimeConfig.js` untouched as required; in-code defaults match SPEC §10 exactly.

### Verification output (re-run fresh by reviewer)

```
$ yarn test tests/core/retrieverRrf.test.js tests/core/codeintel.test.js tests/cli/codeCommand.test.js tests/context/detectProviders.test.js
✓ retrieverRrf (6) ✓ codeintel (20) ✓ codeCommand (10) ✓ detectProviders (1)
Test Files 4 passed (4) | Tests 37 passed (37)
```
