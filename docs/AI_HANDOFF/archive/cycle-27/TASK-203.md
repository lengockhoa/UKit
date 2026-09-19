# TASK-203 — Impact/trace depth 2-hop+ (impact.js)

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4, §15
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `1`

## Goal

`impactSet()` — BFS over `imports.json` + `calls.json` edges up to `depth` hops (default 2, cap `maxDepth` 4), ranked impacted set with per-node `via` edge provenance, `direction` dependents|dependencies|both, cycle-safe, `truncated` flag.

## Target Files

- `src/core/codeintel/impact.js` — NEW per SPEC §4.
- `tests/core/impact.test.js` — NEW: tests below.

**Do NOT import from `retriever.js`** (same-wave TASK-202) — duplicate the ~10-line `resolveRelativeSpecifier` locally per SPEC §4. Do NOT touch `runtimeConfig.js` — read `codeIntel.impact.*` defensively (defaults `defaultDepth:2, maxDepth:4, maxNodes:200`).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | dependents 2-hop: A imported by B imported by C → seeds [A] → nodes {B:hop1, C:hop2}, edges carry `kind:'import'` + provenance `via` | ranked hops + via edges | tmp index dir: files.json + imports.json fixtures |
| 2 | unit | `depth:1` → only B, `truncated:true` when C reachable beyond cap | hop clamping recorded | same fixture |
| 3 | unit | `direction:'dependencies'` → forward BFS (A→deps), no dependents | forward edges only | fixture where A imports X |
| 4 | edge (empty seed) | seeds `[]` / nonexistent file → `{nodes:[], edges:[], truncated:false}` + `omitted` reason | empty, no throw | empty seeds |
| 5 | edge (cycle) | A↔B cyclic imports → each node once at smallest hop, no infinite loop | visited-set termination | cyclic imports.json fixture |
| 6 | edge (missing artifact) | no `imports.json`/`calls.json` → empty result + `omitted:{what:'impact',why:'index-missing'}` | degrade, no throw | index dir without artifacts |
| 7 | unit | symbol seed: seed `main` matches calls.json `symbol`/`calls[]` → `kind:'call'` edges (dependencies direction) | call edges emitted | calls.json fixture |

## Test Files

- `tests/core/impact.test.js`

## Verification Commands

```bash
yarn test tests/core/impact.test.js
yarn test tests/core/codeintel.test.js   # regression: existing impact-mode relations path
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Never throws; missing artifacts → empty + `omitted`.
- [ ] `depth` clamped to `[1, maxDepth]`; `maxNodes` cap sets `truncated:true`.
- [ ] No import of `retriever.js`; no changes outside `impact.js` + test file.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none blocking) — reads `.cache/index/` artifacts directly.

## Interfaces

- Consumes: `getArtifactPath`, `INDEX_ARTIFACTS` (`src/index/paths.js`); `loadRuntimeConfig` (`src/core/runtimeConfig.js`); `createEdge` (`providers.js`) for edge shape.
- Produces:
  ```js
  impactSet(projectRoot, seeds, { depth?, direction?, maxDepth?, maxNodes? })
    → { nodes: [{file, hop, via: edge[]}], edges: edge[], truncated: boolean, omitted: [] }
  ```
  Consumed by TASK-206 (`compiler.js` impact mode when `depth>1`; `code.js` `--depth`).

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: Claude Code (API)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Date: 2026-09-19 | Worktree: `.worktrees/task-203` (branch `handoff/task-203`)

### Files changed

- `src/core/codeintel/impact.js` — NEW: `impactSet()` BFS over `imports.json` + `calls.json`; local `resolveRelativeSpecifier` copy per SPEC §4 (no `retriever.js` import); defensive `codeIntel.impact.*` config reads (defaults `defaultDepth:2, maxDepth:4, maxNodes:200`); dependents/dependencies/both directions with signed hops; per-side visited set (`file|side`) for cycle safety; `truncated` on hop-clamp or `maxNodes` drops; `omitted` reasons `empty-seeds` / `seeds-unmatched` / `index-missing`.
- `tests/core/impact.test.js` — NEW: 9 tests covering all 7 required cases + `both` direction + maxDepth/maxNodes clamps.

### RED_OUTPUT (excerpt)

```
FAIL tests/core/impact.test.js
Error: Failed to load url ../../src/core/codeintel/impact.js ... Does the file exist?
Test Files  1 failed (1) | Tests  no tests
```

(First GREEN run also caught a real bug: reverse-side BFS walked `edge.to` instead of the flipped edge — fixed by storing normalized `{from: impacted-source, to: dependent}` edges in the reverse adjacency.)

### Verification output

```
$ vitest run tests/core/impact.test.js
✓ tests/core/impact.test.js (9 tests) 16ms
Test Files  1 passed (1) | Tests  9 passed (9)

$ vitest run tests/core/codeintel.test.js   # regression
✓ tests/core/codeintel.test.js (20 tests) 316ms
Test Files  1 passed (1) | Tests  20 passed (20)
```

### Deviations

- `hop` is signed in `both` mode (dependents positive, dependencies negative) per SPEC §4; single-direction modes report positive hops.
- `omitted.why` values used: `empty-seeds`, `seeds-unmatched`, `index-missing` (spec mandates `index-missing`; other two named per §Test Cases "omitted reason").

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved_minor`

### Findings

- Minor: `depthClamped` computed at line ~100 but never read — dead variable; either use it for `truncated` bookkeeping or remove.
- Minor: in `direction:'both'` a node reached via the fwd side at a smaller |hop| overwrites the rev-side node entry (`nodes.set`), dropping dependents' `via` provenance; only equal-hop merges accumulate `via`. Edge-case, spec-silent.
- Minor: returned `nodes` preserve BFS discovery order per side rather than a strict hop sort — in `both` mode hops interleave (rev positives then fwd negatives). Spec says "ranked impacted set"; BFS order is a reasonable ranking but not strictly hop-sorted.
- Confirmed correct: cycle safety via `(file|side)` visited set; reverse adjacency stores normalized `{from: impacted, to: dependent}` edges so `via` provenance reads seed→impacted (executor's mid-run fix verified); call edges forward-only per SPEC §4; `truncated` set on maxNodes drop and depth-clamp frontier check; `omitted` reasons `empty-seeds`/`seeds-unmatched`/`index-missing` never throw; local `resolveRelativeSpecifier` copy — no `retriever.js` import (grep-verified).

### Verification output (re-run fresh by reviewer)

```
$ yarn test tests/core/impact.test.js tests/core/codeintel.test.js
✓ tests/core/impact.test.js (9 tests)
✓ tests/core/codeintel.test.js (20 tests)
Tests 29 passed (29)
```
