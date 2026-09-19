import fs from 'node:fs/promises';

import { getArtifactPath, INDEX_ARTIFACTS, INDEX_SCHEMA_VERSION } from '../../index/paths.js';
import { createEdge } from './providers.js';

// Dep-free embedding lane (SPEC §2): feature hashing (FNV-1a 32-bit) over word
// tokens + word-boundary trigrams, L2-normalized, cosine-ranked against the
// same doc text the BM25 lane uses (file paths + symbol names). No file reads,
// no deps — real embeddings plug in later through the injectable `loader`
// seam (config.codeIntel.embedding.provider === 'auto'), degrading to the
// hashed provider on ANY failure. Never throws.

const DEFAULT_DIMENSIONS = 256;
const DEFAULT_LIMIT = 20;

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function wordTokens(text) {
  return String(text ?? '')
    .split(/[^A-Za-z0-9_$]+/)
    .map((t) => t.toLowerCase())
    .filter(Boolean);
}

function trigrams(token) {
  const padded = `#${token}#`;
  const grams = [];
  for (let i = 0; i + 3 <= padded.length; i += 1) {
    grams.push(padded.slice(i, i + 3));
  }
  return grams;
}

/**
 * hashVectorize(text, { dimensions }) → number[] of length `dimensions`,
 * L2-normalized (zero vector for empty/null input). Deterministic.
 */
export function hashVectorize(text, { dimensions = DEFAULT_DIMENSIONS } = {}) {
  const dims = Number.isInteger(dimensions) && dimensions > 0 ? dimensions : DEFAULT_DIMENSIONS;
  const vec = new Array(dims).fill(0);
  const tokens = wordTokens(text);
  for (const token of tokens) {
    vec[fnv1a(`w:${token}`) % dims] += 1;
    for (const gram of trigrams(token)) {
      vec[fnv1a(`t:${gram}`) % dims] += 0.1;
    }
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < dims; i += 1) vec[i] /= norm;
  }
  return vec;
}

/** cosineSimilarity(a, b) → number in [-1, 1]; 0 on dim mismatch/empty. */
export function cosineSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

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

export class HashedEmbeddingProvider {
  constructor({ projectRoot = process.cwd(), dimensions = DEFAULT_DIMENSIONS, embedFn = null } = {}) {
    this.name = 'hashed-vector';
    this.projectRoot = projectRoot;
    this.dimensions = Number.isInteger(dimensions) && dimensions > 0 ? dimensions : DEFAULT_DIMENSIONS;
    this._embedFn = typeof embedFn === 'function' ? embedFn : null;
  }

  async available() {
    return true;
  }

  capabilities() {
    return { embeddings: true, similarity: true };
  }

  async embed(text) {
    if (this._embedFn) {
      const vec = await this._embedFn(String(text ?? ''));
      if (Array.isArray(vec)) return vec;
    }
    return hashVectorize(text, { dimensions: this.dimensions });
  }

  /**
   * resolve(query, ctx { limit?, snapshot? }) → edge[] | null.
   * Corpus: files.json paths + symbols.json names — index-bound, no file reads.
   * Missing index → null (caller records 'unavailable'); empty index → [].
   */
  async resolve(query, ctx = {}) {
    try {
      const [filesArtifact, symbolsArtifact] = await Promise.all([
        readArtifact(this.projectRoot, INDEX_ARTIFACTS.files),
        readArtifact(this.projectRoot, INDEX_ARTIFACTS.symbols),
      ]);
      if (!filesArtifact && !symbolsArtifact) {
        return null;
      }
      const limit = Number.isInteger(ctx?.limit) && ctx.limit > 0 ? ctx.limit : DEFAULT_LIMIT;
      const queryVec = await this.embed(query);
      const docs = new Map();
      for (const item of filesArtifact?.items ?? []) {
        if (!item?.filePath) continue;
        docs.set(item.filePath, item.filePath);
      }
      for (const sym of symbolsArtifact?.items ?? []) {
        if (!sym?.filePath || !sym?.name) continue;
        docs.set(sym.filePath, `${docs.get(sym.filePath) ?? sym.filePath} ${sym.name}`);
      }
      const snapshot = ctx?.snapshot ?? null;
      const scored = await Promise.all([...docs.entries()].map(async ([filePath, docText]) => ({
        filePath,
        score: cosineSimilarity(queryVec, await this.embed(docText)),
      })));
      return scored
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath))
        .slice(0, limit)
        .map((entry) => createEdge({
          from: String(query ?? ''),
          to: `${entry.filePath}:0`,
          kind: 'vector',
          confidence: entry.score,
          provider: this.name,
          evidence: 'hash-vectorizer',
          snapshot,
        }));
    } catch {
      return null;
    }
  }
}

export class NullEmbeddingProvider {
  constructor() {
    this.name = 'null';
  }

  async available() {
    return false;
  }

  capabilities() {
    return { embeddings: false, similarity: false };
  }

  async embed() {
    return [];
  }

  async resolve() {
    return null;
  }
}

/**
 * createEmbeddingProvider({ projectRoot, config, loader }) → provider.
 * config.codeIntel.embedding.provider:
 *   'hashed' (default) → HashedEmbeddingProvider
 *   'auto'             → loader() module exposing embed(); ANY failure → Hashed
 *   'null'             → NullEmbeddingProvider
 */
export function createEmbeddingProvider({ projectRoot = process.cwd(), config, loader } = {}) {
  const embedding = config?.codeIntel?.embedding;
  const setting = embedding?.provider ?? 'hashed';
  const dimensions = embedding?.dimensions;
  if (setting === 'null') {
    return new NullEmbeddingProvider();
  }
  if (setting === 'auto' && typeof loader === 'function') {
    try {
      const mod = loader();
      if (mod && typeof mod.embed === 'function') {
        return new HashedEmbeddingProvider({ projectRoot, dimensions, embedFn: mod.embed });
      }
    } catch {
      // fall through — degrade to hashed
    }
    return new HashedEmbeddingProvider({ projectRoot, dimensions });
  }
  return new HashedEmbeddingProvider({ projectRoot, dimensions });
}
