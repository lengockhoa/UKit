# SPEC — C30: Code Intelligence Plane — scale slice (CI-301..305)

Goal: execute the last queued group from `docs/AI_HANDOFF/INDEX.md` — a dep-free
embeddings/vector lane, a real analogy lane over procedural fingerprints,
git co-change mining, deterministic file/symbol summaries (L3 detail), and the
multi-repo/graph contract with a JSON store. Zero new runtime deps.

## 0. Locked decisions (carried from C26/C27, re-confirmed 2026-09-19)

1. **No new runtime dependencies** — the embedding lane is a dep-free hashing
   vectorizer (feature hashing + cosine); real embeddings plug in later through
   an injectable `loader` (dynamic `import()`, graceful degrade) exactly like
   `semanticProvider.js` — never a required dep.
2. **LSP/tree-sitter/SCIP/PDG stay contract-only** — CI-305 ships the
   `GraphProvider` contract + a JSON-file store over existing index artifacts;
   `scip`/`pdg`/`lsp` store settings resolve to a null provider, not an impl.
3. License rule stands — no GitNexus/Serena code copying.
4. SQLite decision revisited → **rejected for C30**: a single JSON artifact
   (`codegraph.json`) matches the existing `.cache/index/` artifact pattern,
   `fileOps.writeJson` atomic writes, and schema-version guards. Revisit only if
   a measured benchmark shows JSON load dominating (`scripts/bench/`).
5. Co-change mining uses the established `spawnSync('git', …, {timeout})`
   pattern from `freshness.js:runGit` — never throws, `nogit` degrades.

## 1. Module layout (all paths relative to repo root)

| File | Purpose | Status |
|---|---|---|
| `src/core/codeintel/vectorProvider.js` | `hashVectorize`, `cosineSimilarity`, `HashedEmbeddingProvider`, `NullEmbeddingProvider`, `createEmbeddingProvider` (§2). | NEW |
| `src/core/codeintel/retriever.js` | Fifth lane `vector` in `LANE_ORDER` between `bm25` and `semantic`; weight default 0.6 (§3). | MODIFIED |
| `src/core/codeintel/analogy.js` | `fingerprintText`/`fingerprintFile`/`fingerprintRecord`, `findAnalogies` over memory `procedure` records + symbol fingerprints (§4). | NEW |
| `src/core/codeintel/compiler.js` | `analogy` mode → real lane (drop from `UNAVAILABLE_LANES`); `deep_flow` + `read`/depth≥3 → L3 `summary` evidence (§5, §8). | MODIFIED (two tasks, different waves) |
| `src/core/codeintel/cochange.js` | `mineCoChanges` (bounded `git log --name-only`), `readCoChanges`, `coChangeEdges` (§6). | NEW |
| `src/core/codeintel/impact.js` | Union `kind:'cochange'` edges into `impactSet` output when enabled (§6). | MODIFIED |
| `src/core/codeintel/summaries.js` | `summarizeFile`/`summarizeSymbol` — deterministic extractive summaries (§7). | NEW |
| `src/core/codeintel/graph.js` | `GraphProvider` contract, `JsonGraphStore`, `buildGraphArtifact`, `createGraphProvider`, `NullGraphProvider` (§9). | NEW |
| `src/core/codeintel/packet.js` | `packetToText` renders `evidence[].summary` when present (§8). | MODIFIED |
| `src/index/paths.js` | Add `cochange: 'cochange.json'` + `codegraph: 'codegraph.json'` to `INDEX_ARTIFACTS` (§6, §9 — two tasks, different waves). | MODIFIED |
| `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json` | Additive `codeIntel.*` defaults + validation for ALL C30 keys, single owner TASK-222 (§10). | MODIFIED |

`router.js`, `manifest.js`, `providers.js`, `freshness.js`, `invalidation.js`,
`diagnostics.js`, `src/cli/commands/code.js` are **not touched** this cycle —
the `analogy` route and `impact --depth` surface already exist.

## 2. Dep-free embedding lane (`vectorProvider.js`) — CI-301

