# SPEC — C27: Code Intelligence Plane — P1 depth (CI-201..206)

Goal: deepen the Code Intelligence Plane shipped in C26 — real (dep-light) semantic lane, RRF hybrid rerank, multi-hop impact graph, incremental freshness with per-branch snapshots, post-edit invalidation, diagnostics-driven `next_actions`. Zero new runtime deps; LSP/tree-sitter stays contract-only per C26 locked decision 3.

## 0. Locked decisions (carried from C26, re-confirmed 2026-09-19)

1. No new runtime dependencies — every new capability is dep-light or optional-`import()` with graceful degrade.
2. Contract-only for LSP/tree-sitter — CI-201 implements the C26 `SemanticProvider` contract against an *optionally present* `typescript` package; it must never require it.
3. License rule stands — no GitNexus/Serena code copying.
4. Freshness identity stays `HEAD + overlay + config` (extended, not replaced); non-git overlay still uses **live** `fs.stat` mtimes, never stored `files.json` mtimes.

## 1. Module layout (all paths relative to repo root)

| File | Purpose | Status |
|---|---|---|
| `src/core/codeintel/semanticProvider.js` | `TypeScriptSemanticProvider` — dynamic `import('typescript')` via injectable loader; degrade to `resolve()→null` / `available()→false` when absent. Implements existing SemanticProvider contract (§2). | NEW |
| `src/core/codeintel/retriever.js` | Lane results become ranked lists; RRF merge (k=60) across exact + symbol + BM25 + semantic lanes; `merge:'concat'` escape hatch preserves C26 order (§3). | MODIFIED |
| `src/core/codeintel/impact.js` | BFS impact/trace over `imports.json` + `calls.json` edges, depth 1..`maxDepth`, ranked impacted set + edge provenance (§4). | NEW |
| `src/core/codeintel/freshness.js` | Incremental overlay (stat only dirty/diffed paths, reuse stored `overlayEntries`); per-branch snapshot `freshness-<branch>.json` (§5). | MODIFIED |
| `src/core/codeintel/invalidation.js` | `notifyEdit`/`readDirty`/`drainDirty` over `.cache/index/dirty.json` — atomic, merge-safe, saturating (§6). | NEW |
| `src/core/codeintel/diagnostics.js` | Cheap post-edit checks: `node --check` for `.js/.mjs/.cjs`, `JSON.parse` for `.json`; normalized diagnostics list (§7). | NEW |
| `src/core/codeintel/compiler.js` | Consume dirty set (non-destructive `readDirty`) + diagnostics → object `next_actions`; `depth` option forwarded to `impactSet` in impact mode (§8). | MODIFIED |
| `src/core/codeintel/packet.js` | `packetToText` renders object-form `next_actions` entries (§8). | MODIFIED |
| `src/cli/commands/code.js` | `ukit code impact --depth N`; `ukit code context --diagnostics`; help text (§9). | MODIFIED |
| `src/core/runtimeConfig.js` | Additive `codeIntel.*` defaults + validation for all new keys (§10). Owned solely by TASK-206 — all earlier tasks read config defensively with in-code defaults. | MODIFIED |
| `templates/ukit/storage/config.json` | Ship new `codeIntel.*` keys (§10). TASK-206 only. | MODIFIED |

`providers.js`, `router.js`, `manifest.js` are **not touched** this cycle.

## 2. Semantic provider (`src/core/codeintel/semanticProvider.js`) — CI-201

Implements the **existing** SemanticProvider contract from `providers.js` — no `references()`/`definition()` methods; the contract surface is `capabilities()` + `resolve(symbol, ctx)`:

```js
export class TypeScriptSemanticProvider {
  name = 'typescript-semantic';
  constructor({ projectRoot, loader } = {})
    // loader: injectable async () => tsModule; default = () => import('typescript')
  async available()           // → boolean; probes loader once, caches result
  capabilities()              // → { defs, refs, types } — reflects last probe;
                              //   {defs:false,refs:false,types:false} after failed probe
  async resolve(symbol, ctx)  // ctx = { file?, mode?: 'definition'|'references'|'both',
                              //         limit?: number (default 50), snapshot? }
                              // → edge[] (createEdge shape) | null when unavailable
}
export function createSemanticProvider({ projectRoot?, config?, loader? } = {})
// → TypeScriptSemanticProvider when config.codeIntel.providers.semantic === 'typescript'
//   (or 'auto' + typescript resolves), else the existing NullSemanticProvider
//   imported from providers.js — no duplicate null class.
```

