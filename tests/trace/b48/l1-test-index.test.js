// The persistent test index: real vitest projects, the shipped CLI, and the record it leaves in the project.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { literalCases, literalPythonCases } from '../../../template_project/.claude/ukit/index/uve-test-index.mjs';
import { project } from './l1-kit.js';

let p;
const open = async (files, opts) => { p = await project(files, opts); return p; };
afterEach(() => { p?.cleanup(); p = null; });
const indexFile = () => path.join(p.storage, 'test-index-vitest.json');
const index = () => JSON.parse(fs.readFileSync(indexFile(), 'utf8'));
const plan = async (env) => { const r = await p.json(['plan'], env); expect(r.body.verdict, r.stdout).not.toBe('INCOMPLETE'); return r.body; };
const caseOf = (file, title) => index().files[file]?.tests.find((t) => t.id === `${file} > ${title}`);
const TITLES = (...ts) => `import { expect, it } from 'vitest';\n${ts.map((t) => `it('${t}', () => { expect(1).toBe(1); });\n`).join('')}`;
// A file that leaves a mark whenever the framework opens it.
const OPENED = (name, ...ts) => `import fs from 'node:fs';\nif (process.env.L1_OPENED) fs.appendFileSync(process.env.L1_OPENED, '${name} ');\n${TITLES(...ts)}`;
const opened = async () => { const f = path.join(p.home, 'opened'); fs.rmSync(f, { force: true }); const body = await plan({ L1_OPENED: f }); return { body, files: fs.existsSync(f) ? [...new Set(fs.readFileSync(f, 'utf8').trim().split(' '))].sort() : [] }; };

