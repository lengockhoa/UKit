# TASK-222 — Graph contract + JSON store + C30 config batch (CI-305)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §9, §10, §15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the multi-repo/graph seam: `GraphProvider` contract, `JsonGraphStore` over
a `codegraph.json` artifact built from existing index artifacts, null providers
for SCIP/PDG/LSP — plus ALL C30 `codeIntel.*` config defaults + validation in
one place (single owner, C27 TASK-206 pattern).

## Target Files

- `src/core/codeintel/graph.js` — NEW: `GRAPH_SCHEMA_VERSION`, `JsonGraphStore`, `NullGraphProvider`, `buildGraphArtifact`, `createGraphProvider`
- `src/index/paths.js` — add `codegraph: 'codegraph.json'` to `INDEX_ARTIFACTS` (`cochange` key already present from TASK-220)
- `src/core/runtimeConfig.js` — additive `codeIntel.embedding/analogy/cochange/summaries/graph` defaults + validation + `retriever.weights.vector` (see SPEC §10)
- `templates/ukit/storage/config.json` — ship the same `codeIntel.*` keys
- `tests/core/graphStore.test.js` — NEW
- `tests/core/runtimeConfig.test.js` — extend: new key defaults + invalid-value rejection
- `tests/consistency/runtimeConfigParity.test.js` — extend if it enumerates config keys (verify shipped template parity)

## Progress

<!-- append per RULES.md milestone format; start empty -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `buildGraphArtifact` merges artifacts | imports+calls (+cochange when present) → `nodes` (kind file/symbol, deduped) + `edges`; writes `codegraph.json` | tmp index with imports.json/calls.json |
| 2 | unit | `JsonGraphStore` queries | `nodes()` returns indexed nodes; `edgesFrom(id)` returns matching edges (createEdge shape); `query(filePath)` resolves node→edges | built artifact fixture |
| 3 | edge (missing) | store with no artifact | `nodes()→[]`, `edgesFrom→[]`, `query→null`; never throws | empty tmp root |
| 4 | edge (schema) | wrong `schemaVersion` artifact | store treats as absent (null/empty per op) | hand-written v0 artifact |
| 5 | edge (contract-only) | `createGraphProvider` modes | `store:'json'`/unset → JsonGraphStore; `'scip'`/`'pdg'`/`'lsp'`/`'null'` → NullGraphProvider with all-false caps and `query()→null` | config stubs |
| 6 | unit | runtimeConfig new keys | defaults present (`embedding.provider:'hashed'`, `graph.store:'json'`, `weights.vector:0.6`, …); invalid `graph.store:'bogus'` / `embedding.provider:'bogus'` / negative `dimensions` rejected with named error | loadRuntimeConfig fixture |
| 7 | regression | shipped template parity | `templates/ukit/storage/config.json` contains same `codeIntel` keys; parity test green | template file |

## Test Files

- `tests/core/graphStore.test.js` — cases 1-5
- `tests/core/runtimeConfig.test.js` — case 6
- `tests/consistency/runtimeConfigParity.test.js` — case 7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/graphStore.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No SQLite, no new deps; SCIP/PDG/LSP remain contract-only null providers.
- [ ] `codegraph.json` is a `.cache/index/` artifact (schema-guarded, atomic write via `fileOps.writeJson`).
- [ ] All SPEC §10 config keys land with validation; shipped template mirrors defaults.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-220 (`src/index/paths.js` owner in wave 0 — this task adds the `codegraph` key in wave 1).
- Soft: TASK-218/219/221 (config keys describe their lanes; lanes already read defensively).

## Interfaces

- Consumes: `INDEX_ARTIFACTS` + `getArtifactPath` (`src/index/paths.js`), `createEdge` (`providers.js`), `writeJson`/`readJsonIfExists` (`src/core/fileOps.js`), `loadRuntimeConfig` (`src/core/runtimeConfig.js`); optional `cochange.json` artifact shape from TASK-220.
- Produces: GraphProvider contract `{ name, capabilities()→{nodes,edges,queries}, nodes()→[{id,kind,path?}], edgesFrom(id)→edge[], query(q)→edge[]|null }`; `createGraphProvider({ projectRoot?, config? })`; `buildGraphArtifact(projectRoot) → artifact|null`; config schema `codeIntel.embedding|analogy|cochange|summaries|graph` + `retriever.weights.vector`.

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

