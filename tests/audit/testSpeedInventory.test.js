import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanSource, categorize, countCases, buildInventory, loadTiming, renderMarkdown } from '../../scripts/audit/test-speed-inventory.mjs';

describe('scanSource anti-pattern detection', () => {
  it('flags spawn, loops and spawn-loop', () => {
    const r = scanSource('tests/hooks/a.test.js', `it('a',()=>{ for (const x of y) { spawnSync('node',[x]); spawnSync('node'); spawnSync('a'); spawnSync('b'); } });`);
    expect(r.counts.spawn).toBe(4);
    expect(r.flags).toContain('spawn');
    expect(r.flags).toContain('spawn-loop');
  });
  it('flags install and per-test setup', () => {
    const r = scanSource('tests/x.test.js', `beforeEach(()=>{ runInstallPipeline(d); cpSync(template, d); });`);
    expect(r.flags).toEqual(expect.arrayContaining(['install', 'template-copy', 'per-test-setup']));
  });
  it('flags real sleeps', () => {
    expect(scanSource('t.test.js', `await new Promise((r)=>setTimeout(r, 200));`).flags).toContain('sleep');
    expect(scanSource('t.test.js', `Atomics.wait(a,0,0,100);`).flags).toContain('sleep');
    expect(scanSource('t.test.js', `await sleep(50);`).flags).toContain('sleep');
  });
  it('flags polling loops', () => {
    expect(scanSource('t.test.js', `while (Date.now() < deadline) { x(); }`).flags).toContain('polling');
    expect(scanSource('t.test.js', `await waitForFile(p);`).flags).toContain('polling');
  });
  it('flags git init', () => {
    expect(scanSource('t.test.js', `execFileSync('git', ['init'], {});`).flags).toContain('git-init');
  });
  it('ignores patterns inside comments', () => {
    const r = scanSource('t.test.js', `// spawnSync('x')\n/* Atomics.wait(a) */\nit('x',()=>{});`);
    expect(r.flags).toEqual([]);
  });
  it('flags env mutation and distinguishes restored', () => {
    const bad = scanSource('t.test.js', `process.env.FOO = '1'; it('a',()=>{});`);
    expect(bad.flags).toEqual(expect.arrayContaining(['env-mutation', 'env-no-restore']));
    const ok = scanSource('t.test.js', `vi.stubEnv('A','1'); process.env.FOO='1'; afterEach(()=>vi.unstubAllEnvs());`);
    expect(ok.flags).toContain('env-mutation');
    expect(ok.flags).not.toContain('env-no-restore');
  });
  it('does not flag env comparisons or reads', () => {
    expect(scanSource('t.test.js', `if (process.env.A === 'x') {} const v = process.env.B;`).counts['env-mutation']).toBe(0);
  });
});

describe('budgets and categories', () => {
  it('categorizes by path and content', () => {
    expect(categorize('tests/e2e/a.test.js', '')).toBe('e2e');
    expect(categorize('tests/integration/a.test.js', '')).toBe('integration');
    expect(categorize('tests/hooks/a.test.js', 'spawnSync(')).toBe('app-heavy');
    expect(categorize('tests/core/a.test.js', 'it(1)')).toBe('unit');
  });
  it('counts cases ignoring comments and counts each blocks', () => {
    expect(countCases(`it('a');\n// it('b')\ntest('c');`).declared).toBe(2);
    expect(countCases(`it.each([1,2])('x',()=>{});`)).toEqual({ declared: 1, eachBlocks: 1 });
  });
  it('flags oversized per category budget', () => {
    const many = Array.from({ length: 11 }, (_, i) => `it('c${i}',()=>{});`).join('\n');
    expect(scanSource('tests/e2e/a.test.js', many).flags).toContain('oversized');
    expect(scanSource('tests/core/a.test.js', many).flags).not.toContain('oversized');
  });
});

describe('inventory join and output', () => {
  let dir;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsi-'));
    fs.mkdirSync(path.join(dir, 'tests', 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'rep', 'batch-1'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'tests/hooks/slow.test.js'), `it('a',()=>{ spawnSync('x'); await sleep(5); });`);
    fs.writeFileSync(path.join(dir, 'tests/hooks/fast.test.js'), `it('a',()=>{});`);
    fs.writeFileSync(path.join(dir, 'rep/batch-1/report.json'), JSON.stringify({ testResults: [
      { name: '/any/where/tests/hooks/slow.test.js', startTime: 1000, endTime: 11000, assertionResults: [{ duration: 9000 }] },
      { name: '/any/where/tests/hooks/fast.test.js', startTime: 0, endTime: 10, assertionResults: [{ duration: 1 }] },
    ] }));
  });
  afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('loads timing from batch directories', () => {
    const t = loadTiming([path.join(dir, 'rep')]);
    expect(t.get('tests/hooks/slow.test.js')).toEqual({ ms: 10000, tests: 1, slowest: 9000 });
  });
  it('ranks by saveable time and totals flags', () => {
    const inv = buildInventory({ root: dir, timing: loadTiming([path.join(dir, 'rep')]) });
    expect(inv.rows[0].file).toBe('tests/hooks/slow.test.js');
    expect(inv.rows[0].saveableMs).toBeGreaterThan(5000);
    expect(inv.rows[0].saveableMs).toBeLessThanOrEqual(9000);
    expect(inv.totals.files).toBe(2);
    expect(inv.totals.flagCounts.spawn).toBe(1);
  });
  it('tolerates missing timing and renders markdown', () => {
    const inv = buildInventory({ root: dir, timing: loadTiming([path.join(dir, 'nope')]) });
    expect(inv.rows.every((r) => r.ms === null && r.saveableMs === 0)).toBe(true);
    expect(renderMarkdown(inv)).toContain('# Test speed inventory');
  });
});
