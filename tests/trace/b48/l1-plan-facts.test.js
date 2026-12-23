// What a verification plan says about itself: where each relation came from, which changes count as high impact, what the
// runner configuration hides, and where the time went. The shipped CLI over fixture projects.
import { afterEach, describe, expect, it } from 'vitest';
import { buildGraph, computedRunnerFiles, createHasher, evidenceFingerprint, highImpactOf, loadIndex, planWithUve, sharedInputs } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { A, O, passed as start, t } from './l1-kit.js';

const open = []; afterEach(async () => { for (const x of open.splice(0)) await x.cleanup(); });
const passed = (files, prepare) => start(files, prepare, open);
const link = (from, to, source, confidence) => ({ from, to, source, confidence });

describe('relations carry their source', () => {
  it('UVE:137 UVE:138 every link from a test to a change names how it was found and whether that is verified or a guess', async () => {
    const p = await passed({ 'src/mid.js': "export { v } from './v.js';\n", [A]: t("import { v } from '../src/mid.js';", 'v'), 'tests/named.test.js': t("const file = 'v.js';", 'file'), 'src/load.js': "const n = ['v'];\nexport const load = () => import(`./${n[0]}.js`);\n", 'tests/load.test.js': t("import { load } from '../src/load.js';", '(await load()).v') });
    const { plan } = await p.status({ 'src/v.js': 'export const v = 2;\n' });
    expect(plan.files[A].links).toEqual([link(A, 'src/mid.js', 'import', 'verified'), link('src/mid.js', 'src/v.js', 'import', 'verified')]);
    expect(plan.files['tests/named.test.js'].links).toEqual([link('tests/named.test.js', 'src/v.js', 'text reference', 'heuristic')]);
    expect(plan.files['tests/load.test.js'].links).toEqual([link('tests/load.test.js', 'src/load.js', 'import', 'verified'), link('src/load.js', null, 'computed load', 'heuristic')]);
    expect(plan.files[O].links).toBeUndefined(); // nothing connects it
    expect(plan.index.relations).toEqual({ import: { confidence: 'verified', count: 4 } });
  }, 240_000);

  it('UVE:137 the whole graph is counted by source, names that lead nowhere apart from imports', async () => {
    const p = await passed({ 'package.json': '{"name":"r","type":"module","imports":{"#v":"./src/v.js"}}\n', [A]: t("import { v } from '#v';", 'v'), 'tests/later.test.js': "import { it, expect } from 'vitest';\nit('holds', async () => { const m = await import('../src/later.js').catch(() => null); expect(m).toBe(null); });\n" });
    const { plan } = await p.status({ 'src/v.js': 'export const v = 2;\n' });
    expect(plan.index.relations).toEqual({ import: { confidence: 'verified', count: 1 }, 'unknown specifier': { confidence: 'heuristic', count: 1 }, 'unresolved import': { confidence: 'heuristic', count: 1 } });
    expect(plan.files[A].links).toEqual([link(A, '#v', 'unknown specifier', 'heuristic')]);
  }, 240_000);
});

