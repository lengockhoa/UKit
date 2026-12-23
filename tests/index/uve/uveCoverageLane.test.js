// UVE runtime-coverage lane (requirements 141-160): learning run -> stored map -> add-only plan merge.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { applyCoverage, learnFromBatches, readCoverageMap, collectCoverage, hashFile, INSTRUMENT, COVERAGE_MAP_REL } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { coverageEnv } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { assertInvariant } from '../../../template_project/.claude/ukit/index/uve.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterAll(() => { while (projects.length) projects.pop().cleanup(); });
const mk = (files) => { const p = makeProject(files); projects.push(p); return p; };

const planOf = (files, changed) => ({ changed, files: structuredClone(files), order: Object.keys(files).filter((f) => files[f].status === 'required') });
const mapOf = (root, test, sources, instrument = INSTRUMENT) => ({ version: 1, instrument: { ...instrument }, tests: { [test]: { testHash: hashFile(root, test), sources: Object.fromEntries(sources.map((s) => [s, hashFile(root, s)])) } } });

describe('applyCoverage (add-only merge)', () => {
  it('promotes an unaffected/cached test that executed the changed file and records the missing static edge', () => {
    const p = mk({ 't/a.test.js': 'a', 't/b.test.js': 'b', 'src/x.js': 'x' });
    const plan = planOf({ 't/a.test.js': { status: 'unaffected', reasons: ['no import path to changed file(s) src/x.js'] }, 't/b.test.js': { status: 'cached', reasons: ['valid evidence'] } }, ['src/x.js']);
    const m = mapOf(p.root, 't/a.test.js', ['src/x.js']); m.tests['t/b.test.js'] = mapOf(p.root, 't/b.test.js', ['src/x.js']).tests['t/b.test.js'];
    applyCoverage(plan, { root: p.root, coverageMap: m });
    expect(plan.files['t/a.test.js'].status).toBe('required');
    expect(plan.files['t/a.test.js'].reasons[0]).toMatch(/^runtime coverage: t\/a.test.js executed src\/x.js \(was unaffected\)/);
    expect(plan.files['t/b.test.js'].status).toBe('required');
    expect(plan.coverage).toMatchObject({ status: 'applied', promoted: ['t/a.test.js', 't/b.test.js'] });
    expect(plan.coverage.missingEdges).toContainEqual({ test: 't/a.test.js', source: 'src/x.js' });
    expect(assertInvariant(['t/a.test.js', 't/b.test.js'], plan.files).required).toBe(2);
    expect(plan.order).toEqual(['t/a.test.js', 't/b.test.js']);
  });
  it('never demotes: a required test stays required, only gains the reason; unrelated change does nothing', () => {
    const p = mk({ 't/a.test.js': 'a', 'src/x.js': 'x', 'src/y.js': 'y' });
    const plan = planOf({ 't/a.test.js': { status: 'required', reasons: ['imports (transitively) src/x.js: t/a.test.js -> src/x.js'] } }, ['src/x.js']);
    applyCoverage(plan, { root: p.root, coverageMap: mapOf(p.root, 't/a.test.js', ['src/x.js']) });
    expect(plan.files['t/a.test.js'].status).toBe('required');
    expect(plan.coverage.missingEdges).toEqual([]);
    const other = planOf({ 't/a.test.js': { status: 'unaffected', reasons: ['n'] } }, ['src/y.js']);
    applyCoverage(other, { root: p.root, coverageMap: mapOf(p.root, 't/a.test.js', ['src/x.js']) });
    expect(other.files['t/a.test.js'].status).toBe('unaffected');
  });
  it('a map from another instrumentation (tool or Node major) is ignored until relearned; no map leaves the plan unchanged', () => {
    const p = mk({ 't/a.test.js': 'a', 'src/x.js': 'x' });
    const plan = planOf({ 't/a.test.js': { status: 'unaffected', reasons: ['n'] } }, ['src/x.js']);
    applyCoverage(plan, { root: p.root, coverageMap: mapOf(p.root, 't/a.test.js', ['src/x.js'], { tool: 'inspector-precise-v1', node: '0' }) });
    expect(plan.coverage.status).toBe('stale-instrument');
    expect(plan.files['t/a.test.js'].status).toBe('unaffected');
    applyCoverage(plan, { root: p.root, coverageMap: null });
    expect(plan.coverage.status).toBe('none');
  });
});

