import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

import { withFileLock } from '../fileOps.js';
import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION, normalizeRelative } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createEdge, getSemanticProvider } from './providers.js';
import { createSemanticProvider } from './semanticProvider.js';
import { createEmbeddingProvider } from './vectorProvider.js';

// Hybrid Retriever (SPEC §3): each lane produces a ranked list of file paths,
// then lanes merge via Reciprocal Rank Fusion (k=60, per-lane weights from
// codeIntel.retriever.weights). merge:'concat' preserves the exact C26
// sequential ordering as an escape hatch. A missing/failing lane is skipped
// and the reason lands in `omitted` — never fatal, never fabricated anchors.
// C92-F-04: `fileSet` is the path allow-list built from files.json, and every
// lane applies the same rule — a path is accepted iff fileSet.has(path). An
// UNREADABLE files.json (missing or schema-mismatched) makes the gate
// unavailable: retrieve() refuses and names the artifact in `omitted` instead
// of treating an empty allow-list as "allow everything" (fail closed, not
// fail open). A readable-but-empty files.json is a genuinely empty universe —
// also closed — which is distinguishable via the `omitted` entries.

const DEFAULT_LIMIT = 20;
const DEFAULT_BM25 = { k1: 1.2, b: 0.75 };
const DEFAULT_RRF_K = 60;
const DEFAULT_WEIGHTS = { exact: 1.0, symbol: 1.2, bm25: 0.8, vector: 0.6, semantic: 1.0 };
const LANE_ORDER = ['exact', 'symbol', 'bm25', 'vector', 'semantic'];

