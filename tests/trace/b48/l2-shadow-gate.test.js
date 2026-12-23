// Part 2 sections 5, 6, 19 and 28 on the shipped calibration command: `uve shadow` plants generic faults in a private clone,
// compares the selection with the full suite, writes the evidence and evaluates the gate. The faults, the comparison and
// the verdict all come from the product; this file only owns the projects.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, PRODUCT, required } from './l2-project.mjs';

const keep = ['round', 'manday', 'payroll', 'invoice', 'capacity', 'serialize', 'mapper', 'permission', 'colour', 'title'];
const SMALL = Object.fromEntries(Object.entries(PRODUCT).filter(([f]) => !f.endsWith('.test.js') || keep.some((k) => f === `tests/${k}.test.js`)));
const T = (imports, name, body) => `import { it, expect } from 'vitest';\n${imports}\nit('${name}', async () => { ${body} });\n`;
// The source starts a script without importing child_process, by a computed path: no static rule can see that link.
const HIDDEN = {
  'package.json': PRODUCT['package.json'], '.gitignore': PRODUCT['.gitignore'],
  'vitest.config.js': PRODUCT['vitest.config.js'],
  'bin/rate.js': 'const rate = 7;\nconsole.log(rate);\n',
  'src/run.js': "export const run = () => process.getBuiltinModule('child_process').execFileSync(process.execPath, [['bin', 'ra' + 'te.js'].join('/')], { encoding: 'utf8' }).trim();\n",
  'src/other.js': 'export const other = () => 3;\n',
  'tests/run.test.js': T("import { run } from '../src/run.js';", 'run', "expect(run()).toBe('7');"),
  'tests/other.test.js': T("import { other } from '../src/other.js';", 'other', 'expect(other()).toBe(3);'),
};
const line = (text, label) => { const m = new RegExp(`^${label}: (.*)$`, 'm').exec(text ?? ''); return m ? m[1] : null; };
const ledger = (p) => { const d = p.abs('.ukit/storage/uve/shadow'); return fs.readdirSync(d).filter((n) => n.startsWith('shadow-')).sort().map((n) => JSON.parse(fs.readFileSync(path.join(d, n), 'utf8'))); };
const withDeps = async (files) => { const p = await makeRepo(files); p.write('node_modules/left-lib/package.json', '{"name":"left-lib","version":"1.2.3"}'); return p; };

