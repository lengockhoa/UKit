// Part 2 section 9 on the shipped runner: what a run collects, what it reuses, and that a wrong expectation is corrected by
// the framework, never trusted. An installed package records which test files each `vitest list` / `vitest run` imported, and
// another one supplies cases from a data file: an installed package is only known by its version, so no index key covers that data.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADAPTERS } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { discoverTests } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { makeRepo } from './l2-project.mjs';

const N = 12;
const INDEX = '.ukit/storage/test-batches/test-index-vitest.json';
const T = (i, extra = '') => `import { it, expect } from 'vitest';\nimport { mark } from 'import-log';\nimport { v } from '../src/m${i}.js';\nmark('t${i} import');\nit('case ${i}', () => { mark('t${i} run'); expect(v).toBe(${i}); });\n${extra}`;
const PACKAGES = {
  'import-log': "import fs from 'node:fs';\nexport const mark = (s) => fs.appendFileSync(process.cwd() + '/.home/imports.log', s + '\\n');\n",
  'row-source': "import fs from 'node:fs';\nexport const lines = () => fs.readFileSync(['data', 'rows.txt'].join('/'), 'utf8').trim().split('\\n');\n",
};
const seal = (tests) => createHash('sha256').update(tests.map((t) => `${t.id}\0${t.sid}`).join('\n')).digest('hex').slice(0, 16);
const files = {
  'package.json': '{"name":"disc","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  'data/rows.txt': 'a\nb\n',
  'src/rows.js': "export const rows = [1, 2];\n",
  'tests/param.test.js': T(0, "import { rows } from '../src/rows.js';\nit.each(rows)('row %s', (r) => { expect(r).toBeGreaterThan(0); });\n"),
  'tests/dynamic.test.js': T(1, "import { lines } from 'row-source';\nfor (const l of lines()) it('line ' + l, () => { expect(l).toBeTruthy(); });\n"),
};
for (let i = 0; i < N; i += 1) { files[`src/m${i}.js`] = `export const v = ${i};\n`; if (i > 1) files[`tests/t${i}.test.js`] = T(i); }

