import { describe, it, expect } from 'vitest';

import {
  buildSubagentContext,
  contextPackToCandidates,
} from '../../../src/core/agentRuntime/context.js';

// TASK-B3 (PLAN-ENDUR-B §B3): pack → delegation candidates integration.
// Case 6 of the plan (existing context.test.js + contextManifest.test.js stay
// green unmodified) is covered by the Verification Commands run, not here.

const NOW = 1_700_000_000_000;

const contract = (over = {}) => ({
  version: 1,
  id: 'contract-b3',
  objective: 'fix the cache invalidation race',
  scope: { include: ['src/cache/**'], exclude: ['src/billing/**'] },
  constraints: ['never log raw user tokens'],
  expectedOutput: 'patch plus vitest output',
  role: 'reasoner',
  ...over,
});

const packFixture = (over = {}) => ({
  ok: true,
  files: [
    {
      path: 'src/cache/store.js',
      reason: 'target',
      outline: [
        { line: 10, name: 'invalidate', type: 'function', signature: 'invalidate(key)' },
        { line: 22, name: 'CacheStore', type: 'class', signature: null },
      ],
      bytes: 120,
    },
    {
      path: 'tests/core/cache/store.test.js',
      reason: 'related-test',
      outline: [],
      bytes: 40,
    },
  ],
  truncated: false,
  overBudget: false,
  stale: false,
  fallback: null,
  bytes: 160,
  fingerprint: { fileCount: 2, newestMtimeMs: 1, digest: 'abc' },
  ...over,
});

const run = (candidates, over = {}) =>
  buildSubagentContext({ taskContract: contract(), candidates, now: NOW, ...over });

