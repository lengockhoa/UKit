import { describe, expect, it } from 'vitest';

import { createIndex } from '../../src/core/memory/recordIndex.js';

function record(id, text, { type = 'derived_fact', confidence = 1, created_at = 1000, ...rest } = {}) {
  return {
    id,
    type,
    scope: 'repo',
    status: 'active',
    text,
    provenance: '',
    confidence,
    created_at,
    project_id: 'demo-project',
    ...rest,
  };
}

// Scan mirror of retrieval.js scoreRecord semantics — the index must agree
// with this on candidate sets and ranking, never replace it.
function scanRankedIds(records, queryTokens, limit = 10) {
  const weights = { project_rule: 7, derived_fact: 5, procedure: 5, episode: 3 };
  const tokenize = (text) => String(text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t && t.length > 1);
  const score = (rec) => {
    const typeWeight = weights[rec.type] ?? 1;
    if (queryTokens.length === 0) return typeWeight * Math.max(0.1, rec.confidence ?? 1);
    const recTokens = new Set(tokenize(`${rec.text ?? ''} ${rec.provenance ?? ''}`));
    let matched = 0;
    for (const t of queryTokens) if (recTokens.has(t)) matched += 1;
    if (matched === 0) return 0;
    const recency = rec.created_at > 0 ? Math.min(1, rec.created_at / Date.now()) : 0;
    return typeWeight * matched * Math.max(0.1, rec.confidence ?? 1) + recency;
  };
  return records
    .map((rec) => ({ rec, s: score(rec) }))
    .filter((e) => e.s > 0)
    .sort((a, b) => b.s - a.s
      || (b.rec.created_at ?? 0) - (a.rec.created_at ?? 0)
      || String(b.rec.text ?? '').localeCompare(String(a.rec.text ?? '')))
    .slice(0, limit)
    .map((e) => e.rec.id);
}

describe('recordIndex', () => {
  it('case 1: build + query on known records returns correct ranked ids with score>0 only', () => {
    const records = [
      record('r-rule', 'always run lintfix before committing', { type: 'project_rule' }),
      record('r-ep', 'touched lintfix config once', { type: 'episode' }),
      record('r-unrelated', 'database migration notes', { type: 'derived_fact' }),
    ];
    const index = createIndex();
    index.build(records, { generation: 3 });

    const hits = index.query(['lintfix'], { limit: 10 });

    expect(hits.map((h) => h.id)).toEqual(['r-rule', 'r-ep']);
    expect(hits.every((h) => h.score > 0)).toBe(true);
    expect(hits.map((h) => h.id)).not.toContain('r-unrelated');
    expect(index.stats().generation).toBe(3);
    expect(index.stats().records).toBe(3);
  });

  it('case 2: index.query candidate set matches lexical scan over same records+tokens', () => {
    const corpus = [
      record('a', 'postgres auth uses scram tokens'),
      record('b', 'auth tokens expire quickly', { type: 'procedure' }),
      record('c', 'unrelated cooking recipe'),
      record('d', 'postgres replication lag runbook', { type: 'project_rule' }),
      record('e', 'scram postgres auth', { type: 'episode' }),
    ];
    const index = createIndex();
    index.build(corpus, { generation: 1 });

    const tokens = ['postgres', 'auth'];
    const indexIds = index.query(tokens, { limit: 10 }).map((h) => h.id).sort();
    const scanIds = scanRankedIds(corpus, tokens, 10).sort();

    expect(indexIds).toEqual(scanIds);
    expect(indexIds).toEqual(['a', 'b', 'd', 'e'].sort());
  });

  it('case 3: invalidate(G+1) after build at G updates generation and serves no stale hits', () => {
    const index = createIndex();
    index.build([record('r1', 'alpha beta gamma')], { generation: 5 });

    index.invalidate(6);

    expect(index.stats().generation).toBe(6);
    expect(index.query(['alpha'], { limit: 10 })).toEqual([]);
  });

  it('case 4: build over maxRecords evicts lowest-score records, stays within caps, still queries', () => {
    const records = [];
    for (let i = 0; i < 20; i += 1) {
      records.push(record(`low-${i}`, `filler token${i} padding`, {
        type: 'episode', confidence: 0.1, created_at: 1,
      }));
    }
    records.push(record('high', 'filler important anchor', {
      type: 'project_rule', confidence: 1, created_at: Date.now(),
    }));

    const index = createIndex({ maxRecords: 10, maxPostings: 100 });
    index.build(records, { generation: 2 });

    const stats = index.stats();
    expect(stats.records).toBeLessThanOrEqual(10);
    expect(stats.postings).toBeLessThanOrEqual(100);
    expect(stats.evicted).toBeGreaterThan(0);

    const hits = index.query(['filler'], { limit: 50 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.length).toBeLessThanOrEqual(10);
    expect(hits[0].id).toBe('high');
  });

  it('case 5: query on empty index or empty tokens returns [] without throwing', () => {
    const index = createIndex();
    expect(index.query(['anything'], { limit: 10 })).toEqual([]);

    index.build([record('r1', 'alpha beta')], { generation: 1 });
    expect(index.query([], { limit: 10 })).toEqual([]);
    expect(index.query(['missing-token'], { limit: 10 })).toEqual([]);
  });
});