describe('UVE part 2: test discovery', () => {
  let p; const r = {};
  // `vitest list` imports a file without running its case, a run does both: more imports than runs = the file was listed
  const log = () => { const f = p.abs('.home/imports.log'); const s = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : []; fs.rmSync(f, { force: true }); const n = (t, k) => s.filter((x) => x === `${t} ${k}`).length; const all = [...new Set(s.map((x) => x.split(' ')[0]))].sort(); return { listed: all.filter((t) => n(t, 'import') > n(t, 'run')), ran: s.filter((x) => x.endsWith('run')).length }; };
  const run = async (name, args = ['run']) => { const x = (await p.cli(args)).json; r[name] = { ...x, ...log() }; return r[name]; };
  const index = () => (fs.existsSync(p.abs(INDEX)) ? JSON.parse(p.read(INDEX)).files : {});
  beforeAll(async () => {
    p = await makeRepo(files); log();
    for (const [n, code] of Object.entries(PACKAGES)) { p.write(`node_modules/${n}/package.json`, JSON.stringify({ name: n, version: '1.0.0', type: 'module', main: 'index.js' })); p.write(`node_modules/${n}/index.js`, code); }
    await run('cold'); r.coldIndex = index();
    await run('warm');
    await p.edit('src/m5.js', 'export const v = 2 + 3;\n'); await run('one'); await p.restore('src/m5.js'); await run('settle');
    await p.edit('src/rows.js', 'export const rows = [1, 2, 3];\n'); await run('param'); await p.restore('src/rows.js');
    p.write('data/rows.txt', 'a\nb\nc\n'); await run('grew'); r.grewIndex = index();
    p.write('data/rows.txt', 'a\n'); await run('shrank'); r.shrankIndex = index(); p.write('data/rows.txt', 'a\nb\n');
    await run('back');
    await p.edit('tests/extra.test.js', T(3).replace('case 3', 'extra')); await run('added'); await p.edit('tests/extra.test.js', null);
    await p.edit('vitest.config.js', "export default { test: { include: ['tests/t*.test.js'], cache: false } };\n"); await run('config'); await p.restore('vitest.config.js'); await run('reset');
    // forged with a seal that fits, so only the framework's own report can show that the record is wrong
    const idx = JSON.parse(p.read(INDEX)); const e = idx.files['tests/t4.test.js']; e.tests[0].id = 'tests/t4.test.js > never existed'; e.sum = seal(e.tests); p.write(INDEX, JSON.stringify(idx)); await run('forged');
    p.write(INDEX, '{"schema":1,"files":'); await run('corrupt');
    r.manifests = fs.readdirSync(p.abs('.ukit/storage/test-batches/runs')).length;
    // what a selection asks the framework to list: two files of the suite, and only those are imported
    log(); r.subset = { cases: ADAPTERS.vitest.discover({ root: p.root, tmpDir: p.abs('.home'), extra: [], collectFiles: ['tests/t7.test.js', 'tests/param.test.js'] }).tests, ...log() };
    // a changed-files run whose every selected file needs collecting: exactly those files are imported, not the whole suite
    const two = ['tests/t7.test.js', 'tests/t8.test.js'];
    r.selected = { ...discoverTests({ root: p.root, projectRoot: p.root, storage: p.abs('.home/no-index-yet'), tmpDir: p.abs('.home'), extra: [], config: {} }, ADAPTERS.vitest, two), ...log() };
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L224 keeps a persistent discovery index: an unchanged suite is run again without collecting it again', () => {
    expect(r.cold).toMatchObject({ verdict: 'PASS', collection: { files: N, listed: N, reused: 0 } });
    expect(r.cold.listed).toHaveLength(N);
    expect(Object.keys(r.coldIndex)).toHaveLength(N);
    expect(r.warm).toMatchObject({ verdict: 'PASS', collection: { files: N, listed: 0, reused: N, recollected: [] } });
    expect(r.warm.listed).toEqual([]); // nothing was imported for listing
    expect(r.warm.ran).toBe(N); // and every file still ran
    expect(r.warm.counts).toEqual(r.cold.counts);
  });
  it('UVE-P2:L218 UVE-P2:L222 a selection of two files imports those two for listing, also when neither was collected before', () => {
    expect(r.selected.tests.map((x) => x.file).sort()).toEqual(['tests/t7.test.js', 'tests/t8.test.js']);
    expect(r.selected.listed.sort()).toEqual(['t7', 't8']);
  });
  it('UVE-P2:L225 invalidates one file when only its import closure changed', () => {
    expect(r.one.listed).toEqual(['t5']);
    expect(r.one).toMatchObject({ verdict: 'PASS', collection: { listed: 1, reused: N - 1 } });
  });
  it('UVE-P2:L226 re-expands parameters when the module that supplies them changed', () => {
    expect(r.coldIndex['tests/param.test.js'].tests).toHaveLength(3);
    expect(r.param.listed).toEqual(['t0']);
    expect(r.param.inventory.tests).toBe(r.cold.inventory.tests + 1);
    expect(r.param.verdict).toBe('PASS');
  });
  it('tests generated from data no key covers: the framework corrects a stale expectation in both directions', () => {
    expect(r.grew).toMatchObject({ verdict: 'PASS', collection: { recollected: ['tests/dynamic.test.js'] } });
    expect(r.grew.inventory.tests).toBe(r.cold.inventory.tests + 1);
    expect(r.grewIndex['tests/dynamic.test.js'].tests).toHaveLength(4);
    expect(r.shrank).toMatchObject({ verdict: 'PASS', unaccounted: [], collection: { recollected: ['tests/dynamic.test.js'] } });
    expect(r.shrankIndex['tests/dynamic.test.js'].tests).toHaveLength(2);
    expect(r.back.inventory.tests).toBe(r.cold.inventory.tests);
  });
  it('a new test file is discovered and collected alone; a changed collection config collects everything it now includes', () => {
    expect(r.added).toMatchObject({ verdict: 'PASS', collection: { files: N + 1, listed: 1 } });
    expect(r.config).toMatchObject({ verdict: 'PASS', collection: { files: N - 2, listed: N - 2, reused: 0 } });
  });
  it('a manipulated or corrupt index cannot decide a verdict', () => {
    expect(r.forged).toMatchObject({ verdict: 'PASS', collection: { recollected: ['tests/t4.test.js'] } });
    expect(r.forged.ran).toBe(N);
    expect(r.corrupt).toMatchObject({ verdict: 'PASS', collection: { listed: N, reused: 0 } });
  });
  it('UVE-P2:L227 asks the framework only for the selected files, never for the whole suite', () => {
    expect(r.subset.listed).toEqual(['t0', 't7']);
    expect(r.subset.cases).toHaveLength(4); // three parameter rows and one plain case
    expect([...new Set(r.subset.cases.map((c) => c.file))].sort()).toEqual(['tests/param.test.js', 'tests/t7.test.js']);
  });
  it('UVE-P2:L228 leaves a persistent manifest of every run', () => {
    expect(r.manifests).toBeGreaterThanOrEqual(2);
    const dir = p.abs('.ukit/storage/test-batches/runs'); const last = fs.readdirSync(dir).filter((d) => fs.existsSync(`${dir}/${d}/manifest.json`)).at(-1);
    const m = JSON.parse(fs.readFileSync(`${dir}/${last}/manifest.json`, 'utf8'));
    expect(m.files).toHaveLength(N); expect(m.ids.length).toBeGreaterThanOrEqual(N);
  });
});