```js
export function hashVectorize(text, { dimensions = 256 } = {})
// → number[] L2-normalized; feature hashing (FNV-1a 32-bit) over
//   word tokens + word-boundary trigrams; deterministic, dep-free.
export function cosineSimilarity(a, b) // → number in [-1, 1]; 0 on dim mismatch/empty
export class HashedEmbeddingProvider {
  name = 'hashed-vector';
  constructor({ projectRoot, dimensions } = {})
  async available()            // → true always (no deps to probe)
  capabilities()               // → { embeddings: true, similarity: true }
  async embed(text)            // → number[]
  async resolve(query, ctx)    // ctx { limit?=20, snapshot? }
                             // → edge[] createEdge shape, kind:'vector',
                             //   to '<file>:0', confidence = cosine score,
                             //   provider:'hashed-vector', evidence:'hash-vectorizer'
}
export class NullEmbeddingProvider { name='null'; resolve()→null; capabilities all-false }
export function createEmbeddingProvider({ projectRoot, config, loader } = {})
// config.codeIntel.embedding.provider:
//   'hashed' (default) → HashedEmbeddingProvider
//   'auto'   → loader() module exposing embed(); on ANY failure degrade to
//              HashedEmbeddingProvider (never throw, never require a dep)
//   'null'   → NullEmbeddingProvider
```

`resolve` corpus: `files.json` paths + `symbols.json` names, same doc text the
BM25 lane uses (`tokenize(filePath)` + symbol names) — no file reads, so the
lane is fast and index-bound. Empty index → `[]`; index missing → `null`.

## 3. Retriever vector lane (`retriever.js`) — CI-301

- `LANE_ORDER` becomes `['exact', 'symbol', 'bm25', 'vector', 'semantic']`;
  `DEFAULT_WEIGHTS.vector = 0.6`; `retrieverDefaults` reads
  `codeIntel.retriever.weights.vector` defensively (config key lands in TASK-222).
- `vectorLane(rootDir, normalizedQuery, config, fileSet, snapshot)`: mirrors
  `semanticLane` — provider from `createEmbeddingProvider`; absent/`null` →
  `{lane:null, why:'unavailable'}` into `omitted`; edges reduce to ranked file
  list deduped against `fileSet`.
- `merge:'concat'` ordering and RRF math unchanged; a skipped lane contributes
  nothing. Never throws.

## 4. Analogy lane (`analogy.js`) — CI-302

```js
export function fingerprintText(text)
// → string[] sorted-unique normalized features: lowercase [a-z0-9_$.-] tokens
//   length≥3 minus stopwords (reuse retrieval.js STOPWORDS approach — small
//   local list, do NOT import retrieval.js) + path-shape tokens (dir basename).
export function fingerprintRecord(record)   // → string[] | null (non-procedure → null)
export function fingerprintFile({ filePath, symbols }) // → string[]
export async function findAnalogies(projectRoot, query, { limit = 5 } = {})
// → { analogies: [{ kind:'procedure'|'code', ref, path?, score, matched: string[] }],
//     omitted: [{what,why}] }
```

- Procedure side: `loadV2Records(projectRoot, { type:'procedure' })` via
  `storeV2Loader.js` (lazy-imported inside try/catch — memory disabled/missing →
  lane degrades, never throws). `isRecordUsable` filter.
- Code side: `symbols.json` + `files.json` artifacts (schema-guarded read,
  same pattern as retriever `readArtifact`).
- Scoring: Jaccard over fingerprint sets; `score>0` rows only; `matched` lists
  the shared features (≤8). Ties → `ref` localeCompare. `limit` clamped ≥1.

## 5. Compiler analogy wiring (`compiler.js`) — CI-302

- `analogy` removed from `UNAVAILABLE_LANES`; when `mode==='analogy'`:
  `findAnalogies(rootDir, query, {limit: config.codeIntel.analogy.limit ?? 5})`.
  - `kind:'procedure'` → evidence `{level:'L2', source:'memory', why:'analogy: <ref> (score s)', path?}` + `packet.memory` entries `{id: ref, score}`.
  - `kind:'code'` → anchors `{path}` + evidence `{level:'L2', source:'index', why:'analogy …'}`.
  - Empty/`omitted` results → `packet.omitted.push({what:'analogy-lane', why})`.
- `deep_flow` stays in `UNAVAILABLE_LANES` this wave (removed by TASK-221).

## 6. Co-change mining (`cochange.js` + `impact.js` + `paths.js`) — CI-303

