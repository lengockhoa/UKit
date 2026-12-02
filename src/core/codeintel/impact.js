import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { readCoChanges, coChangeEdges } from './cochange.js';

// Multi-hop impact/trace engine (SPEC §4) — cycle-safe BFS over imports.json +
// calls.json edges. `dependents` walks reverse edges (who imports the seed),
// `dependencies` walks forward edges (what the seed imports/calls), `both`
// unions the two with signed hops. Never throws: missing artifacts degrade to
// an empty result with an `omitted` reason.

const DEFAULT_DEPTH = 2;
const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_NODES = 200;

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

// Local copy of the specifier resolver (SPEC §4 — do NOT import retriever.js,
// a same-wave file). Resolves a relative/bare import specifier against the
// indexed file set.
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

function impactDefaults(config) {
  const impact = config?.codeIntel?.impact;
  return {
    defaultDepth: typeof impact?.defaultDepth === 'number' ? impact.defaultDepth : DEFAULT_DEPTH,
    maxDepth: typeof impact?.maxDepth === 'number' ? impact.maxDepth : DEFAULT_MAX_DEPTH,
    maxNodes: typeof impact?.maxNodes === 'number' ? impact.maxNodes : DEFAULT_MAX_NODES,
  };
}

function clampInt(value, min, max) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

function addAdjacency(map, key, edge) {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  list.push(edge);
}

/**
 * impactSet(projectRoot, seeds, { depth?, direction?, maxDepth?, maxNodes? })
 *   → { nodes: [{ file, hop, via: edge[] }],
 *       edges: [{ from, to, kind:'import'|'call', symbol? }],
 *       truncated: boolean,
 *       omitted: [{ what, why }] }
 */