describe('UVE part 2: a project calibrates once and then skips only proven work', () => {
  let p; let short; let gate; let full; let small; let core; let rebuilt; let treeBefore; let treeAfter; let rec; let base; let started;
  beforeAll(async () => {
    p = await withDeps(SMALL);
    treeBefore = [p.git('status', '--porcelain').stdout, p.git('rev-parse', 'HEAD').stdout, p.git('worktree', 'list').stdout];
    await p.cli(['uve', 'shadow', '--limit', '3', '--out', p.abs('.home/short.json')]);
    short = JSON.parse((await p.cli(['uve', 'gate', '--evaluate'])).stdout);
    started = Date.now();
    gate = await p.cli(['uve', 'shadow']);
    treeAfter = [p.git('status', '--porcelain').stdout, p.git('rev-parse', 'HEAD').stdout, p.git('worktree', 'list').stdout];
    [rec] = ledger(p);
    await p.refresh();
    full = (await p.cli(['run', '--changed'])).json;
    const edit = (n) => p.edit('src/ui/title.js', `export const title = (s) => String(s).toUpperCase(); // ${n}\n`);
    await edit(1); small = (await p.cli(['run', '--changed'])).json; base = JSON.parse(p.read('.ukit/storage/uve/full-run-baseline.json')); await p.restore('src/ui/title.js'); // later full runs replace the baseline
    await p.edit('src/shared/round.js', 'export const round2 = (n) => Math.round(Number(n) * 100) / 100;\n');
    core = (await p.cli(['run', '--changed'])).json; await p.restore('src/shared/round.js');
    for (const d of ['evidence', 'impact']) fs.rmSync(p.abs(`.ukit/storage/uve/${d}`), { recursive: true, force: true });
    await edit(2); rebuilt = [(await p.cli(['run', '--changed'])).json, (await p.cli(['plan', '--changed'])).json.plan, (await p.cli(['plan', '--changed'])).json];
  }, 900_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L122 compares intelligent selection with full-suite results, fault by fault, and records both', () => {
    expect(gate.status).toBe(0);
    expect(rec.results.length).toBeGreaterThanOrEqual(20);
    for (const r of rec.results) { expect(r.universe).toBe(10); expect(r.accountingEqual).toBe(true); expect(Array.isArray(r.failingTests)).toBe(true); expect(r.selected).toBeLessThanOrEqual(10); if (r.detected) expect(r.selected).toBeGreaterThan(0); }
    expect(rec.results.filter((r) => r.detected).length).toBeGreaterThanOrEqual(5);
    expect(rec.results.some((r) => r.selected < 4 && r.detected)).toBe(true); // narrow selections were really tested
  });
  it('UVE-P2:L140 UVE-P2:L141 acceptance is strict: too few comparisons keep the gate closed, all criteria open it', () => {
    expect(short.open).toBe(false);
    expect(short.reasons.join('\n')).toMatch(/only 0 comparison\(s\).*need >= 20/);
    const g = JSON.parse(gate.stdout);
    expect(g).toMatchObject({ open: true, stats: { misses: 0, errored: 0 } }); expect(g.stats.comparisons).toBe(rec.results.length);
    expect(g.stats.kinds).toEqual(expect.arrayContaining(['contract', 'fixture', 'shared-core', 'test-discovery-config']));
  });
  it('UVE-P2:L193 the calibration record says how long creating its snapshot took, as a part of the measured whole', () => {
    expect(rec.snapshot.createMs).toBeGreaterThan(0);
    expect(rec.snapshot.createMs).toBeLessThan(Date.parse(rec.date) - started);
  });
  it('UVE-P2:L171 planting faults leaves the project, its git metadata and its tests untouched and reduces no check', () => {
    expect(treeAfter).toEqual(treeBefore);
    expect(full.verdict).toBe('PASS');
    expect(Object.keys(full.fileResults ?? full.plan.files)).toHaveLength(10);
  });
  it('UVE-P2:L421 calculates the saving from the measured full run and this run', () => {
    expect(base.files).toBe(10);
    const [, s, pct] = /^(-?[\d.]+) s \((-?\d+)% of the measured full run\)$/.exec(line(small.uvePlanText, 'Savings'));
    const elapsed = Number(/^[\d.]+/.exec(line(small.uvePlanText, 'Elapsed'))[0]);
    expect(Math.abs(base.durationMs / 1000 - elapsed - Number(s))).toBeLessThanOrEqual(0.11);
    expect(Math.abs((Number(s) * 1e5) / base.durationMs - Number(pct))).toBeLessThanOrEqual(3);
    expect(Number(s)).toBeGreaterThan(0);
  });
  it('UVE-P2:L565 repeated work falls: a one-file change executes one test file instead of ten', () => {
    expect(small.verdict).toBe('PASS');
    expect(line(small.uvePlanText, 'Mandatory execution')).toBe('PASS (1 file(s) executed)');
    expect(line(small.uvePlanText, 'Proven unaffected')).toBe('9');
    expect(small.uvePlanText).toMatch(/Skipping 9 proven-unaffected/);
  });
  it('UVE-P2:L407 UVE-P2:L408 UVE-P2:L409 UVE-P2:L410 the report prints the real totals when work is skipped and when it is reused', () => {
    const read = (r) => ['Discovered tests', 'Required fresh execution', 'Valid reusable evidence', 'Proven unaffected'].map((l) => Number(line(r.uvePlanText, l)));
    expect(read(small)).toEqual([10, 1, 0, 9]);
    const [total, fresh, reused, unaffected] = read(rebuilt[2]);
    expect(total).toBe(10); expect(reused).toBeGreaterThan(0); expect(fresh + reused + unaffected).toBe(10);
    expect(reused).toBe(Object.values(rebuilt[2].plan.files).filter((x) => x.status === 'cached').length);
  });
  it('a shared-core change executes every test above it', () => {
    expect(core.verdict).toBe('PASS');
    const ran = Object.keys(core.plan.files).filter((f) => core.plan.files[f].status !== 'unaffected').sort();
    expect(ran).toEqual(expect.arrayContaining(['round', 'manday', 'payroll', 'invoice', 'capacity'].map((n) => `tests/${n}.test.js`)));
    expect(ran.length).toBeLessThan(10);
  });
  it('UVE-P2:L639 UVE-P2:L641 with the cache deleted everything runs again and the evidence is rebuilt', () => {
    const [run, plan] = rebuilt;
    expect(run.verdict).toBe('PASS');
    expect(line(run.uvePlanText, 'Valid reusable evidence')).toBe('0');
    expect(line(run.uvePlanText, 'Mandatory execution')).toBe('PASS (10 file(s) executed)');
    expect(plan.counts.cached).toBeGreaterThan(0); // the next plan reuses what this run proved
  });
});

