# TASK-222 — Graph contract + JSON store + C30 config batch (CI-305)

- Status: `ready`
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
