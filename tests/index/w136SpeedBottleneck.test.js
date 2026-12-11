// @test-size medium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { benchReuseDecision, isolationPolicy, REUSE_MIN_SPEEDUP_RATIO } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { buildInventory, parseTimingText } from '../../template_project/.claude/ukit/index/test-speed-audit.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w136-')); dirs.push(d); return d; };
const put = (root, rel, body) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); };

describe('V5-15 extra caching or reuse is adopted only from measured workflow impact', () => {
  // V5-15 #193 #404
  it('reuse is adopted only when its best time beats the per-batch best by the required ratio, and the speedup is reported', () => {
    const fast = benchReuseDecision({ batchMs: [1000, 1100], reuseMs: [700, 750] });
    expect(fast).toMatchObject({ persistentReuse: true, bestBatchMs: 1000, bestReuseMs: 700, speedupVsBatch: 1.43 });
    const slight = benchReuseDecision({ batchMs: [1000], reuseMs: [900] });
    expect(slight.persistentReuse).toBe(false);
    expect(slight.reason).toContain('is not >=20% faster');
    expect(REUSE_MIN_SPEEDUP_RATIO).toBe(0.8);
  });

  // V5-15 #193
  it('a faster reuse that changes outcomes or order behaviour is rejected with the observed differences', () => {
    const r = benchReuseDecision({ batchMs: [1000], reuseMs: [500], orderDiffs: { reuseVsFresh: ['a > b'], reuseForwardVsReversed: [] } });
    expect(r.persistentReuse).toBe(false);
    expect(r.reason).toContain('order/isolation dependence observed (1 outcome differences vs fresh');
    expect(benchReuseDecision({ batchMs: [1000], reuseMs: [500], batchCode: 0, reuseCodes: [0, 1] }).persistentReuse).toBe(false);
  });

  // V5-15 #193
  it('with no measurement for both modes the benefit is unverified and reuse stays off', () => {
    expect(benchReuseDecision({ batchMs: [1000], reuseMs: [] })).toMatchObject({ persistentReuse: false, speedupVsBatch: null });
    expect(benchReuseDecision({ batchMs: [NaN], reuseMs: [1] }).reason).toContain('unverified');
  });

  // V5-15 #193
  it('the isolation policy needs bench evidence: without it, or with rejecting evidence, every batch stays a fresh process', () => {
    expect(isolationPolicy('vitest', {}).mode).toBe('fresh-process-batch');
    const rejected = isolationPolicy('vitest', { evidence: { decision: benchReuseDecision({ batchMs: [1000], reuseMs: [950] }) } });
    expect(rejected.mode).toBe('fresh-process-batch');
    expect(rejected.reasons.join(' ')).toContain('bench evidence rejects reuse');
  });
});

describe('V5-15 the selected improvement is ranked by the observed bottleneck', () => {
  const SPAWN_FILE = [
    "import { it } from 'vitest';", "import { spawnSync } from 'node:child_process';",
    "it('a', () => { spawnSync('node', ['-v']); });", "it('b', () => { spawnSync('node', ['-v']); });",
  ].join('\n');
  const PURE_FILE = "import { it, expect } from 'vitest';\nit('p', () => { expect(1).toBe(1); });\n";

  // V5-15 #404
  it('measured time drives the ranking: the slow file with a removable cost outranks a pure file and a fast spawn file', () => {
    const root = tmp();
    put(root, 'tests/slow.test.js', SPAWN_FILE);
    put(root, 'tests/fast.test.js', SPAWN_FILE);
    put(root, 'tests/pure.test.js', PURE_FILE);
    const timing = new Map([['tests/slow.test.js', { ms: 9000, tests: 2, slowest: 4500 }], ['tests/fast.test.js', { ms: 100, tests: 2, slowest: 50 }], ['tests/pure.test.js', { ms: 9500, tests: 1, slowest: 9500 }]]);
    const inv = buildInventory({ root, testDirs: ['tests'], timing });
    expect(inv.rows.map((r) => r.file)).toEqual(['tests/slow.test.js', 'tests/fast.test.js', 'tests/pure.test.js']);
    const [slow, , pure] = inv.rows;
    expect(slow.saveableMs).toBeGreaterThan(0);
    expect(slow.flags).toContain('spawn');
    expect(pure.saveableMs).toBe(0);
    expect(inv.totals.saveableMs).toBe(inv.rows.reduce((a, r) => a + r.saveableMs, 0));
  });

  // V5-15 #404
  it('a file with no measured timing claims no saved time even when it contains a slow pattern', () => {
    const root = tmp();
    put(root, 'tests/a.test.js', SPAWN_FILE);
    const inv = buildInventory({ root, testDirs: ['tests'], timing: new Map() });
    expect(inv.rows[0]).toMatchObject({ ms: null, saveableMs: 0 });
  });

  // V5-15 #404
  it('timing parsed from a vitest json report is matched back to the file it came from', () => {
    const rep = JSON.stringify({ testResults: [{ name: '/x/tests/slow.test.js', startTime: 0, endTime: 4000, assertionResults: [{ duration: 10 }] }] });
    expect(parseTimingText(rep)).toEqual([{ name: '/x/tests/slow.test.js', ms: 4000, tests: 1, slowest: 10 }]);
  });
});
