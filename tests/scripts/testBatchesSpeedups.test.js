import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { buildInventory, planBatches, verifyPlan, compileCacheEnv, DEFAULTS } from '../../template_project/.claude/ukit/index/test-batches.mjs';

function lcg(seed) { let s = seed; return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
const lpt = (ms, W) => { const l = Array(W).fill(0); for (const m of [...ms].sort((a, b) => b - a)) { l.sort((a, b) => a - b); l[0] += m; } return Math.max(...l); };

function fixture(n, seed) {
  const rnd = lcg(seed);
  const files = Array.from({ length: n }, (_, i) => `t/f${i}.test.js`);
  const history = { files: Object.fromEntries(files.map((f) => [f, { ms: Math.round(Math.exp(6 + rnd() * 3.5)), isolatedPeakMb: 150 }])) };
  return { inv: buildInventory({ files, tests: null }), history, files };
}

describe('test-batches lane-balanced packing (W>1)', () => {
  for (const W of [4, 8]) {
    it(`W=${W}: every file once, within file cap, tail overhead small`, () => {
      const { inv, history } = fixture(300, 7);
      const batches = planBatches(inv, { history, workers: W, batchFiles: DEFAULTS.batchFiles });
      expect(verifyPlan(inv, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
      for (const b of batches) expect(b.files.length).toBeLessThanOrEqual(DEFAULTS.batchFiles * W);
      let cost = 0; const all = [];
      for (const b of batches) { const ms = b.files.map((f) => history.files[f].ms); all.push(...ms); cost += lpt(ms, b.workers ?? 1); }
      // previous packing measured +25 % over the ideal shared queue; lane balancing must stay clearly below.
      expect(cost / lpt(all, W) - 1).toBeLessThan(0.18);
    });
  }

  it('workers=1 plan has no estMs/workers fields (unchanged)', () => {
    const { inv, history } = fixture(40, 3);
    expect(planBatches(inv, { history }).every((b) => b.workers === undefined)).toBe(true);
  });
});

describe('compileCacheEnv', () => {
  const ctx = { root: path.join(path.sep, 'proj') };
  it('sets a per-project cache dir for node adapters', () => {
    for (const name of ['vitest', 'jest']) {
      expect(compileCacheEnv(ctx, { name }, {})).toEqual({ NODE_COMPILE_CACHE: path.join(ctx.root, '.ukit', 'storage', 'cache', 'node-compile') });
    }
  });
  it('is empty for pytest/cargo, a user-set value, or the opt-out', () => {
    expect(compileCacheEnv(ctx, { name: 'pytest' }, {})).toEqual({});
    expect(compileCacheEnv(ctx, { name: 'cargo' }, {})).toEqual({});
    expect(compileCacheEnv(ctx, { name: 'vitest' }, { NODE_COMPILE_CACHE: '/x' })).toEqual({});
    expect(compileCacheEnv(ctx, { name: 'vitest' }, { UKIT_NODE_COMPILE_CACHE: '0' })).toEqual({});
  });
});