```js
export const COCHANGE_SCHEMA_VERSION = 1;
export async function mineCoChanges(projectRoot, { maxCommits = 500, timeoutMs = 5000 } = {})
// → artifact { schemaVersion, generatedAt, headSha,
//              pairs: [{a,b,count,lastSha}] sorted a|b asc,
//              fileCounts: {file: n}, truncated: bool } | null (non-git/git error)
// Writes getArtifactPath(root,'cochange') via fileOps.writeJson when non-null.
export async function readCoChanges(projectRoot) // → artifact | null (schema-guarded)
export async function coChangeEdges(projectRoot, seeds, { minCount = 2 } = {})
// → edge[] {from:seed,to:peer,kind:'cochange',confidence:min(1,count/10),
//            provider:'git-cochange',evidence:'cochange.json',snapshot:headSha}
```

- Mining: `spawnSync('git', ['log','--name-only','--format=sha:%H','-n',maxCommits])`
  with the freshness `runGit` discipline (timeout, maxBuffer, null on failure).
  Per-commit file sets >50 files are skipped (merge/squash noise). Pair counts
  accumulate on sorted `a|b` keys.
- `paths.js`: `INDEX_ARTIFACTS` gains `cochange: 'cochange.json'`.
- `impact.js`: when `config.codeIntel.cochange.enabled !== false` (in-code
  default true until TASK-222) and direction is `dependents`/`both`, seeds'
  co-change neighbors (count ≥ minCount, config `minCount ?? 2`) are appended to
  `edges` and their peers to `nodes` at `hop:0` labelled `via:[]` — reported as
  context, not as graph hops. Artifact missing → `omitted:{what:'cochange-lane',
  why:'index-missing'}`; never fatal.

## 7. Summaries (`summaries.js`) — CI-304

```js
export async function summarizeFile(rootDir, relPath, { maxSymbols = 8, maxChars = 240 } = {})
// → { path, summary, symbolCount, bytes } | null
// Extractive, deterministic: leading docblock/JSDoc first sentence +
//   top exported symbol names (from symbols.json via IndexFileSyntaxProvider)
//   + import-specifier dirnames (≤3). Truncated at maxChars on word boundary.
export async function summarizeSymbol(rootDir, relPath, symbolName, { maxChars = 160 } = {})
// → { path, symbol, summary } | null — docblock above decl + signature line.
```

No model calls, no deps; file read bounded (first 200 lines).

## 8. Compiler L3 + packet (`compiler.js`, `packet.js`) — CI-304

- `deep_flow` removed from `UNAVAILABLE_LANES`; DEPTH_LEVEL `deep_flow:'L3'`,
  `analogy:'L3'` (L3 = new depth tier: L2 + `summary` field on evidence).
- When `level==='L3'` and `config.codeIntel.summaries.enabled !== false`:
  attach `item.summary = (await summarizeFile(rootDir, item.path))?.summary`
  to the top `codeIntel.summaries.maxItems ?? 5` evidence items that have a path.
- `packet.js`: `packetToText` prints `  summary: <e.summary>` under evidence
  lines that carry it. `validateEvidenceItem` unchanged (summary optional).
- `addEvidence` already spreads the item — no shape change needed.

## 9. Graph contract + JSON store (`graph.js` + `paths.js`) — CI-305

```js
export const GRAPH_SCHEMA_VERSION = 1;
// GraphProvider contract (SCIP/PDG seam, contract-only per locked decision 2):
//   .name → string
//   .capabilities() → { nodes:bool, edges:bool, queries:bool }
//   .nodes()      → Promise<[{ id, kind:'file'|'symbol', path? }]>
//   .edgesFrom(id)→ Promise<edge[]>   (createEdge shape)
//   .query(q)     → Promise<edge[] | null>
export class JsonGraphStore { /* implements contract over codegraph.json */ }
export class NullGraphProvider { name='null'; all-false caps; query()→null }
export async function buildGraphArtifact(projectRoot)
// merges imports.json + calls.json (+ cochange.json if present) into
// codegraph.json { schemaVersion, generatedAt, nodes:[{id,kind,path?}], edges }
export function createGraphProvider({ projectRoot, config } = {})
// codeIntel.graph.store: 'json' (default) → JsonGraphStore;
//   'scip'|'pdg'|'lsp' → NullGraphProvider (contract-only); 'null' → Null
```