describe('test index', () => {
  it('UVE:161 UVE:162 every case, parameterized instance and repeated title keeps one stable id across runs', async () => {
    await open({ 'tests/a.test.js': `${TITLES('one', 'twin', 'twin')}it.each([1, 2])('adds %i', (n) => { expect(n).toBeGreaterThan(0); });\n` });
    expect((await plan()).collection).toMatchObject({ listed: 1, reused: 0 });
    const first = index().files['tests/a.test.js'].tests;
    expect(first.map((t) => t.id.replace('tests/a.test.js > ', ''))).toEqual(['one', 'twin', 'twin', 'adds 1', 'adds 2']);
    expect(new Set(first.map((t) => t.sid)).size).toBe(5);
    expect((await plan()).collection).toMatchObject({ listed: 0, reused: 1 }); // the second command read what the first one stored
    p.write('tests/a.test.js', `// moved down\n${fs.readFileSync(path.join(p.root, 'tests/a.test.js'), 'utf8')}`);
    expect((await plan()).collection.listed).toBe(1);
    const second = index().files['tests/a.test.js'].tests;
    expect(second.map((t) => t.sid)).toEqual(first.map((t) => t.sid));
    expect(second[0].line).toBe(first[0].line + 1);
  }, 90_000);

  it('UVE:163 UVE:164 UVE:165 the record names owner, location, runner, suite, contract, dependencies and setup', async () => {
    await open({ 'src/deep.js': 'export const d = 1;\n', 'src/v.js': "export { d as v } from './deep.js';\n", 'tests/helpers/make.js': 'export const make = () => 1;\n', '.github/CODEOWNERS': '* @all\n/tests/integration/ @db-team\n',
      'tests/integration/a.test.js': "import { beforeEach, expect, it } from 'vitest';\nimport { v } from '../../src/v.js';\nimport { make } from '../helpers/make.js';\nbeforeEach(() => {});\nit('sums', () => { expect(v).toBe(make()); });\n", 'tests/b.test.js': TITLES('b') });
    p.config({ exclusiveResources: { 'port:5432': ['tests/integration/'] }, evidenceContracts: { 'tests/integration/a.test.js': { externals: { db: 'v3' } } } });
    await plan();
    const { files } = index(); const a = files['tests/integration/a.test.js'];
    expect(a).toMatchObject({ owner: '@db-team', package: 'uve-fx', suite: 'integration', contract: { env: { externals: { db: 'v3' } }, exclusiveResources: ['port:5432'], isolation: 'fresh-process-batch' },
      dependencies: { direct: ['src/v.js', 'tests/helpers/make.js'], indirect: ['src/deep.js'], packages: ['vitest'] }, fixtures: ['tests/helpers/make.js'], setup: ['beforeEach'] });
    expect(a.runner).toMatch(/^vitest@\d+\.\d+\.\d+$/);
    expect(a.tests[0].line).toBe(5);
    expect(files['tests/b.test.js']).toMatchObject({ owner: '@all', suite: 'unit', contract: { env: null, exclusiveResources: [] }, dependencies: { direct: [], indirect: [] }, fixtures: [], setup: [] });
  }, 90_000);

  it('UVE:168 UVE:169 criticality comes from the project policy only, traits from what the test reaches', async () => {
    await open({ 'tests/pay/a.test.js': TITLES('a'), 'tests/file.test.js': `import fs from 'node:fs';\n${TITLES('f')}export default fs;\n`, 'tests/clock.test.js': `${TITLES('c')}export const t = () => Date.now();\n`, 'tests/net.test.js': `${TITLES('n')}export const n = () => fetch('x');\n`, 'tests/proc.test.js': `import { spawn } from 'node:child_process';\n${TITLES('p')}export default spawn;\n` });
    p.config({ criticality: { 'release-blocking': ['tests/pay/'] } });
    await plan();
    const { files } = index();
    expect(Object.fromEntries(Object.entries(files).map(([f, e]) => [f, [e.criticality, e.traits]]))).toEqual({ 'tests/pay/a.test.js': ['release-blocking', ['deterministic']], 'tests/file.test.js': [null, ['stateful']], 'tests/clock.test.js': [null, ['non-deterministic']], 'tests/net.test.js': [null, ['external-resources']], 'tests/proc.test.js': [null, ['non-hermetic']] });
  }, 90_000);

  it('UVE:166 UVE:167 runs add duration, memory, failures and the regression a later fix confirms', async () => {
    const file = 'tests/a.test.js'; const src = (v) => `export const v = ${v};\n`;
    await open({ 'src/v.js': src(1), [file]: "import { expect, it } from 'vitest';\nimport { v } from '../src/v.js';\nit('holds', async () => { await new Promise((r) => setTimeout(r, 60)); expect(v).toBe(1); });\n" });
    expect((await p.json(['run'])).body.verdict).toBe('PASS');
    let t = caseOf(file, 'holds');
    expect([t.outcome, t.runs, t.failures, t.regressions]).toEqual(['passed', 1, undefined, undefined]);
    expect(t.ms).toBeGreaterThanOrEqual(55);
    const e = index().files[file]; expect(e.ms).toBeGreaterThanOrEqual(55);
    if (process.platform !== 'win32') expect(e.peakMb).toBeGreaterThan(10); // measured from the batch process that ran this file alone
    p.write('src/v.js', src(2));
    expect((await p.json(['run'])).body.verdict).toBe('FAIL');
    t = caseOf(file, 'holds'); expect([t.outcome, t.failures.length, t.regressions]).toEqual(['failed', 1, undefined]);
    p.write('src/v.js', src(1));
    const fixed = (await p.json(['run'])).body; t = caseOf(file, 'holds');
    expect([fixed.verdict, t.outcome, t.runs, t.failures.length]).toEqual(['PASS', 'passed', 3, 1]);
    expect(t.regressions).toMatchObject([{ failedOn: t.failures[0].candidate, fixedOn: fixed.candidate.id }]);
    expect(t.regressions[0].failedOn).not.toBe(fixed.candidate.id);
  }, 120_000);

  it('UVE:170 UVE:174 UVE:179 a new test file is found by opening that file alone, whatever state the index is in', async () => {
    await open({ 'tests/a.test.js': OPENED('a', 'a1', 'a2'), 'tests/b.test.js': OPENED('b', 'b1') });
    expect((await opened()).files).toEqual(['a', 'b']);
    p.write('tests/c.test.js', OPENED('c', 'c1'));
    let r = await opened();
    expect([r.files, r.body.tests, r.body.collection]).toMatchObject([['c'], 4, { listed: 1, reused: 2, added: 1, scoped: true, why: { 'tests/c.test.js': 'new' } }]);
    expect((await opened()).files).toEqual([]);
    const altered = index(); altered.files['tests/a.test.js'].tests[0].id = 'tests/a.test.js > other'; fs.writeFileSync(indexFile(), JSON.stringify(altered));
    r = await opened(); expect([r.files, caseOf('tests/a.test.js', 'a1')?.id]).toEqual([['a'], 'tests/a.test.js > a1']);
    // A record that lost a case is not believed, nor is an index that cannot be read.
    const broken = index(); broken.files['tests/a.test.js'].tests.pop(); fs.writeFileSync(indexFile(), JSON.stringify(broken));
    r = await opened(); expect([r.files, r.body.tests]).toEqual([['a'], 4]);
    for (const text of ['{"schema":1,"files":', '{"schema":0,"files":{}}']) { fs.writeFileSync(indexFile(), text); r = await opened(); expect([r.files, r.body.tests]).toEqual([['a', 'b', 'c'], 4]); }
    const gone = index(); delete gone.files['tests/b.test.js']; fs.writeFileSync(indexFile(), JSON.stringify(gone));
    r = await opened(); expect([r.files, r.body.tests]).toEqual([['b'], 4]);
  }, 180_000);

  it('UVE:171 deleted, moved and renamed cases keep their identity and history', async () => {
    await open({ 'tests/a.test.js': TITLES('one', 'two', 'three'), 'tests/b.test.js': TITLES('b1') });
    await p.json(['run']);
    const before = index().files['tests/a.test.js'].tests; const sid = Object.fromEntries(before.map((t) => [t.id.split(' > ')[1], t.sid]));
    fs.renameSync(path.join(p.root, 'tests/a.test.js'), path.join(p.root, 'tests/moved.test.js'));
    expect((await plan()).collection.moved).toEqual({ 'tests/moved.test.js': 'tests/a.test.js' });
    let now = index().files['tests/moved.test.js'].tests;
    expect(now.map((t) => [t.sid, t.runs, t.was])).toEqual(before.map((t) => [t.sid, 1, [t.id]]));
    expect(index().files['tests/a.test.js']).toBeUndefined();
    p.write('tests/moved.test.js', TITLES('one', 'renamed', 'three')); await plan();
    expect(caseOf('tests/moved.test.js', 'renamed')).toMatchObject({ sid: sid.two, runs: 1 });
    p.write('tests/moved.test.js', TITLES('one', 'renamed')); await plan();
    expect(index().retired[sid.three]).toMatchObject({ runs: 1 });
    // A different case that takes an old title is a new test, with an id of its own.
    p.write('tests/moved.test.js', TITLES('one', 'renamed', 'two')); await plan();
    now = index().files['tests/moved.test.js'].tests;
    expect([new Set(now.map((t) => t.sid)).size, now[2].runs]).toEqual([3, undefined]);
    fs.rmSync(path.join(p.root, 'tests/b.test.js')); expect((await plan()).collection.removed).toBe(1);
    p.write('tests/b.test.js', TITLES('b1')); await plan();
    expect(caseOf('tests/b.test.js', 'b1').runs).toBe(1);
    // The same in the file the id was first made for, and for the second of two cases with one title.
    const b = () => index().files['tests/b.test.js'].tests;
    p.write('tests/b.test.js', TITLES('b1', 'b2', 'twin', 'twin')); await p.json(['run']); const old = b();
    p.write('tests/b.test.js', TITLES('b1', 'b3', 'twin', 'twin')); await plan(); expect(b()[1].sid).toBe(old[1].sid);
    p.write('tests/b.test.js', TITLES('b1', 'b3', 'twin', 'twin', 'b2')); await plan();
    expect([new Set(b().map((t) => t.sid)).size, b()[4].runs]).toEqual([5, undefined]);
    p.write('tests/b.test.js', TITLES('b1', 'b3', 'twin', 'b2')); await plan(); expect(b()[3].sid).not.toBe(old[3].sid);
    p.write('tests/b.test.js', TITLES('b1', 'b3', 'twin', 'b2', 'twin')); await plan();
    expect(b()[4]).toMatchObject({ sid: old[3].sid, runs: 1 });
  }, 180_000);

  it('UVE:172 UVE:176 generated cases follow their table, the environment and the files they are made from', async () => {
    const GEN = (expr, head = '') => `import { expect, it } from 'vitest';\n${head}for (const n of ${expr}) it('case ' + n, () => { expect(n).toBeTruthy(); });\n`;
    await open({ 'tests/table.js': 'export const table = [1, 2];\n', 'data/list.json': '["x"]', 'tests/table.test.js': GEN('table', "import { table } from './table.js';\n"), 'tests/env.test.js': GEN("(process.env[['L1', 'CASES'].join('_')] ?? 'p').split(',')"),
      'tests/files.test.js': GEN("JSON.parse(fs.readFileSync('data/list.json', 'utf8'))", "import fs from 'node:fs';\n"), 'tests/plain.test.js': `import fs from 'node:fs';\n${TITLES('plain')}export default fs;\n` });
    const ids = () => Object.values(index().files).flatMap((e) => e.tests.map((t) => t.id.replace(/^tests\/(\w+)\.test\.js > /, '$1:'))).sort();
    await plan(); expect(ids()).toEqual(['env:case p', 'files:case x', 'plain:plain', 'table:case 1', 'table:case 2']);
    p.write('data/list.json', '["x", "y"]');
    const r = await plan({ L1_CASES: 'q,r' });
    expect(ids()).toEqual(['env:case q', 'env:case r', 'files:case x', 'files:case y', 'plain:plain', 'table:case 1', 'table:case 2']);
    expect(Object.keys(r.collection.why).sort()).toEqual(['tests/env.test.js', 'tests/files.test.js']); // `plain` reads files too, but no case of it can depend on them
    p.write('tests/table.js', 'export const table = [1, 2, 3];\n'); await p.refresh('tests/table.js');
    expect((await plan()).tests).toBe(8 - 1);
    expect(caseOf('tests/table.test.js', 'case 3')).toBeTruthy();
  }, 120_000);

  it('UVE:173 a changed configuration, or a plugin it loads, lists every case again', async () => {
    await open({ 'tests/a.test.js': TITLES('a'), 'tests/b.test.js': TITLES('b'), 'build/names.js': 'export const names = () => ({ name: \'names\' });\n', 'vitest.config.js': "import { names } from './build/names.js';\nexport default { plugins: [names()] };\n" });
    await plan(); expect((await plan()).collection.listed).toBe(0);
    p.write('build/names.js', "export const names = () => ({ name: 'names', transform: (code, id) => (id.includes('.test.') ? code.replace(\"it('a'\", \"it('from plugin'\") : null) });\n");
    expect((await plan()).collection).toMatchObject({ listed: 2, why: { 'tests/b.test.js': 'changed' } });
    expect(caseOf('tests/a.test.js', 'from plugin')).toBeTruthy();
    p.write('vitest.config.js', `${fs.readFileSync(path.join(p.root, 'vitest.config.js'), 'utf8')}// touched\n`);
    expect((await plan()).collection.listed).toBe(2);
    p.write('README.md', 'unrelated\n'); expect((await plan()).collection.listed).toBe(0);
  }, 120_000);

  it('UVE:177 UVE:178 discovery never counts as a pass, and the time it takes is part of the reported time', async () => {
    const slow = (note) => `// ${note}\nconst end = Date.now() + 1500; while (Date.now() < end);\n${TITLES('a')}\nit.each([1].concat([]))('a %i', () => {});\n`;
    await open({ 'tests/a.test.js': slow('one'), 'tests/b.test.js': TITLES('b') });
    await plan();
    expect(p.evidence()).toEqual([]);
    const forged = index(); for (const e of Object.values(forged.files)) for (const t of e.tests) Object.assign(t, { outcome: 'passed', runs: 9 }); fs.writeFileSync(indexFile(), JSON.stringify(forged));
    p.write('tests/a.test.js', slow('two')); // edited, so its cases are listed again
    const run = (await p.json(['run', '--changed'])).body;
    expect([run.verdict, run.plan.counts.cached ?? 0, run.counts.passed]).toEqual(['PASS', 0, 3]);
    const { timing } = run;
    expect(timing.collectionMs).toBeGreaterThanOrEqual(1500); // listing imports the slow file
    expect(timing.executionMs).toBeGreaterThanOrEqual(1500);
    expect(timing.wallMs).toBeGreaterThanOrEqual(timing.collectionMs + timing.executionMs + timing.preflightMs);
    expect(JSON.parse(fs.readFileSync(path.join(p.runDir(run), 'summary.json'), 'utf8')).timing).toEqual(timing);
    expect((await p.cli(['run'])).stdout).toMatch(/time [\d.]+ s: finding tests [\d.]+ s \(cases listed again for \d of 2 files\), finding dependencies [\d.]+ s, .*running/);
  }, 120_000);

  it('UVE:176 only a file that spells out every case is exempt from listing again', () => {
    const lit = (s) => literalCases(`import { describe, it } from 'vitest';\n${s}`);
    expect(lit("describe('d', () => { it('a', async () => { for (const x of y) if (x) return; }); it.only('b', function () { return /[/)]/.test(`x${1}`); }); });\nit('c');")).toBe(3);
    // 2026-12-23: the skipped case is source text of the fixture, not a case of this suite.
    for (const s of ["for (const x of y) it('a', f);", "if (x) it('a', f);", "if (x) { it('a', f); }", "if (x) f(); else it('a', f);", "x && it('a', f);", "x ? it('a', f) : 0;", 'it(`a${x}`, f);', "it('a' + x, f);", "it.each(t)('a %i', f);", "it.skipIf(x)('a', f);", "it.skip('a', f);", "it.runIf('a')('b', f);", "do it('a', f); while (x);", "y.forEach(() => { it('a', f); });", "const t = it; t('a', f);", "describe('d', () => { if (x) return; it('a', f); });", "describe('d', () => { if (x) { return; } it('a', f); });", "function g() { it('a', f); }", "it('a', f"]) expect(lit(s), s).toBe(null);
    expect(literalPythonCases('import os\n\ndef test_a():\n    if os.name: pass\n\nclass TestB:\n    def test_c(self): pass\n')).toBe(2);
    for (const s of ['if x:\n    def test_a(): pass\n', "@pytest.mark.parametrize('x', y)\ndef test_a(x): pass\n", 'class TestA:\n    if x:\n        def test_a(self): pass\n', "globals()['test_a'] = f\n"]) expect(literalPythonCases(s), s).toBe(null);
    expect(literalPythonCases('def test_a(x): pass\n', ['@pytest.fixture(params=[1, 2])\ndef x(request): pass\n'])).toBe(null);
  });
});
