import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan as buildPlanRaw, triggerFor, hasNonLiteralLoad } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = (files = BASIC, o) => { const p = makeProject(files, o); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const forced = (pl) => pl.forcedAll && pl.counts.required === pl.universe;

describe('conservative triggers force ALL required', () => {
  const shared = ['package.json', 'yarn.lock', 'package-lock.json', 'vitest.config.js', 'vitest.config.mts', 'tests/setup.js', 'vitest.setup.ts', 'tests/helpers/x.js', 'tests/helpers.js', 'tests/fixtures/data.json', '.env', '.env.local', 'native/x.c', 'prebuilds/a.node', 'template_project/.claude/settings.json', '.nvmrc'];
  it.each(shared)('changed %s', (f) => {
    expect(triggerFor(f)).toBeTruthy();
    const p = mk(); p.write('src/other.js', 'export const other = 1;\n');
    const idx = p.index();
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [f], index: idx, lastEnv: null });
    expect(forced(pl)).toBe(true);
    expect(pl.forcedAll[0]).toMatch(/shared-input-changed/);
  });
  it('ordinary source is not a trigger', () => { for (const f of ['src/a.js', 'tests/a.test.js', 'README.md']) expect(triggerFor(f)).toBeNull(); });

  it('index missing', () => {
    const p = mk();
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: { ok: false, reason: 'index missing' }, lastEnv: null });
    expect(forced(pl)).toBe(true); expect(pl.forcedAll[0]).toMatch(/index-unavailable/);
  });
  it('index older than the change (stale)', () => {
    const p = mk(BASIC, { generatedAhead: -60000 }); p.write('src/other.js', 'export const other = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null });
    expect(forced(pl)).toBe(true); expect(pl.forcedAll[0]).toMatch(/index-older-than-change/);
  });
  it('changed file not in the import graph', () => {
    const p = mk(); const idx = p.index(); p.write('src/brand-new.js', 'export const z = 1;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/brand-new.js'], index: idx, lastEnv: null });
    expect(forced(pl)).toBe(true);
  });
  it('non-literal dynamic import in a changed file', () => {
    const p = mk({ ...BASIC, 'src/dyn.js': "export const f = (n) => import('./' + n);\n", 'tests/e.test.js': "import '../src/dyn.js';\n" });
    const idx = p.index(); p.write('src/dyn.js', "export const f = (n) => import('./x/' + n);\n");
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/dyn.js'], index: { ...idx, files: p.index().files }, lastEnv: null });
    expect(forced(pl)).toBe(true); expect(pl.forcedAll[0]).toMatch(/non-literal/);
  });
  it('non-literal require in a changed file', () => {
    const p = mk({ ...BASIC, 'src/r.cjs': "module.exports = (n) => require(n);\n" });
    const idx = p.index(); p.write('src/r.cjs', "module.exports = (n) => require(n + '');\n");
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/r.cjs'], index: { ...idx, files: p.index().files }, lastEnv: null });
    expect(forced(pl)).toBe(true);
  });
  it('non-literal dynamic load elsewhere in the project makes dependents unprovable (becomes a seed)', () => {
    const p = mk({ ...BASIC, 'src/loader.js': "export const load = (n) => import(n);\n", 'tests/loader.test.js': "import '../src/loader.js';\n" });
    p.write('src/other.js', 'export const other = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: null });
    expect(pl.files['tests/loader.test.js'].status).toBe('required');
    expect(pl.files['tests/d.test.js'].status).toBe('unaffected');
  });
  it('a test that starts a child process is required on any code change (no import edge to what the child loads)', () => {
    const files = { ...BASIC, 'bin/cli.js': "import { other } from '../src/other.js';\n", 'tests/cli.test.js': "import { spawnSync } from 'node:child_process';\nspawnSync('node', ['bin/cli.js']);\n",
      'tests/worker.test.js': "import { Worker } from 'worker_threads';\n", 'src/runner.js': "import { spawn } from 'child_process';\n" };
    const p = mk(files); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null });
    expect(pl.files['tests/cli.test.js'].status).toBe('required');
    expect(pl.files['tests/cli.test.js'].reasons[0]).toMatch(/starts a child process/);
    expect(pl.files['tests/worker.test.js'].status).toBe('required');
    expect(pl.files['tests/d.test.js'].status).toBe('unaffected'); // non-spawning, unrelated test stays provable
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected'); // a spawning NON-test file (src/runner.js) is not a seed
  });
  it('with no change a spawning test stays provable', () => {
    const p = mk({ ...BASIC, 'tests/cli.test.js': "import { execFile } from 'node:child_process';\n" });
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: [], index: p.index(), lastEnv: null });
    expect(pl.files['tests/cli.test.js'].status).toBe('unaffected');
  });
  it('node/platform change since last run', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/other.js'], index: p.index(), lastEnv: { node: 'v1', modules: '1', platform: 'plan9', arch: 'x' } });
    expect(forced(pl)).toBe(true); expect(pl.forcedAll[0]).toMatch(/environment-changed/);
  });
  it('literal imports are not flagged as non-literal', () => {
    expect(hasNonLiteralLoad("import('./a.js'); require('x'); import(\"./b.js\")")).toBe(false);
    expect(hasNonLiteralLoad('import(name)')).toBe(true);
    expect(hasNonLiteralLoad("require(`./x/${n}`)")).toBe(true);
  });
  it('a shared helper imported by tests (non-trigger path) makes all importing tests required via closure', () => {
    const p = mk({ ...BASIC, 'lib/shared.js': 'export const s = 1;\n', 'tests/x.test.js': "import '../lib/shared.js';\n", 'tests/y.test.js': "import '../lib/shared.js';\n" });
    const idx = p.index(); p.write('lib/shared.js', 'export const s = 2;\n');
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['lib/shared.js'], index: { ...idx, files: p.index().files }, lastEnv: null });
    expect(pl.files['tests/x.test.js'].status).toBe('required');
    expect(pl.files['tests/y.test.js'].status).toBe('required');
    expect(pl.files['tests/c.test.js'].status).toBe('unaffected');
  });
});