describe('changes that widen the plan', () => {
  it('UVE:349 a change in shared security, authorization or data integrity code also runs the tests of these areas and the tests that cross modules, the same change in other or unshared code does not', async () => {
    const AREAS = Object.fromEntries(['tests/integration/pay.test.js', 'tests/rbac.test.js', 'tests/dataIntegrity.test.js', 'tests/securityHeaders.test.js'].map((f) => [f, t('', '1')]));
    const two = (f) => ({ 'src/one.js': `export { x as one } from './${f}';\n`, 'src/two.js': `export { x as two } from './${f}';\n` });
    for (const [file, word] of [['security/check.js', 'security'], ['userPermissions.js', 'authorization'], ['db/migrations/first.js', 'data integrity']]) {
      const p = await passed({ [`src/${file}`]: 'export const x = 1;\n', ...two(file), [A]: t("import { one } from '../src/one.js';", 'one'), ...AREAS });
      const r = await p.status({ [`src/${file}`]: 'export const x = 2;\n' }); expect([file, r.a, r.o, r.plan.forcedAll]).toEqual([file, 'required', 'unaffected', null]);
      for (const f of Object.keys(AREAS)) expect(r.plan.files[f], `${file} ${f}`).toMatchObject({ status: 'required', reasons: [`high-impact-change: src/${file} (${word}, used by 2 files)`] });
    }
    for (const files of [{ 'src/author.js': 'export const x = 1;\n', ...two('author.js') }, { 'src/auth.js': 'export const x = 1;\n', 'src/one.js': "export { x as one } from './auth.js';\n" }]) {
      const p = await passed({ ...files, ...AREAS, [A]: t("import { one } from '../src/one.js';", 'one') });
      const r = await p.status({ [Object.keys(files)[0]]: 'export const x = 2;\n' }); expect([r.a, r.o, r.plan.forcedAll]).toEqual(['required', 'unaffected', null]);
      for (const f of Object.keys(AREAS)) expect(r.plan.files[f].status).not.toBe('required');
    }
  }, 300_000);

  it('UVE:349 the words are matched as whole words of the path', () => {
    expect(['src/authService.ts', 'src/rbac/index.js', 'lib/crypto.mjs', 'db/transaction.js', 'src/dataIntegrity.js'].map(highImpactOf)).toEqual(['authorization', 'authorization', 'security', 'data integrity', 'data integrity']);
    expect(['src/author.js', 'src/tokenizer.js', 'src/immigration.js', 'src/list.js'].map(highImpactOf)).toEqual([null, null, null, null]);
  });

  it('UVE:156 a setup file named by an expression or loaded by a plugin at run time makes every test required', async () => {
    const hook = "export const boot = { name: 'boot', config: () => ({ test: { setupFiles: ['./boot/hook.js'] } }) };\n";
    for (const [config, why] of [["const dir = './boot';\nexport default { test: { setupFiles: [dir + '/hook.js'] } };\n", 'setupFiles is computed'], ["const name = 'boot';\nconst { boot } = await import(`./tools/${name}.js`);\nexport default { plugins: [boot] };\n", 'loads a module by a computed name']]) {
      const p = await passed({ 'vitest.config.js': config, 'tools/boot.js': hook, 'boot/hook.js': 'globalThis.booted = 1;\n', [A]: t('', 'globalThis.booted') });
      const r = await p.status({ 'boot/hook.js': 'globalThis.booted = 0;\n' }); expect([r.a, r.o]).toEqual(['required', 'required']);
      expect(r.plan.forcedAll[0]).toBe(`runner-configuration-unknown: vitest.config.js: ${why}`);
      const h = createHasher(p.root); expect(evidenceFingerprint(A, buildGraph(p.root, loadIndex(p.root)), h, sharedInputs(p.root, h)).reason).toBe(`runner configuration vitest.config.js: ${why}`); // and no earlier pass is ever taken instead
    }
  }, 240_000);

  it('UVE:156 only values that are no fixed path count as computed', () => {
    const of = (text) => computedRunnerFiles(['vitest.config.js'], () => text)['vitest.config.js'];
    for (const v of ["'./a.js'", "['./a.js', `./b.js`]", "[path.resolve(__dirname, 'a.js')]", "[fileURLToPath(new URL('./a.js', import.meta.url))]", '[]']) expect([v, of(`export default { test: { setupFiles: ${v}, globals: true } };`)]).toEqual([v, undefined]);
    for (const v of ['files', '[...files]', "[dir + 'a.js']", '[`${dir}/a.js`]', "[pick('a.js')]", "process.env.CI ? ['./a.js'] : []"]) expect([v, of(`export default { test: { globalSetup: ${v}, globals: true } };`)]).toEqual([v, 'globalSetup is computed']);
    expect(of('const setupFiles = list();\nexport default { test: { setupFiles } };')).toBe('setupFiles is computed');
  });
});

describe('where the time goes', () => {
  it('UVE:397 UVE:486 discovery, dependency analysis, result caching, model, ranking and scheduling are timed apart and shown in the summary', async () => {
    const p = await passed({ [A]: t("import { v } from '../src/v.js';", 'v') }); await p.edit({ 'src/v.js': 'export const v = 2;\n' });
    const { timing: m } = (await p.json(['run', '--changed'])).body; const parts = ['preflightMs', 'collectionMs', 'analysisMs', 'cachingMs', 'modelMs', 'rankingMs', 'schedulingMs', 'executionMs', 'otherMs'];
    for (const k of ['collectionMs', 'analysisMs', 'cachingMs', 'rankingMs', 'schedulingMs', 'executionMs']) expect(m[k], k).toBeGreaterThan(0);
    expect(m.analysisMs).toBeGreaterThan(m.rankingMs); expect(Math.abs(parts.reduce((n, k) => n + m[k], 0) - m.wallMs)).toBeLessThan(5); // the parts make up the wall time
    await p.edit({ 'src/v.js': 'export const v = 3;\n' });
    expect((await p.cli(['run', '--changed'])).stdout).toMatch(/finding dependencies [\d.]+ ?s, looking up and storing results [\d.]+ ?s, asking the model [\d.]+ ?s, ordering [\d.]+ ?s, making batches [\d.]+ ?s/);
    // planning alone looks results up and freezes their keys; storing them comes on top
    const { cost } = await planWithUve({ root: p.root, universe: [A], changed: ['src/v.js'], runner: { kind: 'vitest' }, lastEnv: null, semanticEnabled: false }); expect(cost.cachingMs).toBeGreaterThan(0); expect(cost.analysisMs).toBeGreaterThan(0);
  }, 240_000);
});