- EXECUTOR_TOOL: claude-code / EXECUTOR_MODEL: claude-sonnet-4-6 / EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT:
  ```
  FAIL tests/core/graphStore.test.js [ module resolution — src/core/codeintel/graph.js does not exist ]
  FAIL tests/core/runtimeConfig.test.js > codeIntel C30 config batch > ships embedding/analogy/cochange/summaries/graph defaults + weights.vector
  FAIL tests/core/runtimeConfig.test.js > codeIntel C30 config batch > rejects bogus graph.store and embedding.provider
  FAIL tests/core/runtimeConfig.test.js > codeIntel C30 config batch > rejects non-positive/non-integer embedding.dimensions and >4096
  FAIL tests/core/runtimeConfig.test.js > codeIntel C30 config batch > rejects malformed analogy/cochange/summaries fields
  FAIL tests/core/runtimeConfig.test.js > codeIntel C30 config batch > surfaces C30 errors via inspectRuntimeConfig
  FAIL tests/consistency/runtimeConfigParity.test.js > every codeIntel key ... exists in the shipped template
     AssertionError: expected undefined to deeply equal { provider: 'hashed', dimensions: 256 }
  Test Files 3 failed (3) | Tests 7 failed | 23 passed (30)
  ```
- GREEN_OUTPUT: after implementation — `Test Files 6 passed (6) | Tests 54 passed (54)` for the spec's
  verification command set (graphStore + runtimeConfig + runtimeConfigParity + CompactDefault +
  MergeSafety + Version). Extended regression net (cochange/impact/retrieverRrf/analogy/codeintel/
  vectorProvider/contextPacket + templateParity/configDocsSync): 110+26 all green.

### Files changed (worktree `.worktrees/task-222`, branch `handoff/task-222`, commit `d12fbbf`)

- `src/core/codeintel/graph.js` — NEW: `GRAPH_SCHEMA_VERSION=1`, `JsonGraphStore`
  (schema-guarded lazy load of `codegraph.json`; `nodes()`/`edgesFrom(id)`/`query(q)`,
  never throws), `NullGraphProvider` (all-false caps), `buildGraphArtifact`
  (merges imports.json+calls.json+cochange.json → deduped file/symbol nodes +
  createEdge-shaped edges; atomic write via `fileOps.writeJson`; null when no
  sources), `createGraphProvider` (`json`/unset→JsonGraphStore; scip/pdg/lsp/null
  →NullGraphProvider; unknown→NullGraphProvider('null')).
- `src/index/paths.js` — added `codegraph: 'codegraph.json'` to `INDEX_ARTIFACTS`.
- `src/core/runtimeConfig.js` — defaults + validation for
  `codeIntel.embedding{provider∈hashed|auto|null, dimensions:positive int ≤4096}`,
  `analogy{enabled,limit}`, `cochange{enabled,maxCommits,minCount,timeoutMs}`,
  `summaries{enabled,maxItems}`, `graph{enabled,store∈json|scip|pdg|lsp|null}`;
  `retriever.weights.vector` added to defaults (0.6) and validation lane list.
- `templates/ukit/storage/config.json` — mirrors the same `codeIntel.*` keys.
- `tests/core/graphStore.test.js` — NEW, cases 1-5.
- `tests/core/runtimeConfig.test.js` — case 6 + weights.vector coverage;
  updated the TASK-206 weights assertion to include `vector:0.6`.
- `tests/consistency/runtimeConfigParity.test.js` — case 7: shipped-template
  leaf parity over the whole `codeIntel` subtree + C30 spot checks.

### Deviations / notes

- Symbol node ids use `symbol:<name>` (spec fixes `kind:'file'|'symbol'`; id
  format was unspecified). Co-change pairs emit bidirectional edges with
  `confidence=min(1,count/10)` — confidence scaling unspecified in SPEC §9.
- `createGraphProvider` maps unknown `graph.store` values to `NullGraphProvider`
  (defensive; `validateRuntimeConfig` already rejects them).
- Worktree env: `node_modules` created via per-entry symlinks per task brief;
  gitignored live mirrors (`.ukit/storage/config.json`, `.claude/hooks`,
  `.claude/ukit`, root CLAUDE.md/AGENTS.md) copied from main repo so
  worktree-dependent consistency tests run green — these are not committed.
- No new deps, no SQLite; SCIP/PDG/LSP remain contract-only null providers.