describe('learnFromBatches (only complete single-file observations)', () => {
  const covFor = (root, rels) => { const d = fs.mkdtempSync(path.join(root, '.cov-')); fs.writeFileSync(path.join(d, 'c.json'), JSON.stringify({ result: rels.map((r) => ({ url: `file://${path.join(root, r)}`, functions: [{ ranges: [{ count: 1 }] }] })) })); return d; };
  it('records a passing observed run, skips multi-file, failed and unobserved batches; stamps the instrument', () => {
    const p = mk({ 't/a.test.js': 'a', 't/b.test.js': 'b', 't/c.test.js': 'c', 't/d.test.js': 'd', 'src/x.js': 'x' });
    const r = learnFromBatches({ root: p.root, fileOk: (f) => f !== 't/b.test.js', batches: [
      { files: ['t/a.test.js'], covDir: covFor(p.root, ['t/a.test.js', 'src/x.js']) },
      { files: ['t/b.test.js'], covDir: covFor(p.root, ['t/b.test.js', 'src/x.js']) },
      { files: ['t/c.test.js'], covDir: covFor(p.root, ['src/x.js']) },
      { files: ['t/a.test.js', 't/d.test.js'], covDir: covFor(p.root, ['src/x.js']) },
    ] });
    expect(r.recorded).toBe(1);
    expect(r.skipped.map((s) => s.reason)).toEqual(['batch incomplete or failed', 'instrumentation did not observe the test file', 'multi-file batch: attribution not exact', 'multi-file batch: attribution not exact']);
    const m = readCoverageMap(p.root);
    expect(m.instrument).toEqual({ ...INSTRUMENT });
    expect(Object.keys(m.tests)).toEqual(['t/a.test.js']);
    expect(Object.keys(m.tests['t/a.test.js'].sources)).toEqual(['src/x.js']);
  });
  it('unsafe store writes nothing; a map recorded by another instrument is replaced, not merged', () => {
    const p = mk({ 't/a.test.js': 'a', 't/z.test.js': 'z', 'src/x.js': 'x' });
    const b = [{ files: ['t/a.test.js'], covDir: covFor(p.root, ['t/a.test.js', 'src/x.js']) }];
    expect(learnFromBatches({ root: p.root, batches: b, fileOk: () => true, isSafeDir: () => false }).file).toBeNull();
    expect(fs.existsSync(path.join(p.root, COVERAGE_MAP_REL))).toBe(false);
    const old = { ...collectCoverage({ root: p.root, runs: [{ testFile: 't/z.test.js', coverageDir: covFor(p.root, ['src/x.js']) }] }), instrument: { tool: 'old', node: '1' } };
    p.write(COVERAGE_MAP_REL, JSON.stringify(old));
    learnFromBatches({ root: p.root, batches: b, fileOk: () => true });
    expect(Object.keys(readCoverageMap(p.root).tests)).toEqual(['t/a.test.js']);
  });
  it('run/plugin dirs inside the repo are never sources; each entry keeps runner provenance', () => {
    const p = mk({ 't/a.test.js': 'a', 'src/x.js': 'x', 'out/.plugin/ukit-uve-coverage.mjs': 'p' });
    const b = [{ files: ['t/a.test.js'], covDir: covFor(p.root, ['t/a.test.js', 'src/x.js', 'out/.plugin/ukit-uve-coverage.mjs']) }];
    learnFromBatches({ root: p.root, batches: b, fileOk: () => true, exclude: [path.join(p.root, 'out')], provenance: { runner: 'vitest', runnerVersion: '2.1.9', node: process.versions.node, runId: 'r1' } });
    const e = readCoverageMap(p.root).tests['t/a.test.js'];
    expect(Object.keys(e.sources)).toEqual(['src/x.js']);
    expect(e.provenance).toMatchObject({ runner: 'vitest', runnerVersion: '2.1.9', runId: 'r1' });
    expect(Number.isNaN(Date.parse(e.provenance.learnedAt))).toBe(false);
  });
  it('coverageEnv only instruments single-file node batches of a learning run', () => {
    const p = mk({ 'x': '' }); const pluginDir = path.join(p.root, '.plugin'); fs.mkdirSync(pluginDir);
    const ctx = { learnCoverage: true, pluginDir };
    expect(coverageEnv(ctx, { name: 'cargo' }, { files: ['a'] }, p.root).dir).toBeNull(); // no observation inside a compiled test binary
    expect(coverageEnv(ctx, { name: 'vitest' }, { files: ['a', 'b'] }, p.root).dir).toBeNull();
    expect(coverageEnv({ ...ctx, learnCoverage: false }, { name: 'vitest' }, { files: ['a'] }, p.root).dir).toBeNull();
    const on = coverageEnv(ctx, { name: 'vitest' }, { files: ['a'] }, p.root);
    expect(on.env.NODE_OPTIONS).toContain('--import');
    expect(on.env.UKIT_UVE_COV_DIR).toBe(on.dir);
  });
});

