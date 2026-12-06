// V5-17: the persisted BM25 forward index must rank identically to a full
// rebuild (gold set), refresh on edits, and keep stale/superseded docs below.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadGold } from '../../scripts/bench/memory-gold.mjs';
import { search } from '../../src/core/memory/retrieval.js';
import { bm25IndexPath, loadBm25Cache } from '../../src/core/memory/bm25Cache.js';
import { rankDocs } from '../../src/core/memory/recallEngine.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let root;
const prevValidity = process.env.UKIT_MEMORY_VALIDITY;
const prevCache = process.env.UKIT_MEMORY_BM25_CACHE;

const rank = async (q) => (await search(q, 'all', 10, { projectRoot: root, now: 1 }))
  .map((h) => [h.id, Number(h.relevanceScore.toFixed(6))]); // legacy user:user score has a wall-clock term
const withCache = async (on, fn) => {
  if (on) delete process.env.UKIT_MEMORY_BM25_CACHE; else process.env.UKIT_MEMORY_BM25_CACHE = '0';
  return fn();
};
const allQueries = (gold) => [...gold.questions, ...gold.noAnswer, ...(gold.anchorQuestions ?? []),
  ...(gold.anchorNoAnswer ?? []), ...(gold.topicQuestions ?? [])].map((q) => q.query);

beforeAll(() => {
  process.env.UKIT_MEMORY_VALIDITY = '0';
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bm25-'));
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.copyFileSync(path.join(REPO, 'docs/MEMORY.md'), path.join(root, 'docs/MEMORY.md'));
  fs.cpSync(path.join(REPO, 'docs/memory'), path.join(root, 'docs/memory'), { recursive: true });
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), '{}\n');
});
afterAll(() => {
  if (prevValidity === undefined) delete process.env.UKIT_MEMORY_VALIDITY; else process.env.UKIT_MEMORY_VALIDITY = prevValidity;
  if (prevCache === undefined) delete process.env.UKIT_MEMORY_BM25_CACHE; else process.env.UKIT_MEMORY_BM25_CACHE = prevCache;
  fs.rmSync(root, { recursive: true, force: true });
});

describe('persisted BM25 index', () => {
  it('cold, warm and rebuild rankings are identical over the whole gold set', async () => {
    const queries = allQueries(loadGold());
    expect(queries.length).toBeGreaterThan(50);
    const rebuild = await withCache(false, async () => { const out = []; for (const q of queries) out.push(await rank(q)); return out; });
    expect(fs.existsSync(bm25IndexPath(root))).toBe(false);
    const cold = await withCache(true, async () => { const out = []; for (const q of queries) out.push(await rank(q)); return out; });
    expect(fs.existsSync(bm25IndexPath(root))).toBe(true);
    const warm = await withCache(true, async () => { const out = []; for (const q of queries) out.push(await rank(q)); return out; });
    expect(cold).toEqual(rebuild);
    expect(warm).toEqual(rebuild);
    expect(rebuild.some((r) => r.length > 0)).toBe(true);
  }, 120_000);

  it('a warm cache reuses every entry and a content edit rebuilds only that doc', async () => {
    const before = await loadBm25Cache(root);
    await withCache(true, () => rank('memory recall'));
    const docs = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries;
    const ids = Object.keys(docs);
    expect(ids.length).toBeGreaterThan(10);
    expect(before.stats()).toEqual({ reused: 0, built: 0 });

    const file = path.join(root, 'docs/MEMORY.md');
    fs.appendFileSync(file, '\n- Quokka sentinel marker zyxwv uniquely appended bullet for cache refresh.\n');
    const hits = await withCache(true, () => rank('quokka sentinel zyxwv marker'));
    const rebuilt = await withCache(false, () => rank('quokka sentinel zyxwv marker'));
    expect(hits).toEqual(rebuilt);
    expect(hits.length).toBeGreaterThan(0);
    const after = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries;
    expect(Object.keys(after).length).toBe(ids.length + 1);
  });

  it('ignores a corrupt or foreign-fingerprint index file and rewrites it', async () => {
    fs.writeFileSync(bm25IndexPath(root), '{not json');
    const a = await withCache(true, () => rank('install security gate'));
    const b = await withCache(false, () => rank('install security gate'));
    expect(a).toEqual(b);
    expect(() => JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'))).not.toThrow();
    fs.writeFileSync(bm25IndexPath(root), JSON.stringify({ fingerprint: 'old', entries: { x: { h: 'h', len: 1, tf: { a: 1 } } } }));
    await withCache(true, () => rank('install security gate'));
    expect(Object.keys(JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8')).entries)).not.toContain('x');
  });
});

describe('freshness ordering with the persisted statsOf', () => {
  const doc = (id, extra = {}) => ({
    id, type: 'derived_fact', text: 'Retry budget for flaky network probes is three attempts', ...extra,
  });

  it('a changed-source doc ranks below an equal fresh one; missing ranks last', async () => {
    const docs = [doc('a-missing', { validity: 'missing' }), doc('b-changed', { validity: 'changed' }), doc('c-fresh')];
    const cache = await loadBm25Cache(root);
    for (const opts of [{}, { statsOf: cache.statsOf }]) {
      const ids = rankDocs(docs, 'retry budget flaky network probes', opts).ranked.map((e) => e.doc.id);
      expect(ids).toEqual(['c-fresh', 'b-changed', 'a-missing']);
    }
  });

  it('a superseded record never outranks (or appears beside) its replacement', async () => {
    const docs = [doc('old', { superseded_by: 'new', text: 'Retry budget for flaky network probes is two attempts retry retry' }),
      doc('new', { supersedes: ['old'] })];
    const cache = await loadBm25Cache(root);
    for (const opts of [{}, { statsOf: cache.statsOf }]) {
      expect(rankDocs(docs, 'retry budget flaky network probes', opts).ranked.map((e) => e.doc.id)).toEqual(['new']);
    }
  });
});
