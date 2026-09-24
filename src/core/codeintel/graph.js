import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';
import { createEdge } from './providers.js';
import { COCHANGE_SCHEMA_VERSION } from './cochange.js';

// Graph contract + JSON store (SPEC §9 — CI-305). Builds `.cache/index/codegraph.json`
// from existing index artifacts (imports.json + calls.json, + cochange.json when
// present) and exposes a GraphProvider seam so SCIP/PDG/LSP backends can slot in
// later without touching consumers. No SQLite, no new deps — providers other than
// 'json' are contract-only NullGraphProvider stubs this cycle.

export const GRAPH_SCHEMA_VERSION = 1;

const VALID_GRAPH_STORES = new Set(['json', 'scip', 'pdg', 'lsp', 'null']);

async function readArtifact(rootDir, name, expectedSchemaVersion) {
  try {
    const raw = await fs.readFile(getArtifactPath(rootDir, name), 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (expectedSchemaVersion !== undefined && parsed.schemaVersion !== expectedSchemaVersion) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// Same specifier-resolution discipline as impact.js — local copy so this lane
// does not import same-wave sibling internals.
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

/**
 * buildGraphArtifact(projectRoot) → artifact | null
 *
 * Merges imports.json + calls.json (+ cochange.json when present) into a
 * codegraph.json artifact: { schemaVersion, generatedAt, nodes, edges }.
 * Node ids: files → their relative path, symbols → `symbol:<name>`.
 * Edges use the canonical createEdge shape. Writes the artifact atomically via
 * fileOps.writeJson; returns null when no source artifacts exist. Never throws
 * on missing/partial sources.
 */
export async function buildGraphArtifact(projectRoot) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());

  const [importsArtifact, callsArtifact, cochangeArtifact, filesArtifact] = await Promise.all([
    readArtifact(rootDir, INDEX_ARTIFACTS.imports, INDEX_SCHEMA_VERSION),
    readArtifact(rootDir, INDEX_ARTIFACTS.calls, INDEX_SCHEMA_VERSION),
    readArtifact(rootDir, INDEX_ARTIFACTS.cochange, COCHANGE_SCHEMA_VERSION),
    readArtifact(rootDir, INDEX_ARTIFACTS.files, INDEX_SCHEMA_VERSION),
  ]);

  if (!importsArtifact && !callsArtifact && !cochangeArtifact) {
    return null;
  }

  const fileSet = new Set();
  for (const file of filesArtifact?.items ?? []) {
    if (file?.filePath) fileSet.add(file.filePath);
  }
  for (const imp of importsArtifact?.items ?? []) {
    if (imp?.from) fileSet.add(imp.from);
  }
  for (const call of callsArtifact?.items ?? []) {
    if (call?.filePath) fileSet.add(call.filePath);
  }

  const nodes = new Map(); // id → node
  const edges = new Map(); // dedupe key → edge
  const addFileNode = (filePath) => {
    if (filePath && !nodes.has(filePath)) {
      nodes.set(filePath, { id: filePath, kind: 'file', path: filePath });
    }
  };
  const addSymbolNode = (name, filePath) => {
    if (!name) return null;
    const id = `symbol:${name}`;
    if (!nodes.has(id)) {
      nodes.set(id, { id, kind: 'symbol', path: filePath ?? null });
    }
    return id;
  };
  const addEdge = (edge) => {
    const key = `${edge.from}»${edge.to}»${edge.kind}`;
    if (!edges.has(key)) edges.set(key, edge);
  };

  // import edges: from-file → resolved target file
  for (const imp of importsArtifact?.items ?? []) {
    if (!imp?.from || !imp?.to) continue;
    addFileNode(imp.from);
    const target = resolveRelativeSpecifier(imp.from, imp.to, fileSet) ?? imp.to;
    if (target === imp.from) continue;
    addFileNode(target);
    addEdge(createEdge({
      from: imp.from,
      to: target,
      kind: 'import',
      provider: 'json-graph',
      evidence: INDEX_ARTIFACTS.imports,
    }));
  }

  // call edges: caller file → callee file (resolved via symbol→file map);
  // symbol nodes recorded regardless so queries can address them.
  const symbolToFile = new Map();
  for (const call of callsArtifact?.items ?? []) {
    if (call?.filePath && call?.symbol && !symbolToFile.has(call.symbol)) {
      symbolToFile.set(call.symbol, call.filePath);
    }
  }
  for (const call of callsArtifact?.items ?? []) {
    if (!call?.filePath) continue;
    addFileNode(call.filePath);
    if (call?.symbol) addSymbolNode(call.symbol, call.filePath);
    for (const name of call.calls ?? []) {
      const target = symbolToFile.get(name);
      if (!target || target === call.filePath) continue;
      // The callee file is a graph node even when it has no calls.json row of
      // its own — an edge must never point at a non-existent node.
      addFileNode(target);
      addEdge(createEdge({
        from: call.filePath,
        to: target,
        kind: 'call',
        provider: 'json-graph',
        evidence: INDEX_ARTIFACTS.calls,
      }));
    }
  }
  // co-change edges: pair endpoints become file nodes; count feeds confidence.
  for (const pair of cochangeArtifact?.pairs ?? []) {
    if (!pair?.a || !pair?.b) continue;
    addFileNode(pair.a);
    addFileNode(pair.b);
    const confidence = Math.min(1, (pair.count ?? 1) / 10);
    addEdge(createEdge({
      from: pair.a,
      to: pair.b,
      kind: 'cochange',
      confidence,
      provider: 'json-graph',
      evidence: INDEX_ARTIFACTS.cochange,
    }));
    addEdge(createEdge({
      from: pair.b,
      to: pair.a,
      kind: 'cochange',
      confidence,
      provider: 'json-graph',
      evidence: INDEX_ARTIFACTS.cochange,
    }));
  }

  const artifact = {
    schemaVersion: GRAPH_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    nodes: [...nodes.values()],
    edges: [...edges.values()],
  };

  try {
    // Content-gated write: unchanged graph (ignoring generatedAt) must not
    // bump the artifact mtime — refresh's "no rewrite when nothing changed"
    // guarantee covers derived artifacts too.
    const graphPath = getArtifactPath(rootDir, INDEX_ARTIFACTS.codegraph);
    const existing = await readJsonIfExists(graphPath);
    const strip = ({ generatedAt, ...rest }) => rest;
    if (!existing || JSON.stringify(strip(existing)) !== JSON.stringify(strip(artifact))) {
      await writeJson(graphPath, artifact);
    }
  } catch {
    // Artifact-write failure (read-only .cache, EACCES) is non-fatal — the
    // in-memory artifact is still returned for the caller/summary.
  }
  return artifact;
}

/**
 * JsonGraphStore — GraphProvider over `.cache/index/codegraph.json`.
 * Schema-guarded (GRAPH_SCHEMA_VERSION); a missing/mismatched/corrupt artifact
 * yields empty results per op, never throws.
 */
export class JsonGraphStore {
  constructor(projectRoot) {
    this.name = 'json';
    this.rootDir = path.resolve(projectRoot ?? process.cwd());
    this._artifactPromise = null;
  }

  capabilities() {
    return { nodes: true, edges: true, queries: true };
  }
  async _load() {
    if (!this._artifactPromise) {
      this._artifactPromise = (async () => {
        let artifact = null;
        try {
          artifact = await readJsonIfExists(getArtifactPath(this.rootDir, INDEX_ARTIFACTS.codegraph));
        } catch {
          return null; // corrupt JSON → empty results, never throws
        }
        if (!artifact || typeof artifact !== 'object') return null;
        if (artifact.schemaVersion !== GRAPH_SCHEMA_VERSION) return null;
        if (!Array.isArray(artifact.nodes) || !Array.isArray(artifact.edges)) return null;
        return artifact;
      })();
    }
    return this._artifactPromise;
  }

  async nodes() {
    const artifact = await this._load();
    return artifact?.nodes ?? [];
  }

  async edgesFrom(id) {
    const artifact = await this._load();
    if (!artifact || typeof id !== 'string') return [];
    return artifact.edges.filter((edge) => edge?.from === id);
  }

  /**
   * query(q) → edge[] | null. Resolves a node id (file path or `symbol:` id) to
   * its outgoing edges; null when the node is absent or no artifact exists.
   */
  async query(q) {
    const artifact = await this._load();
    if (!artifact) return null;
    const nodeId = typeof q === 'object' && q !== null ? q.path ?? q.id ?? null : q;
    if (typeof nodeId !== 'string' || nodeId === '') return null;
    const exists = artifact.nodes.some((node) => node?.id === nodeId);
    if (!exists) return null;
    return artifact.edges.filter((edge) => edge?.from === nodeId);
  }
}

/**
 * NullGraphProvider — contract-only stub for SCIP/PDG/LSP/'null' backends.
 * All capabilities false; every op returns empty/null. Never throws.
 */
export class NullGraphProvider {
  constructor(backend = 'null') {
    this.name = backend;
  }

  capabilities() {
    return { nodes: false, edges: false, queries: false };
  }

  async nodes() {
    return [];
  }

  async edgesFrom() {
    return [];
  }

  async query() {
    return null;
  }
}

/**
 * createGraphProvider({ projectRoot?, config? }) → GraphProvider
 * codeIntel.graph.store: 'json' (default/unset) → JsonGraphStore;
 * 'scip' | 'pdg' | 'lsp' | 'null' → NullGraphProvider (contract-only seam).
 */
export function createGraphProvider({ projectRoot, config } = {}) {
  if (config?.codeIntel?.graph?.enabled === false) {
    return new NullGraphProvider('disabled');
  }
  const store = config?.codeIntel?.graph?.store;
  if (store === undefined || store === 'json') {
    return new JsonGraphStore(projectRoot);
  }
  if (VALID_GRAPH_STORES.has(store)) {
    return new NullGraphProvider(store);
  }
  return new NullGraphProvider('null');
}