- `paths.js`: `INDEX_ARTIFACTS` gains `codegraph: 'codegraph.json'`.
- No retriever/compiler wiring this cycle — the store is the seam; consumers
  come later. `ukit code` CLI untouched.

## 10. Config additions (additive only — all in TASK-222)

```jsonc
codeIntel.embedding:  { provider: 'hashed', dimensions: 256 }
codeIntel.retriever.weights.vector: 0.6
codeIntel.analogy:    { enabled: true, limit: 5 }
codeIntel.cochange:   { enabled: true, maxCommits: 500, minCount: 2, timeoutMs: 5000 }
codeIntel.summaries:  { enabled: true, maxItems: 5 }
codeIntel.graph:      { enabled: true, store: 'json' }
```

`runtimeConfig.js` validation: `embedding.provider ∈ hashed|auto|null`,
`dimensions` positive int ≤4096, `graph.store ∈ json|scip|pdg|lsp|null`,
booleans/positive numbers per existing helpers. `templates/ukit/storage/config.json`
ships the same keys. All earlier tasks read config defensively with in-code
defaults so waves are green independently.

## 11. Wave / file-conflict map

- Wave 0: TASK-218 (`vectorProvider.js`, `retriever.js`, `tests/core/vectorProvider.test.js`, `tests/core/retrieverRrf.test.js`); TASK-219 (`analogy.js`, `compiler.js`, `tests/core/analogy.test.js`, `tests/core/codeintel.test.js`); TASK-220 (`cochange.js`, `impact.js`, `src/index/paths.js`, `tests/core/cochange.test.js`, `tests/core/impact.test.js`) — disjoint.
- Wave 1: TASK-221 (`summaries.js`, `compiler.js`, `packet.js`, `tests/core/summaries.test.js`, `tests/core/codeintel.test.js`, `tests/core/contextPacket.test.js`); TASK-222 (`graph.js`, `src/index/paths.js`, `runtimeConfig.js`, `templates/ukit/storage/config.json`, `tests/core/graphStore.test.js`, `tests/core/runtimeConfig.test.js`, `tests/consistency/runtimeConfigParity.test.js`) — disjoint.
- Sequential deps: 221 after 219 (`compiler.js`); 222 after 220 (`paths.js`) and logically last (config batch for lanes).

## 12. Invariants preserved (must not regress)

- `retrieve`/`compileContext`/`impactSet` never throw; missing artifacts → `omitted` reasons, never fabricated anchors.
- `merge:'concat'` preserves exact C26/C27 ordering for existing lanes.
- Packet validation: every emitted packet stays `validatePacket`-clean.
- No new `dependencies` in `package.json`; `typescript`/embeddings only via injectable loader.
- Evidence `source` stays within `index|file|git|memory` enum; co-change edges use `kind:'cochange'` (relation kinds are free-form).

## 13. Non-goals (stay out)

- No real embedding model, no ONNX/tokenizer deps, no network calls.
- No SCIP/PDG/LSP implementation — contract + null provider only.
- No SQLite; no new CLI subcommands; no changes to `router.js` mode rules.
- No memory-write path (analogy lane is read-only over records).

## 14. Test strategy

Per-task TDD (see PLAN §4 + task files). Bench: `scripts/bench/runGold.mjs`
scorecard stays the baseline gate — gold corpus may gain analogy-mode cases in
TASK-219's test file, not the corpus (corpus change is out of scope).
Wave-boundary full `yarn test` is the regression net.

## 15. Failure-mode / degrade matrix

| Lane | Failure | Behavior |
|---|---|---|
| vector | no index | `{lane:null, why:'unavailable'}` → omitted |
| vector | loader throw on 'auto' | degrade to HashedEmbeddingProvider |
| analogy | memoryV2 disabled/empty | `omitted:{what:'analogy-lane',why:'memory-unavailable'}` |
| analogy | no procedure records, symbols only | code analogies still returned |
| cochange | non-git repo | `mineCoChanges→null`; impactSet omits lane |
| cochange | artifact missing | `omitted:{what:'cochange-lane',why:'index-missing'}` |
| summaries | unreadable file / no symbols | `summarizeFile→null`; evidence keeps L2 text |
| graph | store='scip'/'pdg'/'lsp' | NullGraphProvider, caps all-false |
