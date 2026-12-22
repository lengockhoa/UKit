// Part 2 section 9 on the shipped runner: what a run collects, what it reuses, and that a wrong expectation is corrected by
// the framework, never trusted. A setup file in the project records which test files each `vitest list` / `vitest run` imported.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADAPTERS } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { openCaseIndex } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { makeRepo } from './l2-project.mjs';

const N = 12;
const T = (i, extra = '') => `import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nimport { v } from '../src/m${i}.js';\nfs.appendFileSync(process.cwd() + '/.home/imports.log', 't${i} import\\n');\nit('case ${i}', () => { fs.appendFileSync(process.cwd() + '/.home/imports.log', 't${i} run\\n'); expect(v).toBe(${i}); });\n${extra}`;
const files = {
  'package.json': '{"name":"disc","version":"1.0.0","type":"module"}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n.home\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false } };\n",
  'data/rows.txt': 'a\nb\n',
  'src/rows.js': "export const rows = [1, 2];\n",
  'tests/param.test.js': T(0, "import { rows } from '../src/rows.js';\nit.each(rows)('row %s', (r) => { expect(r).toBeGreaterThan(0); });\n").replace('m0', 'm0'),
  'tests/dynamic.test.js': T(1, "const f = ['data', 'ro' + 'ws.txt'].join('/');\nfor (const l of fs.readFileSync(f, 'utf8').trim().split('\\n')) it('line ' + l, () => { expect(l).toBeTruthy(); });\n"),
};
for (let i = 0; i < N; i += 1) { files[`src/m${i}.js`] = `export const v = ${i};\n`; if (i > 1) files[`tests/t${i}.test.js`] = T(i); }

describe('UVE part 2: test discovery', () => {
  let p; const r = {};
  // `vitest list` imports a file without running its case, a run does both: more imports than runs = the file was listed
  const log = () => { const f = p.abs('.home/imports.log'); const s = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean) : []; fs.rmSync(f, { force: true }); const n = (t, k) => s.filter((x) => x === `${t} ${k}`).length; const all = [...new Set(s.map((x) => x.split(' ')[0]))].sort(); return { listed: all.filter((t) => n(t, 'import') > n(t, 'run')), ran: s.filter((x) => x.endsWith('run')).length }; };
  const run = async (name, args = ['run']) => { const x = (await p.cli(args)).json; r[name] = { ...x, ...log() }; return r[name]; };
  const index = () => (fs.existsSync(p.abs('.ukit/storage/uve/cases.json')) ? JSON.parse(p.read('.ukit/storage/uve/cases.json')).files : {});
  beforeAll(async () => {
    p = await makeRepo(files); log();
    await run('cold'); r.coldIndex = index();
    await run('warm');
    await p.edit('src/m5.js', 'export const v = 2 + 3;\n'); await run('one'); await p.restore('src/m5.js'); await run('settle');
    await p.edit('src/rows.js', 'export const rows = [1, 2, 3];\n'); await run('param'); await p.restore('src/rows.js');
    p.write('data/rows.txt', 'a\nb\nc\n'); await run('grew'); r.grewIndex = index();
    p.write('data/rows.txt', 'a\n'); await run('shrank'); r.shrankIndex = index(); p.write('data/rows.txt', 'a\nb\n');
    await run('back');
    await p.edit('tests/extra.test.js', T(3).replace('case 3', 'extra')); await run('added'); await p.edit('tests/extra.test.js', null);
    await p.edit('vitest.config.js', "export default { test: { include: ['tests/t*.test.js'], cache: false } };\n"); await run('config'); await p.restore('vitest.config.js'); await run('reset');
    const idx = { schema: 1, files: {}, ...JSON.parse(fs.existsSync(p.abs('.ukit/storage/uve/cases.json')) ? p.read('.ukit/storage/uve/cases.json') : '{}') }; if (idx.files['tests/t4.test.js']) idx.files['tests/t4.test.js'].ids = ['tests/t4.test.js > never existed']; p.write('.ukit/storage/uve/cases.json', JSON.stringify(idx)); await run('forged');
    p.write('.ukit/storage/uve/cases.json', '{"schema":1,"files":'); await run('corrupt');
    r.manifests = fs.readdirSync(p.abs('.ukit/storage/test-batches/runs')).length;
    // what a selection asks the framework to list: two files of the suite, and only those are imported
    log(); r.subset = { cases: ADAPTERS.vitest.listCases({ root: p.root, tmpDir: p.abs('.home'), extra: [] }, ['tests/t7.test.js', 'tests/param.test.js']), ...log() };
    // a changed-files run whose every selected file needs collecting: exactly those files are imported, not the whole suite
    const two = ['tests/t7.test.js', 'tests/t8.test.js'];
    r.selected = { ...ADAPTERS.vitest.discover({ root: p.root, tmpDir: p.abs('.home'), extra: [], onlyFiles: two, known: { version: null, files: Object.keys(files).filter((f) => f.startsWith('tests/')) }, caseIndex: openCaseIndex(p.root, { [two[0]]: 'k1', [two[1]]: 'k2' }) }), ...log() };
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L224 keeps a persistent discovery index: an unchanged suite is run again without collecting it again', () => {
    expect(r.cold).toMatchObject({ verdict: 'PASS', discovery: { files: N, collected: N, reused: 0 } });
    expect(r.cold.listed).toHaveLength(N);
    expect(Object.keys(r.coldIndex)).toHaveLength(N);
    expect(r.warm).toMatchObject({ verdict: 'PASS', discovery: { files: N, collected: 0, reused: N, recollected: [] } });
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
    expect(r.one).toMatchObject({ verdict: 'PASS', discovery: { collected: 1, reused: N - 1 } });
  });
  it('UVE-P2:L226 re-expands parameters when the module that supplies them changed', () => {
    expect(r.coldIndex['tests/param.test.js'].ids).toHaveLength(3);
    expect(r.param.listed).toEqual(['t0']);
    expect(r.param.inventory.tests).toBe(r.cold.inventory.tests + 1);
    expect(r.param.verdict).toBe('PASS');
  });
  it('tests generated from data no key covers: the framework corrects a stale expectation in both directions', () => {
    expect(r.grew).toMatchObject({ verdict: 'PASS', discovery: { recollected: ['tests/dynamic.test.js'] } });
    expect(r.grew.inventory.tests).toBe(r.cold.inventory.tests + 1);
    expect(r.grewIndex['tests/dynamic.test.js'].ids).toHaveLength(4);
    expect(r.shrank).toMatchObject({ verdict: 'PASS', unaccounted: [], discovery: { recollected: ['tests/dynamic.test.js'] } });
    expect(r.shrankIndex['tests/dynamic.test.js'].ids).toHaveLength(2);
    expect(r.back.inventory.tests).toBe(r.cold.inventory.tests);
  });
  it('a new test file is discovered and collected alone; a changed collection config collects everything it now includes', () => {
    expect(r.added).toMatchObject({ verdict: 'PASS', discovery: { files: N + 1, collected: 1 } });
    expect(r.config).toMatchObject({ verdict: 'PASS', discovery: { files: N - 2, collected: N - 2, reused: 0 } });
  });
  it('a manipulated or corrupt index cannot decide a verdict', () => {
    expect(r.forged).toMatchObject({ verdict: 'PASS', discovery: { recollected: ['tests/t4.test.js'] } });
    expect(r.forged.ran).toBe(N);
    expect(r.corrupt).toMatchObject({ verdict: 'PASS', discovery: { collected: N, reused: 0 } });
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
