import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import {
  hashVectorize,
  cosineSimilarity,
  HashedEmbeddingProvider,
  NullEmbeddingProvider,
  createEmbeddingProvider,
} from '../../src/core/codeintel/vectorProvider.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vector-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

const fileItem = (filePath) => ({ filePath, ext: path.extname(filePath), mtimeMs: 1, size: 10 });

describe('hashVectorize', () => {
  it('is deterministic, L2-normalized, and fixed-length', () => {
    const a = hashVectorize('route task to file');
    const b = hashVectorize('route task to file');
    expect(a).toEqual(b);
    expect(a.length).toBe(256);
    const norm = Math.sqrt(a.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it('honors custom dimensions', () => {
    expect(hashVectorize('hello world', { dimensions: 64 }).length).toBe(64);
  });

  it('returns a zero vector for empty/null input without throwing', () => {
    for (const input of ['', null, undefined]) {
      const v = hashVectorize(input);
      expect(v.length).toBe(256);
      expect(v.every((x) => x === 0)).toBe(true);
    }
  });
});

describe('cosineSimilarity', () => {
  it('is 1 for identical vectors and lower for dissimilar texts', () => {
    const a = hashVectorize('route task to file');
    const same = cosineSimilarity(a, hashVectorize('route task to file'));
    expect(same).toBeCloseTo(1, 6);
    const other = cosineSimilarity(a, hashVectorize('completely unrelated zucchini verbs'));
    expect(other).toBeLessThan(same);
  });

  it('returns 0 on dimension mismatch or empty vectors', () => {
    const a = hashVectorize('abc def', { dimensions: 128 });
    const b = hashVectorize('abc def', { dimensions: 256 });
    expect(cosineSimilarity(a, b)).toBe(0);
    expect(cosineSimilarity(hashVectorize(''), hashVectorize('x'))).toBe(0);
  });
});

describe('createEmbeddingProvider', () => {
  it("defaults/'hashed' → HashedEmbeddingProvider", () => {
    expect(createEmbeddingProvider({ projectRoot: tmpDir })).toBeInstanceOf(HashedEmbeddingProvider);
    expect(
      createEmbeddingProvider({ projectRoot: tmpDir, config: { codeIntel: { embedding: { provider: 'hashed' } } } }),
    ).toBeInstanceOf(HashedEmbeddingProvider);
  });

  it("'null' → NullEmbeddingProvider", () => {
    const p = createEmbeddingProvider({ projectRoot: tmpDir, config: { codeIntel: { embedding: { provider: 'null' } } } });
    expect(p).toBeInstanceOf(NullEmbeddingProvider);
    expect(p.name).toBe('null');
    expect(p.capabilities()).toEqual({ embeddings: false, similarity: false });
  });

  it("'auto' + throwing loader → degrades to HashedEmbeddingProvider (never throws)", () => {
    const p = createEmbeddingProvider({
      projectRoot: tmpDir,
      config: { codeIntel: { embedding: { provider: 'auto' } } },
      loader: () => { throw new Error('dep missing'); },
    });
    expect(p).toBeInstanceOf(HashedEmbeddingProvider);
  });
});

describe('HashedEmbeddingProvider.resolve', () => {
  it('returns null when index artifacts are missing', async () => {
    const provider = new HashedEmbeddingProvider({ projectRoot: tmpDir });
    expect(await provider.resolve('anything', {})).toBeNull();
  });

  it('ranks files whose path/symbol tokens match the query; edges carry vector metadata', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [
        fileItem('src/core/routeTask.js'),
        fileItem('docs/unrelated/zebra.md'),
        fileItem('src/other.js'),
      ],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ name: 'routeTaskToFile', filePath: 'src/core/routeTask.js', kind: 'function', line: 1 }],
    });

    const provider = new HashedEmbeddingProvider({ projectRoot: tmpDir });
    const edges = await provider.resolve('route task to file', { limit: 10 });
    expect(Array.isArray(edges)).toBe(true);
    expect(edges.length).toBeGreaterThan(0);
    expect(edges[0].to).toBe('src/core/routeTask.js:0');
    for (const edge of edges) {
      expect(edge.kind).toBe('vector');
      expect(edge.provider).toBe('hashed-vector');
      expect(edge.to.endsWith(':0')).toBe(true);
      expect(edge.confidence).toBeGreaterThan(0);
      expect(edge.confidence).toBeLessThanOrEqual(1);
    }
    const idx = edges.findIndex((e) => e.to === 'docs/unrelated/zebra.md:0');
    if (idx !== -1) expect(idx).toBeGreaterThan(0);
  });

  it('empty index → empty array (not null)', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', { items: [] });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });
    const provider = new HashedEmbeddingProvider({ projectRoot: tmpDir });
    expect(await provider.resolve('q', {})).toEqual([]);
  });

  // C92-F-10: the corpus must not be re-embedded on every query — doc vectors
  // are cached on the provider instance, so an identical second query adds
  // ~zero corpus embeds.
  it('caches corpus embeddings on the instance — a repeated query embeds ~nothing new', async () => {
    const items = [];
    for (let i = 0; i < 200; i += 1) items.push(fileItem(`src/mod${i}.js`));
    await writeIndexArtifact(tmpDir, 'files.json', { items });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ name: 'needleSym', filePath: 'src/mod7.js', kind: 'function', line: 1 }],
    });

    const embedCalls = [];
    const provider = new HashedEmbeddingProvider({
      projectRoot: tmpDir,
      embedFn: async (text) => {
        embedCalls.push(text);
        return hashVectorize(text);
      },
    });

    const first = await provider.resolve('needleSym');
    expect(Array.isArray(first)).toBe(true);
    const afterFirst = embedCalls.length;
    expect(afterFirst).toBeGreaterThan(0); // query + one embed per corpus doc

    const second = await provider.resolve('needleSym');
    const afterSecond = embedCalls.length - afterFirst;
    expect(second.map((e) => e.to)).toEqual(first.map((e) => e.to));
    // At most the query vector itself is re-embedded; all ~200 corpus docs are
    // served from the instance cache.
    expect(afterSecond).toBeLessThanOrEqual(1);
  });

  // C92-F-10 edge: scoring is streamed — embed calls never overlap, so the
  // whole corpus's vectors are never live at once.
  it('streams corpus scoring — at most one embed in flight at any time', async () => {
    const items = [];
    for (let i = 0; i < 200; i += 1) items.push(fileItem(`src/mod${i}.js`));
    await writeIndexArtifact(tmpDir, 'files.json', { items });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    let inFlight = 0;
    let peakInFlight = 0;
    const provider = new HashedEmbeddingProvider({
      projectRoot: tmpDir,
      embedFn: async (text) => {
        inFlight += 1;
        peakInFlight = Math.max(peakInFlight, inFlight);
        await Promise.resolve(); // yield so concurrent embeds would overlap here
        const vec = hashVectorize(text);
        inFlight -= 1;
        return vec;
      },
    });

    await provider.resolve('query');
    expect(peakInFlight).toBeLessThanOrEqual(1);
  });
});