describe('contextPackToCandidates', () => {
  it('case 1: maps each pack file to a non-required evidence candidate (ref pack:<path>, provenance context-pack)', () => {
    const pack = packFixture();
    const candidates = contextPackToCandidates(pack, { now: NOW });

    expect(candidates.map((c) => c.ref)).toEqual([
      'pack:src/cache/store.js',
      'pack:tests/core/cache/store.test.js',
    ]);
    for (const c of candidates) {
      expect(c.required).toBe(false);
      expect(c.kind).toBe('evidence');
      expect(c.provenance).toBe('context-pack');
      expect(typeof c.content).toBe('string');
      expect(c.content.length).toBeGreaterThan(0);
      expect(c.observedAt).toBe(NOW);
      expect(typeof c.ttlMs).toBe('number');
    }
    // deterministic text from path/reason/outline
    const first = candidates[0];
    expect(first.content).toContain('src/cache/store.js');
    expect(first.content).toContain('target');
    expect(first.content).toContain('invalidate');
    expect(first.content).toContain('CacheStore');
    // determinism: same inputs → byte-identical candidates
    expect(JSON.stringify(contextPackToCandidates(pack, { now: NOW }))).toBe(
      JSON.stringify(candidates),
    );
    // malformed pack degrades to an empty mapping, never throws
    expect(contextPackToCandidates(null, { now: NOW })).toEqual([]);
    expect(contextPackToCandidates({ files: 'nope' }, { now: NOW })).toEqual([]);
  });

  it('case 2: tight budgetTokens excludes excess pack candidates over_budget, required contract items kept', async () => {
    const candidates = contextPackToCandidates(packFixture(), { now: NOW });
    const res = await run(candidates, { budgetTokens: 1 });

    expect(res.ok).toBe(true);
    const objective = res.manifest.items.find((i) => i.ref === 'contract:objective');
    expect(objective.included).toBe(true);
    expect(res.manifest.overBudget).toBe(true);
    const packItems = res.manifest.items.filter((i) => i.ref.startsWith('pack:'));
    expect(packItems.length).toBeGreaterThan(0);
    for (const i of packItems) {
      expect(i.included).toBe(false);
      expect(i.reason).toBe('over_budget');
    }
  });

  it('case 3: identical pack content mapped twice collapses with lineage (sourceRefs + duplicate exclusion)', async () => {
    const candidates = [
      ...contextPackToCandidates(packFixture(), { now: NOW }),
      ...contextPackToCandidates(packFixture(), { now: NOW }),
    ];
    const res = await run(candidates);

    expect(res.ok).toBe(true);
    const includedCopies = res.manifest.items.filter(
      (i) => i.ref === 'pack:src/cache/store.js' && i.included,
    );
    expect(includedCopies).toHaveLength(1);
    expect(includedCopies[0].sourceRefs).toEqual(['pack:src/cache/store.js']);
    const dup = res.manifest.items.find(
      (i) => i.ref === 'pack:src/cache/store.js' && i.reason === 'duplicate',
    );
    expect(dup.included).toBe(false);
    expect(dup.detail).toBe('of:pack:src/cache/store.js');
    // contextRefs stay unique
    expect(res.contextRefs.filter((r) => r === 'pack:src/cache/store.js')).toHaveLength(1);
  });

  it('case 4: no pack passed — manifest identical to current behavior (deterministic, no pack refs)', async () => {
    const baseline = [{ ref: 'ev-1', content: 'evidence text', provenance: 'fixture' }];
    const a = await run(baseline);
    const b = await run(baseline);

    expect(a.ok).toBe(true);
    expect(JSON.stringify(a.manifest)).toBe(JSON.stringify(b.manifest));
    expect(a.manifest.enforcement).toBe('advisory');
    expect(a.contextRefs).toContain('contract:objective');
    expect(a.contextRefs).toContain('ev-1');
    expect(a.contextRefs.some((r) => String(r).startsWith('pack:'))).toBe(false);
  });

  it('case 5: sensitive pack path excluded redacted; stale/fallback pack mapped but not presented as fresh', async () => {
    const sensitive = contextPackToCandidates(
      packFixture({ files: [{ path: 'config/.env.local', reason: 'target', outline: [], bytes: 10 }] }),
      { now: NOW },
    );
    expect(sensitive[0].ref).toBe('pack:config/.env.local');
    expect(sensitive[0].sensitivity).toBe('sensitive');
    const resS = await run(sensitive);
    const sItem = resS.manifest.items.find((i) => i.ref === 'pack:config/.env.local');
    expect(sItem.included).toBe(false);
    expect(sItem.reason).toBe('redacted');

    const stale = contextPackToCandidates(packFixture({ stale: true }), { now: NOW });
    expect(stale.length).toBeGreaterThan(0);
    for (const c of stale) {
      expect(c.observedAt).toBe(0);
      expect(c.ttlMs).toBe(0);
    }
    const resStale = await run(stale);
    const staleItems = resStale.manifest.items.filter((i) => i.ref.startsWith('pack:'));
    expect(staleItems.length).toBeGreaterThan(0);
    for (const i of staleItems) {
      expect(i.included).toBe(false);
      expect(i.reason).toBe('stale');
    }

    const fallback = contextPackToCandidates(
      packFixture({ fallback: 'path-only', stale: false }),
      { now: NOW },
    );
    expect(fallback[0].observedAt).toBe(0);
    const resF = await run(fallback);
    const fallbackItems = resF.manifest.items.filter((i) => i.ref.startsWith('pack:'));
    expect(fallbackItems.length).toBeGreaterThan(0);
    for (const i of fallbackItems) {
      expect(i.included).toBe(false);
      expect(i.reason).toBe('stale');
    }
  });

  it('case 5b: every sensitive class (credentials, .npmrc, .aws, .gnupg, jks/keystore) is redacted (review fix)', async () => {
    const paths = ['credentials.json', '.npmrc', 'home/.aws/config', 'home/.gnupg/pubring.kbx', 'deploy/app.jks', 'deploy/app.keystore'];
    const cands = contextPackToCandidates(
      packFixture({ files: paths.map((path) => ({ path, reason: 'target', outline: [], bytes: 5 })) }),
      { now: NOW },
    );
    for (const c of cands) expect(c.sensitivity).toBe('sensitive');
    const res = await run(cands);
    for (const p of paths) {
      const item = res.manifest.items.find((i) => i.ref === `pack:${p}`);
      expect(item.included).toBe(false);
      expect(item.reason).toBe('redacted');
    }
  });
});
