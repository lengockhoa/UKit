# TASK-203 — Impact/trace depth 2-hop+ (impact.js)

- Status: `ready`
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

(pending)

## Reviewer Verdict

(pending)
