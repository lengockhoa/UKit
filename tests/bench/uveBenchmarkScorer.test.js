import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyChange, classifyFile, countAnchor, nearestRank, score, wilson, grepBaseline, importBaseline, changedTokens, summarizeTiming } from '../../scripts/bench/uve-benchmark.mjs';

const pass = { state: 'pass', tests: 3, failed: [] };
const fail = { state: 'fail', tests: 3, failed: [{ title: 't', message: 'm' }] };

describe('uve-benchmark scorer', () => {
  it('nearestRank uses the smallest value covering p% (strict 600 s target is the caller’s)', () => {
    expect(nearestRank([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(nearestRank([5, 1, 3, 2, 4], 95)).toBe(5);
    expect(nearestRank(Array.from({ length: 20 }, (_, i) => i + 1), 95)).toBe(19);
    expect(nearestRank([], 95)).toBeNull();
  });

  it('wilson interval brackets the point estimate and handles 0/n', () => {
    const [lo, hi] = wilson(0, 10);
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThan(0.25);
    expect(wilson(0, 0)).toBeNull();
  });

  it('anchor must match exactly once and JSON edits must stay valid', () => {
    expect(countAnchor('a b a', 'a')).toBe(2);
    expect(() => applyChange('a b a', { path: 'x.js', from: 'a', to: 'c' })).toThrow(/2 times/);
    expect(() => applyChange('{"a": 1}', { path: 'x.json', from: '1}', to: '1' })).toThrow();
    expect(applyChange('{"a": 1}', { path: 'x.json', from: '1', to: '2' })).toBe('{"a": 2}');
  });

  it('classifies file outcomes into the protocol states', () => {
    expect(classifyFile({ role: 'positive', base: pass, first: fail, restored: pass, mechanismClass: 'runtime' })).toBe('verified-behavioral-failure');
    expect(classifyFile({ role: 'positive', base: pass, first: fail, restored: pass, mechanismClass: 'parity' })).toBe('verified-consistency-failure');
    expect(classifyFile({ role: 'positive', base: pass, first: pass, retry: pass, restored: pass })).toBe('mutation-survived');
    expect(classifyFile({ role: 'positive', base: fail, first: fail, restored: fail })).toBe('baseline-failure');
    expect(classifyFile({ role: 'positive', base: pass, first: { state: 'collection-error', failed: [] }, restored: pass })).toBe('wrong-failure');
    expect(classifyFile({ role: 'positive', base: pass, first: fail, restored: fail })).toBe('flaky');
    expect(classifyFile({ role: 'positive', base: pass, first: pass, retry: fail, restored: pass })).toBe('flaky');
    expect(classifyFile({ role: 'negative', base: pass, first: pass, restored: pass })).toBe('observed-negative');
    expect(classifyFile({ role: 'negative', base: pass, first: fail, retry: fail, restored: pass })).toBe('negative-failed');
    expect(classifyFile({ role: 'positive', base: pass, first: { state: 'timeout', failed: [] }, restored: pass })).toBe('timeout');
  });

  it('scores detection, false greens, recall, witnesses and negatives with numerators/denominators', () => {
    const manifest = { cases: [
      { id: 'a', split: 'blind', mechanismGroup: 'G1', mechanismClass: 'runtime' },
      { id: 'b', split: 'blind', mechanismGroup: 'G1', mechanismClass: 'runtime' },
      { id: 'n', split: 'blind', mechanismGroup: 'G2', mechanismClass: 'runtime' },
    ] };
    const ledger = { cases: [
      { id: 'a', files: { 't1': { role: 'positive', state: 'verified-behavioral-failure' }, 't2': { role: 'discovery', state: 'discovered-failure' } } },
      { id: 'b', files: { 't3': { role: 'positive', state: 'verified-consistency-failure' } } },
      { id: 'n', files: { 't4': { role: 'negative', state: 'observed-negative' } } },
    ] };
    const selections = { cases: [{ id: 'a', selected: ['t1'] }, { id: 'b', selected: ['t9'] }, { id: 'n', selected: ['t4'] }] };
    const universe = ['t1', 't2', 't3', 't4', 't9'];
    const durations = new Map(universe.map((f) => [f, 100]));
    const s = score({ manifest, ledger, selections, durations, universe });
    expect(s.summary.uve.changeLevelDetection).toMatchObject({ k: 1, n: 2 });
    expect(s.summary.uve.falseGreens).toBe(1);
    expect(s.summary.uve.failureLevelRecall).toMatchObject({ k: 1, n: 3 });
    expect(s.summary.uve.witnessCoverage).toMatchObject({ k: 1, n: 2 });
    expect(s.summary.uve.knownNegativeSelections).toMatchObject({ k: 1, n: 1 });
    expect(s.summary.uve.misses.find((m) => m.id === 'b')).toMatchObject({ falseGreen: true, missed: ['t3'] });
    expect(s.summary.selectAll.changeLevelDetection).toMatchObject({ k: 2, n: 2 });
    expect(s.summary.selectAll.meanCostRatio).toBe(1);
    expect(s.byGroup.G1).toMatchObject({ failingChanges: 2, uveDetected: 1 });
  });

  it('a case without verified failures is not a detection denominator', () => {
    const s = score({ manifest: { cases: [{ id: 'x', mechanismGroup: 'G' }] }, ledger: { cases: [{ id: 'x', files: { t: { role: 'positive', state: 'mutation-survived' } } }] }, selections: { cases: [{ id: 'x', selected: [] }] }, universe: ['t'] });
    expect(s.summary.uve.changeLevelDetection).toMatchObject({ k: 0, n: 0, rate: null });
    expect(s.summary.uve.falseGreens).toBe(0);
  });

  it('timing summary is self-sufficient: phases, batches, baseline-aware detection, raw sha inventory', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uvb-sum-'));
    try {
      fs.mkdirSync(path.join(dir, 'run'));
      const summary = { verdict: 'FAIL', exitCode: 1, workers: 3, durationMs: 900, inventory: { files: 3, tests: 9 }, counts: { passed: 7, failed: 2 }, batches: { planned: 2, completed: 2, incomplete: [], notRun: [] }, batchDetail: [{ durationMs: 400 }, { durationMs: 500 }], fileResults: { 'tests/a.test.js': { failed: 1 }, 'tests/hooks/blockDangerous.test.js': { failed: 1 }, 'tests/c.test.js': { failed: 0 } } };
      fs.writeFileSync(path.join(dir, 'run', 'summary.json'), JSON.stringify(summary));
      const t = { indexMs: 10, planMs: 20, runWallMs: 1000, change: { kind: 'benchmark-case', id: 'x' } };
      const ledger = { cases: [{ id: 'x', files: { 'tests/a.test.js': { state: 'verified-behavioral-failure' } } }] };
      const s = summarizeTiming(t, dir, ledger);
      expect(s.phases).toMatchObject({ endToEndMs: 1030, suiteMs: 900, runOverheadMs: 100 });
      expect(s.batches).toMatchObject({ planned: 2, completed: 2, durationMs: { sum: 900, max: 500 } });
      expect(s.baselineFailing).toEqual(['tests/hooks/blockDangerous.test.js']);
      expect(s.detection).toMatchObject({ detected: true, expectedFound: ['tests/a.test.js'], observedNewFailing: ['tests/a.test.js'] });
      expect(s.raw.files).toBe(1);
      expect(s.raw.inventory[0]).toMatchObject({ path: 'run/summary.json', sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
      const rev = summarizeTiming({ ...t, change: { kind: 'revert-source-of-commit' } }, dir);
      expect(rev.detection).toMatchObject({ detected: true, observedNewFailing: ['tests/a.test.js'] });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('baselines: grep uses removed tokens and file stem; import uses tests-map incl. live mirror', () => {
    const change = { path: 'template_project/.claude/hooks/guard.mjs', from: "env: 'UKIT_X_NAME'", to: "env: 'UKIT_X'" };
    expect(changedTokens(change)).toEqual(['guard', 'UKIT_X_NAME']);
    const texts = { 'tests/a.test.js': 'UKIT_X_NAME', 'tests/b.test.js': 'nothing', 'tests/c.test.js': 'guard.mjs' };
    expect(grepBaseline({ universe: Object.keys(texts), readTest: (f) => texts[f], change })).toEqual(['tests/a.test.js', 'tests/c.test.js']);
    const testsMap = new Map([['.claude/hooks/guard.mjs', ['tests/b.test.js', 'tests/zz.test.js']]]);
    expect(importBaseline({ testsMap, change, universe: Object.keys(texts) })).toEqual(['tests/b.test.js']);
  });
});