async function readArtifact(rootDir, name) {
  try {
    const raw = await fs.readFile(getArtifactPath(rootDir, name), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.schemaVersion !== undefined && parsed.schemaVersion !== INDEX_SCHEMA_VERSION) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function tokenize(text) {
  return String(text ?? '')
    .split(/[^A-Za-z0-9_$]+/)
    .map((t) => t.toLowerCase())
    .filter(Boolean);
}

function retrieverDefaults(config) {
  const retriever = config?.codeIntel?.retriever;
  const configWeights = retriever?.weights;
  const weight = (lane) => (
    typeof configWeights?.[lane] === 'number' ? configWeights[lane] : DEFAULT_WEIGHTS[lane]
  );
  return {
    limit: typeof retriever?.limit === 'number' ? retriever.limit : DEFAULT_LIMIT,
    merge: retriever?.merge === 'concat' ? 'concat' : 'rrf',
    rrfK: typeof retriever?.rrfK === 'number' && retriever.rrfK > 0 ? retriever.rrfK : DEFAULT_RRF_K,
    bm25: {
      k1: typeof retriever?.bm25?.k1 === 'number' ? retriever.bm25.k1 : DEFAULT_BM25.k1,
      b: typeof retriever?.bm25?.b === 'number' ? retriever.bm25.b : DEFAULT_BM25.b,
    },
    weights: {
      exact: weight('exact'),
      symbol: weight('symbol'),
      bm25: weight('bm25'),
      vector: weight('vector'),
      semantic: weight('semantic'),
    },
  };
}

function bm25Score(queryTokens, docTokens, avgDocLen, { k1, b }) {
  if (docTokens.length === 0) return 0;
  const freq = new Map();
  for (const t of docTokens) freq.set(t, (freq.get(t) ?? 0) + 1);
  let score = 0;
  const lenNorm = 1 - b + (b * docTokens.length) / (avgDocLen || 1);
  for (const qt of queryTokens) {
    const f = freq.get(qt) ?? 0;
    if (f === 0) continue;
    score += ((f * (k1 + 1)) / (f + k1 * lenNorm));
  }
  return score;
}

function resolveRelativeSpecifier(fromFile, specifier, fileSet) {
  const candidates = [];
  if (specifier.startsWith('.')) {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
    candidates.push(base, `${base}.js`, `${base}.ts`, `${base}.mjs`, `${base}.jsx`, `${base}.tsx`, `${base}/index.js`, `${base}/index.ts`);
  } else {
    candidates.push(specifier);
  }
  for (const candidate of candidates) {
    if (fileSet.has(candidate)) return candidate;
  }
  return null;
}

function makeEvidence({ path: filePath, why, excerpt }) {
  const item = { level: 'L1', source: 'index', why };
  if (filePath) item.path = filePath;
  if (excerpt) item.excerpt = excerpt;
  return item;
}

// Lane helpers produce ranked, deduped lists of { path, why, extra }.
const laneEntry = (filePath, why, extra = {}) => ({ path: filePath, why, extra });

function exactLane(fileItems, normalizedQuery, queryBase) {
  const lane = [];
  const seen = new Set();
  for (const item of fileItems) {
    if (!item?.filePath || seen.has(item.filePath)) continue;
    const base = path.posix.basename(item.filePath).toLowerCase();
    if (item.filePath === normalizedQuery || base === queryBase || base === normalizedQuery.toLowerCase()) {
      seen.add(item.filePath);
      lane.push(laneEntry(item.filePath, `exact-path match for "${normalizedQuery}"`));
    }
  }
  return lane;
}

function symbolLane(symbolItems, normalizedQuery, fileSet) {
  const lane = [];
  const seen = new Set();
  for (const sym of symbolItems) {
    if (!sym?.name || !sym?.filePath || seen.has(sym.filePath)) continue;
    if (sym.name === normalizedQuery || sym.name.toLowerCase() === normalizedQuery.toLowerCase()) {
      if (fileSet.has(sym.filePath)) {
        seen.add(sym.filePath);
        lane.push(laneEntry(
          sym.filePath,
          `symbol "${sym.name}" defined here`,
          { symbol: sym.name, line: sym.line },
        ));
      }
    }
  }
  return lane;
}

function bm25Lane(fileItems, symbolItems, queryTokens, bm25, fileSet) {
  if (queryTokens.length === 0) return null;
  const docs = new Map();
  for (const item of fileItems) {
    if (!item?.filePath) continue;
    docs.set(item.filePath, tokenize(item.filePath));
  }
  for (const sym of symbolItems) {
    // C92-F-04: symbol rows for paths outside the files.json universe must
    // not create emit-table docs — the gate is fileSet.has(path) for all lanes.
    if (!sym?.filePath || !fileSet.has(sym.filePath)) continue;
    const doc = docs.get(sym.filePath) ?? [];
    doc.push(...tokenize(sym.name));
    docs.set(sym.filePath, doc);
  }
  const avgLen = [...docs.values()].reduce((sum, d) => sum + d.length, 0) / (docs.size || 1);
  return [...docs.entries()]
    .map(([filePath, docTokens]) => ({
      filePath,
      score: bm25Score(queryTokens, docTokens, avgLen, bm25),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
    .map((entry) => laneEntry(entry.filePath, `bm25 match (score ${entry.score.toFixed(2)})`));
}

// Semantic lane (SPEC §2/§3): registered provider wins, else
// createSemanticProvider honors config.codeIntel.providers.semantic. Edges'
// `to` carries "file:line" — reduce to a ranked file list.
async function semanticLane(rootDir, normalizedQuery, config, fileSet, snapshotId) {
  const provider = getSemanticProvider()?.name === 'null'
    ? createSemanticProvider({ projectRoot: rootDir, config })
    : getSemanticProvider();
  if (!provider || provider.name === 'null' || typeof provider.resolve !== 'function') {
    return { lane: null, why: 'unavailable' };
  }
  let edges;
  try {
    edges = await provider.resolve(normalizedQuery, { mode: 'both', snapshot: snapshotId });
  } catch {
    return { lane: null, why: 'provider-error' };
  }
  if (edges === null || edges === undefined) {
    return { lane: null, why: 'unavailable' };
  }
  if (!Array.isArray(edges) || edges.length === 0) {
    return { lane: [], why: 'no-match' };
  }
  const lane = [];
  const seen = new Set();
  for (const edge of edges) {
    const target = typeof edge?.to === 'string' ? edge.to.split(':')[0] : null;
    if (!target) continue;
    const rel = path.isAbsolute(target) ? normalizeRelative(rootDir, target) : target;
    if (seen.has(rel)) continue;
    if (!fileSet.has(rel)) continue;
    seen.add(rel);
    lane.push(laneEntry(rel, `semantic ${edge.kind ?? 'match'} for "${normalizedQuery}"`));
  }
  return { lane, why: lane.length === 0 ? 'no-match' : null };
}

// Vector lane (SPEC §2/§3): dep-free hashed embedding provider; mirrors the
// semantic lane. Edges' `to` carries "file:0" — reduce to a ranked file list.
async function vectorLane(rootDir, normalizedQuery, config, fileSet, snapshotId) {
  const provider = embeddingProviderFor(rootDir, config);
  if (!provider || provider.name === 'null' || typeof provider.resolve !== 'function') {
    return { lane: null, why: 'unavailable' };
  }
  let edges;
  try {
    edges = await provider.resolve(normalizedQuery, { limit: DEFAULT_LIMIT, snapshot: snapshotId });
  } catch {
    return { lane: null, why: 'provider-error' };
  }
  if (edges === null || edges === undefined) {
    return { lane: null, why: 'unavailable' };
  }
  if (!Array.isArray(edges) || edges.length === 0) {
    return { lane: [], why: 'no-match' };
  }
  const lane = [];
  const seen = new Set();
  for (const edge of edges) {
    const target = typeof edge?.to === 'string' ? edge.to.split(':')[0] : null;
    if (!target) continue;
    const rel = path.isAbsolute(target) ? normalizeRelative(rootDir, target) : target;
    if (seen.has(rel)) continue;
    if (!fileSet.has(rel)) continue;
    seen.add(rel);
    lane.push(laneEntry(rel, `vector ${edge.kind ?? 'match'} for "${normalizedQuery}"`));
  }
  return { lane, why: lane.length === 0 ? 'no-match' : null };
}

// C92-F-10: reuse the embedding provider across retrieve() calls for the same
// (projectRoot, embedding config) so its doc-vector cache survives between
// queries — a fresh provider per call re-embeds the whole corpus every time.
// Bounded: insertion-ordered LRU over at most PROVIDER_CACHE_MAX instances.
const PROVIDER_CACHE_MAX = 16;
const embeddingProviders = new Map();

function embeddingProviderFor(rootDir, config) {
  const embedding = config?.codeIntel?.embedding;
  const key = `${rootDir}\n${embedding?.provider ?? 'hashed'}\n${embedding?.dimensions ?? 'default'}`;
  let provider = embeddingProviders.get(key);
  if (provider) {
    embeddingProviders.delete(key);
    embeddingProviders.set(key, provider);
    return provider;
  }
  provider = createEmbeddingProvider({ projectRoot: rootDir, config });
  embeddingProviders.set(key, provider);
  if (embeddingProviders.size > PROVIDER_CACHE_MAX) {
    embeddingProviders.delete(embeddingProviders.keys().next().value);
  }
  return provider;
}

function rrfMerge(lanes, weights, rrfK) {
  const scores = new Map();
  const meta = new Map();
  for (const laneName of LANE_ORDER) {
    const lane = lanes.get(laneName);
    if (!lane) continue;
    const w = weights[laneName] ?? 0;
    if (w <= 0) continue;
    lane.forEach((entry, index) => {
      scores.set(entry.path, (scores.get(entry.path) ?? 0) + w / (rrfK + index + 1));
      if (!meta.has(entry.path)) meta.set(entry.path, entry);
    });
  }
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([filePath]) => meta.get(filePath));
}

function concatMerge(lanes) {
  const merged = [];
  const seen = new Set();
  for (const laneName of LANE_ORDER) {
    const lane = lanes.get(laneName);
    if (!lane) continue;
    for (const entry of lane) {
      if (seen.has(entry.path)) continue;
      seen.add(entry.path);
      merged.push(entry);
    }
  }
  return merged;
}

// FR-202b (TASK-228): lane telemetry, awaited before retrieve() resolves so
// the write is durable for callers/tests — failures still never propagate.
// One JSONL line per retrieval at .ukit/storage/cache/retriever-lanes.jsonl;
// query persisted as sha256 only (no raw prompts on disk).
// C79-14 (TASK-011): stat→read→truncate→append used to run unlocked, so an
// append landing between a sibling process's snapshot-read and its truncating
// writeFile was silently destroyed. The mutation now runs under withFileLock;
// an expired lock wait drops this event whole (journaled), never torn.
// The file is cut back well under its limit, so that it is not rewritten on every retrieval.
// Some 180 events of 11 KiB remain: tuning (learning/tuning.js) needs at least 50.
const RETRIEVER_LANES_MAX_BYTES = 3 * 1024 * 1024;
const RETRIEVER_LANES_KEEP_BYTES = 2 * 1024 * 1024;
const RETRIEVER_LANES_KEEP_LINES = 2000;

// The newest lines that fit both limits (the newest one always stays). An event can be over
// 10 KiB, so a line count alone let the file grow to tens of megabytes, rewritten every time.
function newestLines(text) {
  const lines = text.split('\n').filter(Boolean);
  let from = lines.length;
  let bytes = 0;
  while (from > 0 && lines.length - from < RETRIEVER_LANES_KEEP_LINES) {
    bytes += Buffer.byteLength(lines[from - 1], 'utf8') + 1;
    if (bytes > RETRIEVER_LANES_KEEP_BYTES && from < lines.length) break;
    from -= 1;
  }
  return lines.slice(from);
}

async function emitRetrieverLaneTelemetry(rootDir, { query, mode, lanes, omitted, mergedPaths, merge, weights }) {
  try {
    const laneStats = {};
    for (const laneName of LANE_ORDER) {
      const lane = lanes.get(laneName);
      const stat = {
        hits: lane ? lane.length : 0,
        weightUsed: weights?.[laneName] ?? 0,
      };
      const why = omitted?.find((o) => o?.what === `${laneName}-lane`)?.why;
      if (!lane && why) stat.omitted = why;
      if (lane) stat.paths = lane.map((entry) => entry.path).slice(0, 100);
      laneStats[laneName] = stat;
    }
    const event = {
      ts: Date.now(),
      query: createHash('sha256').update(String(query ?? '')).digest('hex'),
      mode,
      lanes: laneStats,
      mergedPaths,
      merge,
    };
    const filePath = path.join(rootDir, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await withFileLock(filePath, async () => {
      // Best-effort cap: past 3 MiB keep only the newest lines.
      try {
        const st = await fs.stat(filePath);
        if (st.size > RETRIEVER_LANES_MAX_BYTES) {
          const kept = newestLines(await fs.readFile(filePath, 'utf8'));
          await fs.writeFile(filePath, kept.length ? `${kept.join('\n')}\n` : '', 'utf8');
        }
      } catch {
        // Missing/unreadable file is fine — append below recreates it.
      }
      await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf8');
    });
  } catch {
    // Telemetry is advisory; never propagate.
  }
}

/**
 * retrieve(projectRoot, query, { mode, limit, snapshot, merge, weights }) →
 *   { anchors, evidence, relations, omitted }
 *
 * modes: 'search' (default) | 'impact' (adds 1-hop reverse-import edges).
 * merge: 'rrf' (default) | 'concat' (exact C26 sequential ordering).
 * weights: per-lane RRF weight overrides; defaults come from
 *   codeIntel.retriever.weights (in-code defaults when config is absent).
 * Never throws on a missing/partial index — returns empty lanes with reasons
 * in `omitted`.
 */
export async function retrieve(projectRoot, query, { mode = 'search', limit, snapshot, merge, weights } = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const omitted = [];

  let config = null;
  try {
    config = await loadRuntimeConfig(rootDir);
  } catch {
    config = null;
  }
  const defaults = retrieverDefaults(config);
  const effectiveLimit = typeof limit === 'number' && limit >= 1 ? Math.floor(limit) : defaults.limit;
  const effectiveMerge = merge === 'concat' || merge === 'rrf' ? merge : defaults.merge;
  const effectiveWeights = { ...defaults.weights };
  if (weights && typeof weights === 'object') {
    for (const laneName of LANE_ORDER) {
      if (typeof weights[laneName] === 'number') effectiveWeights[laneName] = weights[laneName];
    }
  }

  const [filesArtifact, symbolsArtifact, importsArtifact, metaArtifact] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.files),
    readArtifact(rootDir, INDEX_ARTIFACTS.symbols),
    readArtifact(rootDir, INDEX_ARTIFACTS.imports),
    readArtifact(rootDir, INDEX_ARTIFACTS.meta),
  ]);

  const snapshotId = snapshot ?? metaArtifact?.headSha ?? metaArtifact?.snapshot ?? null;

  if (!filesArtifact && !symbolsArtifact) {
    omitted.push({ what: 'retrieval', why: 'index-missing' });
    return { anchors: [], evidence: [], relations: [], omitted };
  }

  // C92-F-04 (fail closed): files.json is the path allow-list. When it is
  // missing or schema-mismatched the gate is UNAVAILABLE, and an empty
  // allow-list must not be read as "allow everything" — refuse the retrieval
  // and name the unusable artifact so callers can distinguish a complete
  // result from a degraded one.
  if (!filesArtifact) {
    omitted.push({ what: INDEX_ARTIFACTS.files, why: 'index-unavailable' });
    omitted.push({ what: 'retrieval', why: 'path-gate-unavailable' });
    return { anchors: [], evidence: [], relations: [], omitted };
  }

  const fileItems = filesArtifact?.items ?? [];
  const symbolItems = symbolsArtifact?.items ?? [];
  const fileSet = new Set(fileItems.map((f) => f.filePath));
  const normalizedQuery = String(query ?? '').trim();
  const queryTokens = tokenize(normalizedQuery);
  const queryBase = path.posix.basename(normalizedQuery).toLowerCase();

  const lanes = new Map();

  // Lane 1 — exact path / basename match.
  const exact = exactLane(fileItems, normalizedQuery, queryBase);
  if (exact.length > 0) lanes.set('exact', exact);

  // Lane 2 — symbol-name match against the symbols.json universe.
  if (!symbolsArtifact) {
    omitted.push({ what: 'symbol-lane', why: 'index-missing' });
  }
  const symbol = symbolLane(symbolItems, normalizedQuery, fileSet);
  if (symbol.length > 0) lanes.set('symbol', symbol);

  // Lane 3 — BM25-lite over file/symbol tokens.
  const bm25 = bm25Lane(fileItems, symbolItems, queryTokens, defaults.bm25, fileSet);
  if (bm25 === null) {
    if (exact.length === 0 && symbol.length === 0) {
      omitted.push({ what: 'bm25-lane', why: 'empty-query-tokens' });
    }
  } else if (bm25.length > 0) {
    // Lane pool is wider than the output limit so deep-ranked bm25 hits still
    // get an RRF rank instead of silently dropping out of the merge.
    lanes.set('bm25', bm25.slice(0, Math.max(effectiveLimit, 100)));
  }

  // Lane 4 — dep-free hashed vector provider (index-bound; absent → omitted).
  const vector = await vectorLane(rootDir, normalizedQuery, config, fileSet, snapshotId);
  if (vector.lane === null) {
    omitted.push({ what: 'vector-lane', why: vector.why });
  } else if (vector.lane.length > 0) {
    lanes.set('vector', vector.lane);
  } else {
    omitted.push({ what: 'vector-lane', why: vector.why });
  }

  // Lane 5 — semantic provider (defensive; absent → skipped, never fatal).
  const semantic = await semanticLane(rootDir, normalizedQuery, config, fileSet, snapshotId);
  if (semantic.lane === null) {
    omitted.push({ what: 'semantic-lane', why: semantic.why });
  } else if (semantic.lane.length > 0) {
    lanes.set('semantic', semantic.lane);
  } else {
    omitted.push({ what: 'semantic-lane', why: semantic.why });
  }

  const merged = effectiveMerge === 'concat'
    ? concatMerge(lanes)
    : rrfMerge(lanes, effectiveWeights, defaults.rrfK);

  const anchors = [];
  const evidence = [];
  for (const entry of merged) {
    if (anchors.length >= effectiveLimit) break;
    anchors.push({ path: entry.path, ...entry.extra });
    evidence.push(makeEvidence({ path: entry.path, why: entry.why }));
  }

  if (anchors.length === 0) {
    omitted.push({ what: 'anchors', why: 'no-match' });
  }

  // FR-202b: emit lane telemetry only when a merge result exists — skipped
  // entirely on the early no-index return and on empty merges.
  if (merged.length > 0) {
    await emitRetrieverLaneTelemetry(rootDir, {
      query: normalizedQuery,
      mode,
      lanes,
      omitted,
      mergedPaths: anchors.map((a) => a.path),
      merge: effectiveMerge,
      weights: effectiveWeights,
    });
  }

  const relations = [];

  // Impact mode — 1-hop reverse imports: who imports each anchor file.
  if (mode === 'impact') {
    const importItems = importsArtifact?.items ?? [];
    if (!importsArtifact) {
      omitted.push({ what: 'impact-lane', why: 'index-missing' });
    } else {
      for (const anchor of anchors) {
        for (const imp of importItems) {
          if (!imp?.from || !imp?.to) continue;
          const resolved = resolveRelativeSpecifier(imp.from, imp.to, fileSet);
          if (resolved !== anchor.path) continue;
          relations.push(createEdge({
            from: imp.from,
            to: anchor.path,
            kind: imp.kind ?? 'import',
            confidence: 1,
            provider: 'index-file',
            evidence: INDEX_ARTIFACTS.imports,
            snapshot: snapshotId,
          }));
        }
      }
      if (relations.length === 0) {
        omitted.push({ what: 'impact-lane', why: 'no-match' });
      }
    }
  }

  return { anchors, evidence, relations, omitted };
}