const sh = (args, cwd) => new Promise((resolve) => {
  const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
  c.stdin?.end();
});

describe('learning run end to end (real vitest, fixture repo)', () => {
  it('dynamic import + spawned child are learned; a later change to them is explained by runtime coverage in the plan', async () => {
    // tests/dyn.test.js reaches src/dyn.js through a computed specifier, and src/child.js through a spawned Node child:
    // the static index has no edge for either; only the runtime observation links them.
    const p = mk({
      'package.json': '{"name":"uve-cov","type":"module"}\n', 'vitest.config.js': 'export default {};\n',
      'src/dyn.js': 'export const d = 1;\n', 'src/child.js': 'process.stdout.write("ok");\n',
      'tests/dyn.test.js': "import { it, expect } from 'vitest';\nimport { execFileSync } from 'node:child_process';\nit('dyn', async () => {\n  const m = await import(['..', 'src', 'dyn.js'].join('/'));\n  expect(m.d).toBe(1);\n  expect(execFileSync(process.execPath, [['src', 'child.js'].join('/')], { encoding: 'utf8' })).toBe('ok');\n});\n",
      'tests/bad.test.js': "import { it, expect } from 'vitest';\nimport '../src/dyn.js';\nit('bad', () => expect(1).toBe(2));\n",
    });
    fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
    const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
    g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
    fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
    g('add', '-A'); g('commit', '-qm', 'base');
    await sh([REFRESH, '--root', p.root], p.root);
    const run = await sh([CLI, 'run', '--learn-coverage', '--framework', 'vitest', '--root', p.root, '--json'], p.root);
    const sum = JSON.parse(run.stdout);
    expect(sum.coverageLearning.recorded).toBe(1); // bad.test.js failed: never recorded as evidence
    expect(sum.coverageLearning.skipped).toContainEqual({ file: 'tests/bad.test.js', reason: 'batch incomplete or failed' });
    const map = readCoverageMap(p.root);
    expect(Object.keys(map.tests)).toEqual(['tests/dyn.test.js']);
    expect(Object.keys(map.tests['tests/dyn.test.js'].sources).sort()).toEqual(['src/child.js', 'src/dyn.js']);
    expect(map.tests['tests/dyn.test.js'].provenance).toMatchObject({ runner: 'vitest', runId: sum.runId });
    fs.writeFileSync(path.join(p.root, 'src/child.js'), 'process.stdout.write("ok"); // edit\n');
    await sh([REFRESH, '--root', p.root, '--changed', 'src/child.js'], p.root);
    const j = JSON.parse((await sh([CLI, 'plan', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], p.root)).stdout);
    expect(j.plan.coverage.status).toBe('applied');
    expect(j.plan.coverage.missingEdges).toContainEqual({ test: 'tests/dyn.test.js', source: 'src/child.js' });
    expect(j.plan.files['tests/dyn.test.js'].status).toBe('required');
    expect(j.plan.files['tests/dyn.test.js'].reasons.join('\n')).toContain('runtime coverage: tests/dyn.test.js executed src/child.js');
  }, 240000);
});