Behavior rules:

- `loader` failure (module absent, throw, timeout) → `available()===false`, `resolve()→null`, `capabilities()` reports all-false. Never throws.
- When available: `resolve` uses `ts.createLanguageService` over host `.ts/.tsx/.js` files (bounded file set from ctx or index `files.json`); edges carry `provider:'typescript-semantic'`, `kind:'def'|'ref'`, `confidence:1`, `evidence:'typescript-ls'`, `snapshot` from ctx.
- Zero new deps: `typescript` is resolved only via dynamic `import()`; tests inject `loader` stubs — the real package is never required in repo tests.
- Registration stays optional: callers use `createSemanticProvider` (or pre-register via existing `registerProvider`, which already detects the semantic shape). `providers.js` itself is unchanged.

## 3. RRF hybrid rerank (`src/core/codeintel/retriever.js`) — CI-202

C26 retriever runs lanes sequentially into one anchor list. C27 refactor: each lane produces a **ranked list of file paths**, then merges.

```js
retrieve(projectRoot, query, { mode?, limit?, snapshot?, merge?, weights? } = {})
// merge: 'rrf' (default) | 'concat'   — concat = exact C26 ordering (escape hatch
//   for determinism-sensitive tests)
// weights: per-lane override map; else config.codeIntel.retriever.weights
```

RRF: `score(file) = Σ_lane weight_lane / (k + rank_lane(file))`, `k` = `codeIntel.retriever.rrfK` (default 60). Ties → `filePath.localeCompare`. Lanes: `exact`, `symbol`, `bm25`, `semantic` (semantic lane calls `createSemanticProvider`/registered provider; absent → skipped with `omitted` reason, never fatal). Lane order is deterministic; a lane with no results contributes nothing.

Config reads are defensive (`config?.codeIntel?.retriever?.weights?.exact ?? 1.0`); runtimeConfig defaults land in TASK-206.

## 4. Impact/trace engine (`src/core/codeintel/impact.js`) — CI-203

```js
export async function impactSet(projectRoot, seeds, {
  depth = 2,                            // clamped to [1, maxDepth]
  direction = 'dependents',             // 'dependents' | 'dependencies' | 'both'
  maxDepth = 4,                         // hard cap (config codeIntel.impact.maxDepth)
  maxNodes = 200,                       // config codeIntel.impact.maxNodes
} = {})
// → { nodes: [{ file, hop, via: edge[] }],
//     edges: [{ from, to, kind:'import'|'call', symbol? }],
//     truncated: boolean,
//     omitted: [{ what, why }] }        // e.g. {what:'impact', why:'index-missing'}
```

- `seeds`: array of relPaths and/or symbol names. File seeds match `imports.json` endpoints; symbol seeds match `calls.json` `symbol` fields (their `filePath` becomes the node).
- Edge sources: `imports.json` items `{from,to,kind}` (relative specifiers resolved against the `files.json` set — **impact.js carries its own copy** of the specifier resolver; do NOT import it from `retriever.js`, which is a same-wave file) and `calls.json` items `{filePath, symbol, calls[]}` (`kind:'call'` edges emitted only for `direction:'dependencies'|'both'` — intra-file call graph).
- `dependents` = reverse BFS (who imports/calls the seed); `dependencies` = forward BFS; `both` = union, `hop` signed per side.
- Cycle-safe: visited set on `(file, direction-side)`; each node reported once at its smallest hop.
- `truncated:true` when `maxNodes` or `maxDepth` clamping drops reachable nodes.
- Never throws; missing artifacts → empty result + `omitted` reason.

## 5. Incremental overlay + per-branch snapshot (`src/core/codeintel/freshness.js`) — CI-204

```js
export function getBranchKey(rootDir)          // → sanitized branch |
                                               //   'detached-<head8>' | 'nogit'
export function getSnapshotPath(rootDir, { branch } = {})
                                               // branch given → freshness-<branch>.json;
                                               // omitted → current-branch key (new default)
export async function computeIdentity(rootDir, { incremental = true } = {})
export async function computeOverlayHash(rootDir, headSha, { incremental, snapshot } = {})
```

