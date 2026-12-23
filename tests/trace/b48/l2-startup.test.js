// @test-size medium
// Part 2 on the shipped runner: files only the test runner itself loads (configuration, plugins, setup files and what they
// import) decide every test's result, so a change to one selects and re-collects everything; what a start of the framework
// costs is shared between files; and the reported times contain the time spent finding the tests.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, required } from './l2-project.mjs';

const base = { 'package.json': '{"name":"runner","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n' };

describe('UVE part 2: files loaded by the test runner', () => {
  const T = (n) => `import { it, expect } from 'vitest';\nimport { ${n} } from '../src/${n}.js';\nit('${n}', () => { expect(${n}).toBe(1); expect(globalThis.RATE).toBe(8); expect(__UNIT__).toBe('h'); });\n`;
  const SUPPORT = ['tools/unit-plugin.js', 'tools/unit.js', 'tools/boot.js', 'tools/rate.js'];
  const ALL = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
  let p; const r = { changed: {} };
  const plan = async () => (await p.cli(['plan', '--changed'])).json.plan;
  const commit = (m) => { p.git('add', '-A', 'tools', 'src', 'tests'); return p.git('commit', '-qm', m); };
  beforeAll(async () => {
    p = await makeRepo({ ...base,
      'vitest.config.js': "import { unit } from './tools/unit-plugin.js';\nexport default { plugins: [unit()], test: { include: ['tests/**/*.test.js'], cache: false, setupFiles: ['./tools/boot.js'] } };\n",
      'tools/unit-plugin.js': "import { UNIT } from './unit.js';\nexport const unit = () => ({ name: 'unit', config: () => ({ define: { __UNIT__: JSON.stringify(UNIT) } }) });\n",
      'tools/unit.js': "export const UNIT = 'h';\n", 'tools/boot.js': "import { RATE } from './rate.js';\nglobalThis.RATE = RATE;\n", 'tools/rate.js': 'export const RATE = 8;\n', 'tools/other.js': 'export const other = 1;\n',
      'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 1;\n', 'src/c.js': 'export const c = 1;\n',
      'tests/a.test.js': T('a'), 'tests/b.test.js': T('b'), 'tests/c.test.js': T('c') });
    r.first = (await p.cli(['run', '--changed'])).json;
    for (const f of SUPPORT) { await p.edit(f, `${p.read(f)}// c\n`); r.changed[f] = await plan(); await p.restore(f); }
    await p.edit('tools/other.js', 'export const other = 2;\n'); r.unrelated = await plan(); await p.restore('tools/other.js');
    // collection: unchanged runner files reuse every case list, a changed local plugin collects every file again
    await p.cli(['run']); r.same = (await p.cli(['run'])).json;
    await p.edit('tools/unit.js', "export const UNIT = 'h'; // same value\n"); r.plugin = (await p.cli(['run'])).json; await p.restore('tools/unit.js');
    // evidence: a passing result for the edited a.js is reusable until a committed change reaches it through the setup file
    await p.edit('src/a.js', 'export const a = 2 - 1;\n'); r.ran = (await p.cli(['run', '--changed'])).json; r.reuse = await plan();
    p.write('tools/rate.js', 'export const RATE = 9;\n'); await p.refresh('tools/rate.js'); p.git('commit', '-qm', 'rate', 'tools/rate.js'); r.afterRate = await plan(); r.caught = (await p.cli(['run', '--changed'])).json;
    // a setup file that reads by a computed path, then one that loads by a computed name
    p.write('tools/rate.js', 'export const RATE = 8;\n'); p.write('src/a.js', 'export const a = 1;\n');
    p.write('tools/boot.js', "import fs from 'node:fs';\nimport { RATE } from './rate.js';\nglobalThis.NAMES = fs.readdirSync(['src'].join('/'));\nglobalThis.RATE = RATE;\n"); await p.refresh(); commit('opaque');
    await p.cli(['run', '--changed']); await p.edit('src/a.js', 'export const a = 3 - 2;\n'); r.opaqueRun = (await p.cli(['run', '--changed'])).json; r.opaque = await plan(); await p.restore('src/a.js');
    p.write('tools/boot.js', "const n = ['b'].join('');\nconst m = await import(`../src/${n}.js`);\nglobalThis.RATE = m.b + 7;\n"); await p.refresh(); commit('dynamic');
    await p.cli(['run', '--changed']); await p.edit('src/b.js', 'export const b = 5;\n'); r.dynamic = await plan();
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('a change to a plugin, a setup file or what they import makes every test required and says why', () => {
    expect(r.first.verdict).toBe('PASS');
    for (const f of SUPPORT) { expect([f, required(r.changed[f])]).toEqual([f, ALL]); expect(r.changed[f].forcedAll.join()).toContain(`shared-input-changed: ${f} (loaded by the test runner`); }
  });
  it.skipIf(process.platform === 'win32')('a change next to them that the runner does not load selects nothing', () => { expect(r.unrelated.forcedAll).toBeNull(); expect(required(r.unrelated)).toEqual([]); });
  it('UVE-P2:L025 a test that ran is accounted as executed, for this candidate only', () => {
    expect(r.ran.verdict).toBe('PASS');
    expect(Object.fromEntries(ALL.map((f) => [f, r.ran.plan.files[f].status]))).toEqual(Object.fromEntries(ALL.map((f) => [f, 'executed'])));
    expect(r.ran.plan.counts).toMatchObject({ executed: 3, required: 0 });
    expect(r.reuse.candidate).toBe(r.ran.plan.candidate);
    expect(r.reuse.counts.executed).toBe(0); // planning again claims no execution
    expect(r.afterRate.candidate).not.toBe(r.ran.plan.candidate);
    expect(r.afterRate.counts.executed).toBe(0);
  });
  it('a stored pass is not reused after a committed change that reaches the test through a setup file', () => {
    expect(r.reuse.files['tests/a.test.js'].status).toBe('cached');
    expect(r.afterRate.files['tests/a.test.js'].status).toBe('required');
    expect(r.caught.verdict).toBe('FAIL');
    expect(r.caught.failedIds.join()).toContain('tests/a.test.js');
  });
  it('a setup file that reads files it does not name stops reuse; one that loads by a computed name makes every test required', () => {
    expect(r.opaqueRun.verdict).toBe('PASS');
    expect(r.opaque.files['tests/a.test.js']).toMatchObject({ status: 'required' });
    expect(r.opaque.files['tests/a.test.js'].evidence).toContain('the test runner loads tools/boot.js');
    expect(required(r.dynamic)).toEqual(ALL);
    expect(r.dynamic.forcedAll.join()).toContain('the test runner loads tools/boot.js for every test');
  });
  it('UVE-P2:L229 case lists are kept while the runner configuration and its local plugins are unchanged, and dropped with either', () => {
    expect(r.same).toMatchObject({ verdict: 'PASS', collection: { files: 3, listed: 0, reused: 3 } });
    expect(r.plugin).toMatchObject({ verdict: 'PASS', collection: { files: 3, listed: 3, reused: 0 } });
  });
});

describe('UVE part 2: the cost of starting the framework and of finding tests', () => {
  const N = 16; const WAIT = 2500; let p; const r = {};
  const files = { ...base,
    'vitest.config.js': `await new Promise((ok) => setTimeout(ok, ${WAIT}));\nexport default { test: { include: ['tests/**/*.test.js'], cache: false, globalSetup: ['./tools/start.js'] } };\n`,
    'tools/start.js': "import fs from 'node:fs';\nexport default () => { fs.appendFileSync('.home/starts.log', 'start\\n'); };\n" };
  for (let i = 0; i < N; i += 1) { files[`src/m${i}.js`] = `export const v = ${i};\n`; files[`tests/m${i}.test.js`] = `import { it, expect } from 'vitest';\nimport { v } from '../src/m${i}.js';\nit('m${i}', () => { expect(v).toBe(${i}); });\n`; }
  const go = async (args) => { fs.rmSync(p.abs('.home/starts.log'), { force: true }); const t = Date.now(); const { json } = await p.cli(args); return { json, wall: Date.now() - t, starts: fs.readFileSync(p.abs('.home/starts.log'), 'utf8').trim().split('\n').length }; };
  const batchMs = (j) => j.batchDetail.reduce((s, b) => s + b.durationMs, 0);
  beforeAll(async () => {
    p = await makeRepo(files);
    r.cold = await go(['run']); r.coldBaseline = JSON.parse(p.read('.ukit/storage/uve/full-run-baseline.json')); r.shared = await go(['run']); r.single = await go(['run', '--batch-files', '1']); r.changed = await go(['run', '--changed']);
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L230 one start of the framework serves many files, and that is measurably cheaper than one start per file', () => {
    for (const x of [r.shared, r.single]) { expect(x.json).toMatchObject({ verdict: 'PASS', counts: { passed: N } }); expect(x.starts).toBe(x.json.batches.completed); }
    expect(r.single.starts).toBe(N);
    expect(r.shared.starts).toBeLessThanOrEqual(N / 4);
    expect(r.single.json.durationMs - r.shared.json.durationMs).toBeGreaterThan((N - r.shared.starts) * WAIT * 0.8);
  });
  it('UVE-P2:L231 every end-to-end time contains the time spent finding the tests, which is also reported by itself', () => {
    const j = r.cold.json;
    expect(j.timing.collectionMs).toBeGreaterThanOrEqual(WAIT);
    for (const whole of [j.timing.wallMs, r.coldBaseline.durationMs]) { expect(whole).toBeGreaterThanOrEqual(j.timing.collectionMs + batchMs(j)); expect(whole).toBeLessThanOrEqual(r.cold.wall); }
    const c = r.changed.json;
    expect(c.timing.collectionMs).toBeGreaterThanOrEqual(WAIT);
    expect(c.report.elapsedMs).toBeGreaterThanOrEqual(c.timing.collectionMs + WAIT);
    expect(c.report.elapsedMs).toBeLessThanOrEqual(r.changed.wall);
    expect(r.changed.wall - c.report.elapsedMs).toBeLessThan(WAIT); // only the start of node itself is outside
    const baseline = JSON.parse(p.read('.ukit/storage/uve/full-run-baseline.json')); // what later savings are measured against
    expect(baseline.durationMs).toBe(c.report.elapsedMs);
  });
});
