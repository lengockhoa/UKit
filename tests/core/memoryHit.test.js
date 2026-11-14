import { describe, expect, it } from 'vitest';

import { buildMemoryHit, rankHits } from '../../src/core/memory/memoryHit.js';
import { LEGACY_SCOPE_MATCH, RECORD_TYPE_WEIGHTS } from '../../src/core/memory/retrieval.js';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function record(id, text, {
  type = 'derived_fact',
  scope = 'repo',
  status = 'active',
  created_at = NOW - DAY,
  project_id = 'demo-project',
  evidence = [],
  ...rest
} = {}) {
  return {
    id, type, scope, status, text, provenance: 'manual',
    created_at, project_id, evidence, ...rest,
  };
}

const CTX = { projectId: 'demo-project', includeUser: true, now: NOW };

describe('buildMemoryHit', () => {
  it('1. evidenced record → citation, max observedAt, compat fields', () => {
    const rec = record('mem_a', 'prefer pnpm over npm', {
      evidence: [
        { kind: 'file', locator: 'src/a.js', observed_at: 100 },
        { kind: 'command', locator: 'pnpm test', observed_at: 200 },
      ],
    });
    const hit = buildMemoryHit(rec, { score: 3, reasons: ['lexical'] });
    expect(hit.citation).toEqual({ kind: 'file', locator: 'src/a.js', observedAt: 100 });
    expect(hit.observedAt).toBe(200);
    expect(hit.summary).toBe(hit.snippet);
    expect(hit.source).toBe('derived_fact');
    expect(hit.timestamp).toBe(rec.created_at);
    expect(hit.projectId).toBe('demo-project');
    expect(hit.relevanceScore).toBe(3);
    expect(hit.reasons).toEqual(['lexical']);
    expect(hit.freshness).toBeNull();
    expect(hit.revision).toBe(1);
  });

  it('2. record without evidence → citation null, observedAt = created_at', () => {
    const hit = buildMemoryHit(record('mem_b', 'no evidence here'));
    expect(hit.citation).toBeNull();
    expect(hit.observedAt).toBe(hit.timestamp);
  });

  it('3. evidence entries all lacking locator → citation null', () => {
    const rec = record('mem_c', 'locatorless', {
      evidence: [{ kind: 'manual', observed_at: 50 }],
    });
    expect(buildMemoryHit(rec).citation).toBeNull();
  });

  it('snippet truncates to 160 chars', () => {
    const hit = buildMemoryHit(record('mem_s', 'x'.repeat(300)));
    expect(hit.snippet.length).toBe(160);
  });
});