- Snapshot file gains `branch` and `overlayEntries: { relPath: "mtime:size" }` — the per-path entries behind `overlayHash`, enabling reuse.
- **Incremental path**: stat only paths in `dirty.json` ∪ git-porcelain-changed ∪ manifest added/removed; reuse `snapshot.overlayEntries` for the rest. Git mode: porcelain output is already the diff — dirty.json is unioned in defensively.
- **Non-git invariant (C26, preserved)**: without a `dirty.json` file the non-git path still stats every manifest-covered path live — incremental reuse is allowed only when dirty-set tracking is active, since only then are unchanged paths *proven* unchanged. Stored `files.json` mtimeMs is never trusted for identity either way.
- `readSnapshot(rootDir)` resolves the current branch's file first, then legacy `freshness.json` (read-compat for C26 snapshots — they just lack `overlayEntries`, forcing one full pass).
- `writeSnapshot` writes to the current branch's file. Branch sanitize: `[^A-Za-z0-9._-]` → `-`.
- All existing exports keep signatures (`computeIdentity` opts param is additive).

## 6. Post-edit invalidation (`src/core/codeintel/invalidation.js`) — CI-205

```js
export function getDirtyPath(projectRoot)                 // → .cache/index/dirty.json
export async function notifyEdit(projectRoot, relPaths)   // → { dirty: string[] }
export async function readDirty(projectRoot)              // → string[] (non-destructive)
export async function drainDirty(projectRoot)             // → string[], clears file
```

- `dirty.json` shape: `{ schemaVersion, paths: string[], saturated: boolean, updatedAt }`. Writes are atomic (tmp+rename, reuse `fileOps.writeJson` pattern); notify merges via set-union, deduped, sorted.
- Saturation cap 5000 paths → `saturated:true`; consumers treat saturated as full-invalidation (freshness falls back to full live scan).
- `notifyEdit` is the **shared contract** for CI-204 (same wave): freshness reads `dirty.json` directly by path — tasks must not import each other's modules.
- `drainDirty` is for the index-refresh path (L1 repair); the compiler uses `readDirty` non-destructively so draining is the refresh lane's job, not the query lane's.
- Missing/corrupt file → `[]`, never throws. Path normalization: strip leading `./`, reject absolute paths and `..` escapes.

## 7. Post-edit diagnostics (`src/core/codeintel/diagnostics.js`) — CI-206

```js
export async function runDiagnostics(projectRoot, relPaths, {
  timeoutMs = 8000,      // per-file spawn cap (config codeIntel.diagnostics.timeoutMs)
  maxFiles = 50,
} = {})
// → [{ file, severity: 'error'|'warning', message, line?, source: 'syntax'|'json' }]
```

- `.js/.mjs/.cjs` → `node --check` via `spawnSync` (timeout enforced, stderr first line → `message`, `line` parsed when present).
- `.json` → `JSON.parse` of file contents; parse error → `source:'json'`.
- Other extensions → skipped silently. Missing file → skipped. Spawn failure/timeout → single `severity:'warning'` entry, never throws.
- Output capped at `maxFiles` inputs and 50 diagnostics total, deterministic order (input order preserved).

## 8. Compiler + packet changes (`compiler.js`, `packet.js`) — CI-206

```js
compileContext(projectRoot, task, {
  mode?, budget?, depth?, read?, filesHinted?,
  diagnostics?,          // bool; default config.codeIntel.diagnostics.enabled
  depth,                 // impact-mode hop depth; default config.codeIntel.impact.defaultDepth
})
```

- `mode:'impact'`: when `depth > 1`, relations come from `impactSet(rootDir, anchorPaths, {depth, direction:'dependents'})` mapped to `createEdge` shape; `depth===1` keeps the C26 inline 1-hop lane (backward-compat).
- After the packet is fitted, when `diagnostics` enabled: `readDirty` → non-empty adds `{kind:'stale', files:[...≤10], why:'dirty-since-index'}` to `next_actions`; `runDiagnostics(dirtyPaths)` adds `{kind:'diagnostic', file, message, severity}` entries (≤10). `next_actions` becomes a **mixed array** — existing string entries (e.g. the stale-snapshot refresh hint) stay strings.
- `packet.js`: `packetToText` renders object entries as `- [<kind>] <file(s)> — <message>`; `validatePacket` unchanged (still only requires `next_actions` to be an array).