export async function impactSet(projectRoot, seeds, {
  depth,
  direction = 'dependents',
  maxDepth,
  maxNodes,
} = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const omitted = [];
  const empty = { nodes: [], edges: [], truncated: false, omitted };

  let config = null;
  try {
    config = await loadRuntimeConfig(rootDir);
  } catch {
    config = null;
  }
  const defaults = impactDefaults(config);

  const maxDepthCap = clampInt(maxDepth ?? defaults.maxDepth, 1, Number.MAX_SAFE_INTEGER);
  const nodeCap = clampInt(maxNodes ?? defaults.maxNodes, 1, Number.MAX_SAFE_INTEGER);
  const requestedDepth = typeof depth === 'number' ? depth : defaults.defaultDepth;
  const depthLimit = clampInt(requestedDepth, 1, maxDepthCap);

  const seedList = Array.isArray(seeds) ? seeds.filter((s) => typeof s === 'string' && s.length > 0) : [];
  if (seedList.length === 0) {
    omitted.push({ what: 'impact', why: 'empty-seeds' });
    return empty;
  }

  const [filesArtifact, importsArtifact, callsArtifact] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.files),
    readArtifact(rootDir, INDEX_ARTIFACTS.imports),
    readArtifact(rootDir, INDEX_ARTIFACTS.calls),
  ]);

  if (!importsArtifact && !callsArtifact) {
    omitted.push({ what: 'impact', why: 'index-missing' });
    return empty;
  }

  // File set for specifier resolution — files.json first, with imports' `from`
  // endpoints as fallback so a partial index still resolves.
  const fileSet = new Set((filesArtifact?.items ?? []).map((f) => f.filePath).filter(Boolean));
  for (const imp of importsArtifact?.items ?? []) {
    if (imp?.from) fileSet.add(imp.from);
  }

  // Adjacency: forward = dependencies (from → to), reverse = dependents (to → from).
  const forward = new Map();
  const reverse = new Map();
  for (const imp of importsArtifact?.items ?? []) {
    if (!imp?.from || !imp?.to) continue;
    const target = resolveRelativeSpecifier(imp.from, imp.to, fileSet);
    if (!target || target === imp.from) continue;
    const edge = { from: imp.from, to: target, kind: 'import' };
    addAdjacency(forward, edge.from, edge);
    // Reverse edges are flipped so `from`/`to` always read seed→impacted.
    addAdjacency(reverse, edge.to, { from: edge.to, to: edge.from, kind: 'import' });
  }

  // calls.json → symbol map; call edges are forward-only (dependencies side).
  const symbolToFile = new Map();
  for (const call of callsArtifact?.items ?? []) {
    if (call?.filePath && call?.symbol && !symbolToFile.has(call.symbol)) {
      symbolToFile.set(call.symbol, call.filePath);
    }
  }
  const wantDeps = direction === 'dependencies' || direction === 'both';
  const wantRev = direction === 'dependents' || direction === 'both';
  if (wantDeps) {
    for (const call of callsArtifact?.items ?? []) {
      if (!call?.filePath) continue;
      for (const name of call.calls ?? []) {
        const target = symbolToFile.get(name);
        if (!target || target === call.filePath) continue;
        addAdjacency(forward, call.filePath, { from: call.filePath, to: target, kind: 'call', symbol: name });
      }
    }
  }

  // Resolve seeds → files. File seeds match indexed paths; symbol seeds match
  // calls.json `symbol` fields (their filePath becomes the node).
  const seedFiles = [];
  for (const seed of seedList) {
    if (fileSet.has(seed) || forward.has(seed) || reverse.has(seed)) {
      seedFiles.push(seed);
      continue;
    }
    const viaSymbol = symbolToFile.get(seed);
    if (viaSymbol) {
      seedFiles.push(viaSymbol);
    }
  }
  if (seedFiles.length === 0) {
    omitted.push({ what: 'impact', why: 'seeds-unmatched' });
    return empty;
  }

  const nodes = new Map(); // file → { file, hop, via }
  const edges = [];
  const edgeKeys = new Set();
  const visited = new Set(); // `${file}|${side}`
  const sideHop = new Map(); // `${file}|${side}` → unsigned hop
  let truncated = false;
  const dropped = new Set(); // nodes refused by nodeCap

  const emitEdge = (edge) => {
    const key = `${edge.from}|${edge.to}|${edge.kind}|${edge.symbol ?? ''}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push(edge);
  };

  // side: 'rev' (dependents, positive hop) | 'fwd' (dependencies, negative hop)
  const bfs = (side) => {
    const adjacency = side === 'rev' ? reverse : forward;
    const sign = side === 'rev' ? 1 : -1;
    const queue = [];
    for (const seed of seedFiles) {
      const key = `${seed}|${side}`;
      if (!visited.has(key)) {
        visited.add(key);
        sideHop.set(key, 0);
        queue.push({ file: seed, hop: 0 });
      }
    }
    while (queue.length > 0) {
      const { file, hop } = queue.shift();
      if (hop >= depthLimit) continue;
      for (const edge of adjacency.get(file) ?? []) {
        const next = edge.to;
        const visitKey = `${next}|${side}`;
        if (dropped.has(next)) continue; // dropped by nodeCap: no dangling edges
        if (visited.has(visitKey)) { emitEdge(edge); continue; }
        visited.add(visitKey);
        const nextHop = hop + 1;
        sideHop.set(visitKey, nextHop);
        if (nodes.size >= nodeCap && !nodes.has(next)) {
          dropped.add(next);
          truncated = true;
          continue;
        }
        emitEdge(edge);
        const existing = nodes.get(next);
        if (!existing || Math.abs(nextHop) < Math.abs(existing.hop)) {
          nodes.set(next, { file: next, hop: sign * nextHop, via: [edge] });
        } else if (Math.abs(nextHop) === Math.abs(existing.hop)) {
          existing.via.push(edge);
        }
        queue.push({ file: next, hop: nextHop });
      }
    }
  };

  if (wantRev) bfs('rev');
  if (wantDeps) bfs('fwd');

  // Detect hop-clamp truncation: any visited node at the cap whose adjacency
  // still has unvisited neighbors would have produced more nodes.
  const frontierCheck = (side) => {
    const adjacency = side === 'rev' ? reverse : forward;
    for (const [key, hop] of sideHop) {
      if (hop !== depthLimit) continue;
      const sep = key.lastIndexOf('|');
      const file = key.slice(0, sep);
      if (key.slice(sep + 1) !== side) continue;
      for (const edge of adjacency.get(file) ?? []) {
        if (!visited.has(`${edge.to}|${side}`)) return true;
      }
    }
    return false;
  };
  if (frontierCheck('rev') || (wantDeps && frontierCheck('fwd'))) truncated = true;

  // Co-change lane (SPEC §6): when enabled (in-code default true) and the
  // direction touches dependents, union kind:'cochange' edges for seed peers
  // (count ≥ minCount) as context — peers join `nodes` at hop:0 with via:[],
  // not as graph hops. Missing artifact → omitted reason; never fatal.
  const cochangeConfig = config?.codeIntel?.cochange;
  const cochangeEnabled = cochangeConfig?.enabled !== false;
  if (cochangeEnabled && wantRev) {
    const cochangeArtifact = await readCoChanges(rootDir);
    if (!cochangeArtifact) {
      omitted.push({ what: 'cochange-lane', why: 'index-missing' });
    } else {
      const minCount = typeof cochangeConfig?.minCount === 'number' ? cochangeConfig.minCount : 2;
      const coEdges = await coChangeEdges(rootDir, seedFiles, { minCount });
      for (const edge of coEdges) {
        if (!nodes.has(edge.to)) {
          // peers obey maxNodes too; a refused peer gets no dangling edge
          if (nodes.size >= nodeCap) { truncated = true; continue; }
          nodes.set(edge.to, { file: edge.to, hop: 0, via: [] });
        }
        emitEdge(edge);
      }
    }
  }

  return { nodes: [...nodes.values()], edges, truncated, omitted };
}