describe('UVE part 2: a miss is recorded, investigated, corrected and measured again', () => {
  let p; let first; let gate; let second; let plan; let again;
  beforeAll(async () => {
    p = await withDeps(HIDDEN);
    gate = JSON.parse((await p.cli(['uve', 'shadow'])).stdout);
    [first] = ledger(p);
    await p.refresh(); await p.cli(['run', '--changed']);
    await p.cli(['run', '--learn-coverage']); // the correction: record which files each test really executes
    await p.edit('bin/rate.js', 'const rate = 7;\nconsole.log(String(rate));\n');
    plan = (await p.cli(['plan', '--changed'])).json.plan; await p.restore('bin/rate.js');
    await p.cli(['uve', 'shadow', '--out', p.abs('.home/second.json')]);
    second = JSON.parse(fs.readFileSync(p.abs('.home/second.json'), 'utf8'));
    again = JSON.parse((await p.cli(['uve', 'gate', '--evaluate'])).stdout);
  }, 900_000);
  afterAll(() => p?.cleanup());
  const hit = (r) => r.results.filter((x) => x.file === 'bin/rate.js' && x.detected);

  it('UVE-P2:L129 UVE-P2:L168 the miss is recorded with its fault, its test and isolated reruns that prove the cause', () => {
    expect(hit(first).length).toBeGreaterThan(0);
    for (const r of hit(first)) {
      expect(r.falseNegatives).toEqual(['tests/run.test.js']);
      expect(r.falseNegativeEvidence[0]).toMatchObject({ file: 'tests/run.test.js', mutatedRuns: Array(5).fill('fail'), baselineRuns: Array(5).fill('pass') });
      expect(r.from).not.toBe(r.to);
    }
    expect(gate.open).toBe(false);
    expect(gate.reasons.join('\n')).toMatch(/confirmed miss/);
  });
  it('UVE-P2:L130 UVE-P2:L169 the missing edge is added and the same change now selects the test', () => {
    expect(required(plan)).toContain('tests/run.test.js');
    expect(plan.files['tests/run.test.js'].reasons.join('\n')).toMatch(/coverage/);
  });
  it('UVE-P2:L139 an incomplete dependency graph is reported edge by edge', () => {
    expect(JSON.stringify(plan.coverage.missingEdges)).toContain('bin/rate.js');
    expect(JSON.stringify(plan.coverage.missingEdges)).toContain('tests/run.test.js');
  });
  it('UVE-P2:L164 every planted fault, not a sample, has its failing tests, its selection and its misses recorded, and every one is run again after the correction', () => {
    const by = Object.fromEntries(second.results.map((r) => [r.mutationDigest, r]));
    expect(first.results.length).toBeGreaterThanOrEqual(5); expect(Object.keys(by).sort()).toEqual(first.results.map((r) => r.mutationDigest).sort());
    for (const r of first.results) {
      const again2 = by[r.mutationDigest]; const at = `${r.id} ${r.file}`;
      for (const x of [r, again2]) { expect(x.error ?? null, at).toBeNull(); expect(x.accountingEqual, at).toBe(true); expect(x.selected, at).toBeGreaterThanOrEqual(x.failingTests.length - x.falseNegatives.length); expect(x.detected, at).toBe(x.failingTests.length > 0); }
      expect(again2.failingTests, at).toEqual(r.failingTests); // the same fault breaks the same tests
      expect(r.falseNegatives.every((f) => r.failingTests.includes(f)), at).toBe(true); expect((r.falseNegativeEvidence ?? []).map((e) => e.file), at).toEqual(r.falseNegatives);
      expect(again2.falseNegatives, at).toEqual([]);
    }
    expect(first.results.some((r) => r.falseNegatives.length)).toBe(true);
  });
  it('UVE-P2:L170 the identical faults are repeated and none is missed', () => {
    expect(hit(second).map((r) => r.mutationDigest)).toEqual(hit(first).map((r) => r.mutationDigest));
    for (const r of hit(second)) { expect(r.failingTests).toEqual(['tests/run.test.js']); expect(r.falseNegatives).toEqual([]); }
    expect(second.recall).toBe(1);
    expect(again.open).toBe(false); // the recorded miss is not erased by a good rerun
  });
});