## 9. CLI changes (`src/cli/commands/code.js`) — CI-206

```
ukit code impact <path|symbol> [--depth N] [--json]     # N clamped 1..maxDepth
ukit code context "<task>" [--diagnostics] [--mode m] [--budget n] [--json]
```

- `--depth` parses via existing `parsePositiveInt`; forwarded as `compileContext` `depth`. Impact without `--depth` behaves as today (routed depth).
- `--diagnostics` forces `diagnostics:true`; absence uses config default.
- Help text updated; no existing flag signatures change.

## 10. Config additions (additive only — all in TASK-206)

```jsonc
"codeIntel": {
  "retriever": { "merge": "rrf", "rrfK": 60,
                 "weights": { "exact": 1.0, "symbol": 1.2, "bm25": 0.8, "semantic": 1.0 } },
  "impact": { "defaultDepth": 2, "maxDepth": 4, "maxNodes": 200 },
  "diagnostics": { "enabled": true, "timeoutMs": 8000 },
  "freshness": { "incremental": true },
  "providers": { "semantic": "typescript" }   // 'null' stays valid; 'auto' = probe
}
```

Validation in `inspectRuntimeConfig`: `merge` ∈ `rrf|concat`, `rrfK`/depths/`maxNodes`/`timeoutMs` positive numbers, `weights.*` numbers, booleans boolean — same `push*Error` pattern. Missing keys → in-code defaults (all earlier-wave code must work with zero config). `templates/ukit/storage/config.json` gets the same block.

## 11. Wave / file-conflict map

- **Wave 0**: TASK-201 (`semanticProvider.js`), TASK-204 (`freshness.js`), TASK-205 (`invalidation.js`) — disjoint files; 204↔205 share only the `dirty.json` on-disk contract (§6).
- **Wave 1**: TASK-202 (`retriever.js`), TASK-203 (`impact.js`) — disjoint; impact.js does not import retriever.
- **Wave 2**: TASK-206 (`diagnostics.js`, `compiler.js`, `packet.js`, `code.js`, `runtimeConfig.js`, template config) — sole owner of every listed file; depends on 202/203/205.

## 12. Invariants preserved (must not regress)

- Never-throw rule: every new module degrades to empty/null + `omitted` reason, matching C26 packet/retriever/freshness semantics.
- Non-git freshness identity uses live `fs.stat` — never stored manifest mtimes (C26 R4.5 fix).
- Packet stays `validatePacket`-clean; `next_actions` mixing strings+objects is contract-legal (array only is required).
- `merge:'concat'` reproduces C26 anchor ordering bit-for-bit.
- `providers.js` registry semantics unchanged — semantic detection via `resolve`+`capabilities` shape still works.

## 13. Non-goals (stay queued)

- Embeddings/vector lane (CI-301), analogy fingerprints (CI-302), co-change mining (CI-303), file/symbol summaries (CI-304), SCIP/PDG (CI-305).
- Real LSP server process, tree-sitter binaries, any new `dependencies` entry.
- A packet cache (none exists — `notifyEdit` invalidates indirectly via freshness staleness; an explicit cache seam is deferred).

## 14. Test strategy

Per-task TDD files under `tests/core/` + regression targets from `.cache/index/tests-map.json`; wave-boundary full `yarn test` is the regression net. `typescript` is NOT installed — semantic tests cover the degrade path and inject `loader` stubs for the happy path. Non-git fixtures use tmp dirs; git fixtures use `git init` + commit (existing freshness.test.js pattern).

## 15. Failure-mode / degrade matrix

| Condition | Behavior |
|---|---|
| `typescript` absent | `available()→false`, `resolve()→null`, semantic lane `omitted` |
| `dirty.json` corrupt/missing | `[]`; non-git freshness → full live scan |
| `dirty.json` saturated | freshness → full live scan; stale action reports `saturated` |
| `imports.json`/`calls.json` missing | `impactSet` empty + `omitted:'index-missing'` |
| `node --check` timeout | warning diagnostic, continue other files |
| Branch detached / no git | `freshness-detached-<sha8>.json` / `freshness-nogit.json` |
| `depth` > maxDepth | clamped, `truncated:true` when nodes dropped |
