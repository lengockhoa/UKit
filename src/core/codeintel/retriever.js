import fs from 'node:fs/promises';
import path from 'node:path';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { createEdge, IndexFileSyntaxProvider } from './providers.js';

// Hybrid Retriever v1 (SPEC §1, §8, §11) — three lanes over existing index
// artifacts, 1-hop relations only, every edge carrying
// confidence+provider+evidence+snapshot. Selective by contract: a lane that
// finds nothing contributes nothing and the reason lands in `omitted` —
// the retriever never fabricates anchors.

const DEFAULT_LIMIT = 20;
const DEFAULT_BM25 = { k1: 1.2, b: 0.75 };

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
  return {
    limit: typeof retriever?.limit === 'number' ? retriever.limit : DEFAULT_LIMIT,
    bm25: {
      k1: typeof retriever?.bm25?.k1 === 'number' ? retriever.bm25.k1 : DEFAULT_BM25.k1,
      b: typeof retriever?.bm25?.b === 'number' ? retriever.bm25.b : DEFAULT_BM25.b,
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

/**
 * retrieve(projectRoot, query, { mode, limit, snapshot }) →
 *   { anchors, evidence, relations, omitted }
 *
 * modes: 'search' (default) | 'impact' (adds 1-hop reverse-import edges).
 * Never throws on a missing/partial index — returns empty lanes with reasons
 * in `omitted`.
 */
export async function retrieve(projectRoot, query, { mode = 'search', limit, snapshot } = {}) {
  const rootDir = path.resolve(projectRoot ?? process.cwd());
  const omitted = [];

  let config = null;
  try {
    config = await loadRuntimeConfig(rootDir);
  } catch {
    config = null;
  }
  const defaults = retrieverDefaults(config);
  const effectiveLimit = typeof limit === 'number' && limit > 0 ? limit : defaults.limit;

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

  const fileItems = filesArtifact?.items ?? [];
  const symbolItems = symbolsArtifact?.items ?? [];
  const fileSet = new Set(fileItems.map((f) => f.filePath));
  const normalizedQuery = String(query ?? '').trim();
  const queryTokens = tokenize(normalizedQuery);
  const queryBase = path.posix.basename(normalizedQuery).toLowerCase();

  const anchors = [];
  const evidence = [];
  const anchorPaths = new Set();

  const addAnchor = (filePath, why, extra = {}) => {
    if (anchorPaths.has(filePath)) return;
    anchorPaths.add(filePath);
    anchors.push({ path: filePath, ...extra });
    evidence.push(makeEvidence({ path: filePath, why }));
  };

  // Lane 1 — exact path / basename match.
  for (const item of fileItems) {
    if (!item?.filePath) continue;
    const base = path.posix.basename(item.filePath).toLowerCase();
    if (item.filePath === normalizedQuery || base === queryBase || base === normalizedQuery.toLowerCase()) {
      addAnchor(item.filePath, `exact-path match for "${normalizedQuery}"`);
    }
  }

  // Lane 2 — symbol-name match via the syntax provider (index-file fallback).
  const provider = new IndexFileSyntaxProvider({ rootDir });
  const symbolFiles = new Set();
  for (const sym of symbolItems) {
    if (!sym?.name || !sym?.filePath) continue;
    if (sym.name === normalizedQuery || sym.name.toLowerCase() === normalizedQuery.toLowerCase()) {
      symbolFiles.add(sym.filePath);
      if (fileSet.size === 0 || fileSet.has(sym.filePath)) {
        addAnchor(sym.filePath, `symbol "${sym.name}" defined here`, { symbol: sym.name, line: sym.line });
      }
    }
  }
  // Enrich anchors with provider symbols when the lane matched.
  for (const filePath of symbolFiles) {
    try {
      if (provider.supports(filePath)) {
        await provider.symbols(filePath);
      }
    } catch {
      // Provider enrichment is best-effort; anchors already stand.
    }
  }

  // Lane 3 — BM25-lite over file/symbol tokens.
  if (queryTokens.length > 0) {
    const docs = new Map();
    for (const item of fileItems) {
      if (!item?.filePath) continue;
      docs.set(item.filePath, tokenize(item.filePath));
    }
    for (const sym of symbolItems) {
      if (!sym?.filePath) continue;
      const doc = docs.get(sym.filePath) ?? [];
      doc.push(...tokenize(sym.name));
      docs.set(sym.filePath, doc);
    }
    const avgLen = [...docs.values()].reduce((sum, d) => sum + d.length, 0) / (docs.size || 1);
    const scored = [...docs.entries()]
      .map(([filePath, docTokens]) => ({
        filePath,
        score: bm25Score(queryTokens, docTokens, avgLen, defaults.bm25),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath));

    for (const entry of scored) {
      if (anchorPaths.size >= effectiveLimit) break;
      addAnchor(entry.filePath, `bm25 match (score ${entry.score.toFixed(2)})`);
    }
  } else if (anchors.length === 0) {
    omitted.push({ what: 'bm25-lane', why: 'empty-query-tokens' });
  }

  if (anchors.length === 0) {
    omitted.push({ what: 'anchors', why: 'no-match' });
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

  return { anchors: anchors.slice(0, effectiveLimit), evidence, relations, omitted };
}
