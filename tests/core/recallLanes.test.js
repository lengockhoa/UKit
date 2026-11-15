import { describe, expect, it } from 'vitest';

import {
  applyRecallLanes, fuseVector, rerankHits, resolveLaneFlags, vectorRanking,
} from '../../src/core/memory/recallLanes.js';
import { rankDocs } from '../../src/core/memory/recallEngine.js';

const hit = (id, text) => ({ id, snippet: text, summary: text, provenance: id });
const doc = (id, text) => ({ id, type: 'markdown', text, provenance: id, evidence: [] });
const stubClient = (answers, status = 'accepted') => ({
  requestBatch: async () => ({ status, answers }),
});
const ans = (n, value) => ({
  decisionKey: `memory.relevance.v1#c${n}`, validationStatus: 'valid', value,
});

describe('resolveLaneFlags', () => {
  it('both lanes are off with no config', () => {
    expect(resolveLaneFlags({})).toMatchObject({ vector: false, rerank: false });
  });
  it('vector enabled by config, rerank only at canary/default stage', () => {
    const f = resolveLaneFlags({ memory: { recall: { vector: { enabled: true }, rerank: { stage: 'shadow' } } } });
    expect(f.vector).toBe(true);
    expect(f.rerank).toBe(false);
    expect(resolveLaneFlags({ memory: { recall: { rerank: { stage: 'canary' } } } }).rerank).toBe(true);
  });
});

describe('rerankHits', () => {
  const hits = [hit('a', 'alpha'), hit('b', 'beta'), hit('c', 'gamma')];
  it('moves confirmed candidates first, drops none', async () => {
    const out = await rerankHits(hits, 'q', { client: stubClient([ans(1, 0), ans(2, 0), ans(3, 1)]) });
    expect(out.hits.map((h) => h.id)).toEqual(['c', 'a', 'b']);
    expect(out.meta.applied).toBe(true);
  });
  it('keeps the BM25 order on timeout', async () => {
    const slow = { requestBatch: () => new Promise(() => {}) };
    const out = await rerankHits(hits, 'q', { client: slow, timeoutMs: 20 });
    expect(out.hits).toBe(hits);
    expect(out.meta).toMatchObject({ status: 'timeout', applied: false });
  });
  it('keeps the BM25 order on a thrown client, an unavailable outcome and invalid answers', async () => {
    const thrown = await rerankHits(hits, 'q', { client: { requestBatch: async () => { throw new Error('x'); } } });
    expect(thrown.hits).toBe(hits);
    const down = await rerankHits(hits, 'q', { client: stubClient([], 'unavailable') });
    expect(down.hits).toBe(hits);
    const bad = await rerankHits(hits, 'q', {
      client: stubClient([{ decisionKey: 'memory.relevance.v1#c1', validationStatus: 'invalid', value: null }]),
    });
    expect(bad.hits).toBe(hits);
  });
  it('only sends truncated note text', async () => {
    let sent;
    const client = { requestBatch: async (b) => { sent = b; return { status: 'accepted', answers: [] }; } };
    await rerankHits([hit('a', 'x'.repeat(900)), hit('b', 'y')], 'q', { client });
    expect(sent.questions[0].instruction.length).toBeLessThan(600);
  });
});

describe('vector lane', () => {
  const docs = [doc('d1', 'subagent usage is automatic but narrow'), doc('d2', 'release publishing checklist')];
  const provider = { embed: async (t) => (/agent|helper/.test(t) ? [1, 0] : [0, 1]) };
  it('ranks by cosine and fuses with BM25 by RRF', async () => {
    const ids = await vectorRanking(docs, 'spawn helper agents', { provider });
    expect(ids[0]).toBe('d1');
    const fused = fuseVector([hit('d2', 'x')], ids, new Map(docs.map((d) => [d.id, d])), { weight: 1 });
    expect(fused.map((h) => h.id).sort()).toEqual(['d1', 'd2']);
  });
  it('a failing provider leaves the BM25 hits untouched', async () => {
    const ids = await vectorRanking(docs, 'q', { provider: { embed: async () => { throw new Error('down'); } } });
    expect(ids).toEqual([]);
    const hits = [hit('d2', 'x')];
    expect(fuseVector(hits, ids, new Map())).toBe(hits);
  });
});

describe('applyRecallLanes', () => {
  const config = { memory: { recall: { vector: { enabled: true }, rerank: { stage: 'default' } } } };
  it('abstention stays abstention with both lanes on', async () => {
    const out = await applyRecallLanes({
      config, query: 'q', docs: [doc('d1', 'agent')], hits: [], projectRoot: '/nonexistent',
      deps: { provider: { embed: async () => [1] }, client: stubClient([ans(1, 1)]) },
    });
    expect(out.hits).toEqual([]);
  });
  it('is a no-op with both lanes off', async () => {
    const hits = [hit('a', 'x')];
    const out = await applyRecallLanes({ config: {}, query: 'q', docs: [], hits });
    expect(out.hits).toBe(hits);
  });
});

describe('file-naming queries (3.5.5)', () => {
  const filler = Array.from({ length: 8 }, (_, i) => doc(`f${i}`, `unrelated filler note number ${i} about releases`));
  it('abstains when no note names the file', () => {
    const docs = [...filler, doc('x', 'storage root resolution lives in a helper module and resolves paths')];
    expect(rankDocs(docs, 'how does userPaths.js resolve the storage root').abstained).toBe(true);
  });
  it('returns the note that names the file and covers the question', () => {
    const docs = [...filler, doc('y', 'userPaths.js resolves the storage root from the home directory')];
    expect(rankDocs(docs, 'how does userPaths.js resolve the storage root').ranked[0]?.doc.id).toBe('y');
  });
  it('a single leftover word does not hide the note naming the file', () => {
    const docs = [...filler, doc('z', 'configSync.test.js enforces that docs never restate config values')];
    expect(rankDocs(docs, 'what does configSync.test.js check').ranked[0]?.doc.id).toBe('z');
  });
});