describe('rankHits', () => {
  it('4. mixed corpus → eligible-only, lexical BM25 only (no recency/type composite)', () => {
    const records = [
      // eligible, evidenced, recent project_rule matching query
      record('mem_rule', 'always run lint before commit', {
        type: 'project_rule', created_at: NOW - 1000,
        evidence: [{ kind: 'file', locator: 'x.js', observed_at: NOW - 500 }],
      }),
      // eligible, no evidence, old episode matching query
      record('mem_ep', 'always run lint before commit', {
        type: 'episode', created_at: NOW - 400 * DAY,
      }),
      // ineligible (stale status) matching query
      record('mem_stale', 'always run lint before commit', { status: 'stale' }),
      // eligible but unrelated text
      record('mem_other', 'unrelated topic entirely'),
    ];
    const hits = rankHits(records, {
      queryTokens: ['lint', 'commit'], eligibleCtx: CTX, policy: {}, now: NOW,
    });
    const ids = hits.map((h) => h.id);
    expect(ids).not.toContain('mem_stale');
    expect(ids).not.toContain('mem_other');
    expect(ids).toContain('mem_rule');
    expect(ids).toContain('mem_ep');
    // Same text: age and evidence add nothing, the multiplicative type prior
    // alone puts the curated rule above the episode.
    expect(ids.indexOf('mem_rule')).toBeLessThan(ids.indexOf('mem_ep'));
    const rule = hits.find((h) => h.id === 'mem_rule');
    const ep = hits.find((h) => h.id === 'mem_ep');
    expect(rule.relevanceScore / ep.relevanceScore).toBeCloseTo(1.2, 5);
    for (const hit of hits) expect(hit.reasons.length).toBeGreaterThan(0);
  });

  it('5. high-confidence ineligible record never promoted', () => {
    const records = [
      record('mem_stale', 'lint commit', { status: 'stale', confidence: 1.0 }),
      record('mem_ok', 'lint commit', { confidence: 0.1 }),
    ];
    const hits = rankHits(records, {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW,
    });
    expect(hits.map((h) => h.id)).toEqual(['mem_ok']);
  });

  it('6. duplicate ids → one hit per id', () => {
    const rec = record('mem_dup', 'lint commit');
    const hits = rankHits([rec, { ...rec }], {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW,
    });
    expect(hits).toHaveLength(1);
  });

  it('7. requested-scope narrowing matches LEGACY_SCOPE_MATCH semantics', () => {
    const records = [
      record('mem_user', 'lint commit', { scope: 'user', project_id: null }),
      record('mem_repo', 'lint commit', { scope: 'repo' }),
      record('mem_task', 'lint commit', { scope: 'task' }),
      record('mem_ep', 'lint commit', { type: 'episode', scope: 'session' }),
    ];
    const user = rankHits(records, {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, scope: 'user', now: NOW,
    }).map((h) => h.id);
    const project = rankHits(records, {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, scope: 'project', now: NOW,
    }).map((h) => h.id);
    expect(user).toEqual(['mem_user']);
    expect(project.sort()).toEqual(['mem_repo', 'mem_task']);
    // parity: narrowing delegates to the shared LEGACY_SCOPE_MATCH table
    expect(LEGACY_SCOPE_MATCH.user(records[0])).toBe(true);
    expect(LEGACY_SCOPE_MATCH.project(records[1])).toBe(true);
  });

  it('8. reasons collect contributing signals', () => {
    const rec = record('mem_r', 'lint commit', {
      type: 'project_rule', created_at: NOW - 1000,
      evidence: [{ kind: 'file', locator: 'x.js', observed_at: NOW }],
    });
    const [hit] = rankHits([rec], {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW,
    });
    expect(hit.reasons).toContain('lexical');
    expect(hit.reasons).toContain('type:project_rule');
    expect(hit.reasons).toContain('evidence');
    expect(hit.reasons).not.toContain('recency');
  });

  it('9. empty corpus / empty query tokens → []', () => {
    expect(rankHits([], {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW,
    })).toEqual([]);
    expect(rankHits([record('m', 'lint')], {
      queryTokens: [], eligibleCtx: CTX, policy: {}, now: NOW,
    })).toEqual([]);
    expect(rankHits([record('m', 'lint', { status: 'stale' })], {
      queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW,
    })).toEqual([]);
  });

  it('10. pure + deterministic: identical output on repeat, no fs import', async () => {
    const records = [record('a', 'lint commit'), record('b', 'lint commit', { type: 'episode' })];
    const args = { queryTokens: ['lint'], eligibleCtx: CTX, policy: {}, now: NOW };
    expect(rankHits(records, args)).toEqual(rankHits(records, args));
    const src = await import('node:fs/promises').then((fs) =>
      fs.readFile(new URL('../../src/core/memory/memoryHit.js', import.meta.url), 'utf8'));
    expect(src).not.toMatch(/from 'node:fs|require\('fs|from 'fs'/);
    expect(src).not.toContain('confidence');
  });

  it('parity: RECORD_TYPE_WEIGHTS shared export unchanged', () => {
    expect(RECORD_TYPE_WEIGHTS).toEqual({
      project_rule: 7, derived_fact: 5, procedure: 5, episode: 3,
    });
  });
});
