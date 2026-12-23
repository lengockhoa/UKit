// The test index outside vitest: real pytest, and jest and cargo through project-local stand-ins speaking their real report formats.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';

let p;
afterEach(() => { p?.cleanup(); p = null; });
const index = (framework) => JSON.parse(fs.readFileSync(path.join(p.storage, `test-index-${framework}.json`), 'utf8'));
const plan = async (framework, env) => { const r = await p.json(['plan', '--framework', framework], env); expect(r.body.verdict, r.stdout).not.toBe('INCOMPLETE'); return r.body; };
const ids = (framework, file) => index(framework).files[file].tests.map((t) => t.id.replace(`${file}::`, ''));

describe('test index per framework', () => {
  it('UVE:161 UVE:162 UVE:165 UVE:174 pytest: parameterized instances, inherited fixtures and scoped listing', async () => {
    const mark = "import os\nos.environ.get('L1_OPENED') and open(os.environ['L1_OPENED'], 'a').write('%s ')\n";
    p = await project({ 'pytest.ini': '[pytest]\n', 'tests/conftest.py': 'import pytest\n@pytest.fixture\ndef db():\n    return 1\n',
      'tests/test_a.py': `${mark.replace('%s', 'a')}import pytest\n\n@pytest.mark.parametrize('x', [1, 2])\ndef test_many(x, db):\n    assert db == 1\n\nclass TestBox:\n    def test_in(self):\n        pass\n`,
      'tests/test_b.py': `${mark.replace('%s', 'b')}def test_b():\n    pass\n` });
    const log = path.join(p.home, 'opened'); const opened = () => { const t = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split(' ') : []; fs.rmSync(log, { force: true }); return [...new Set(t)].sort(); };
    expect(await plan('pytest', { L1_OPENED: log })).toMatchObject({ tests: 4, collection: { listed: 2 } });
    expect(opened()).toEqual(['a', 'b']);
    const a = index('pytest').files['tests/test_a.py'];
    expect(ids('pytest', 'tests/test_a.py')).toEqual(['test_many[1]', 'test_many[2]', 'TestBox::test_in']);
    expect(a.tests.map((t) => t.line)).toEqual([5, 5, 10]);
    expect(a.tests[0]).toMatchObject({ instanceOf: 'tests/test_a.py::test_many', fixtures: expect.arrayContaining(['db', 'x']) });
    expect(a.tests[0].sid).not.toBe(a.tests[1].sid);
    expect(a.runner).toMatch(/^pytest@\d/);
    p.write('tests/test_c.py', `${mark.replace('%s', 'c')}def test_c():\n    pass\n`);
    const next = await plan('pytest', { L1_OPENED: log });
    expect(next.tests).toBe(5);
    // Literal files that did not change are not even imported; the parameterized one may depend on anything, so it is.
    expect(opened()).not.toContain('b');
    expect(ids('pytest', 'tests/test_c.py')).toEqual(['test_c']);
  }, 120_000);

  it('UVE:172 UVE:176 pytest: cases generated from the environment or a conftest hook are listed again', async () => {
    p = await project({ 'pytest.ini': '[pytest]\n', 'tests/conftest.py': "def pytest_generate_tests(metafunc):\n    if 'n' in metafunc.fixturenames: metafunc.parametrize('n', [1])\n",
      'tests/test_env.py': "import os, pytest\n@pytest.mark.parametrize('x', os.environ.get('L1_CASES', 'p').split(','))\ndef test_env(x): pass\n", 'tests/test_gen.py': 'def test_gen(n): pass\n' });
    await plan('pytest');
    expect([ids('pytest', 'tests/test_env.py'), ids('pytest', 'tests/test_gen.py')]).toEqual([['test_env[p]'], ['test_gen[1]']]);
    p.write('tests/conftest.py', "import values\ndef pytest_generate_tests(metafunc):\n    if 'n' in metafunc.fixturenames: metafunc.parametrize('n', values.N)\n");
    p.write('tests/values.py', 'N = [1, 2]\n');
    await plan('pytest', { L1_CASES: 'q,r' });
    expect([ids('pytest', 'tests/test_env.py'), ids('pytest', 'tests/test_gen.py')]).toEqual([['test_env[q]', 'test_env[r]'], ['test_gen[1]', 'test_gen[2]']]);
    p.write('tests/values.py', 'N = [1, 2, 3]\n'); await plan('pytest'); // only the conftest imports it
    expect(ids('pytest', 'tests/test_gen.py')).toEqual(['test_gen[1]', 'test_gen[2]', 'test_gen[3]']);
  }, 120_000);

  it('UVE:175 text a test file prints while it is collected is never taken for a test', async () => {
    p = await project({ 'pytest.ini': '[pytest]\n', 'tests/test_n.py': "import sys\nprint('tests/test_ghost.py::test_ghost')\nsys.__stdout__.write('tests/test_ghost.py::test_ghost\\n')\ndef test_real(): pass\n",
      'tests/n.test.js': "import { it } from 'vitest';\nconsole.log('tests/ghost.test.js > ghost');\nprocess.stdout.write('[{\"name\":\"ghost\",\"file\":\"tests/ghost.test.js\"}]\\n');\nit('real', () => {});\n" });
    expect(await plan('pytest')).toMatchObject({ files: 1, tests: 1 });
    expect(Object.keys(index('pytest').files)).toEqual(['tests/test_n.py']);
    expect(ids('pytest', 'tests/test_n.py')).toEqual(['test_real']);
    expect(await plan('vitest')).toMatchObject({ files: 1, tests: 1 });
    expect(index('vitest').files['tests/n.test.js'].tests.map((t) => t.id)).toEqual(['tests/n.test.js > real']);
  }, 120_000);

  it('UVE:161 UVE:171 jest and cargo, which cannot list cases, take them from what a whole run reported', async () => {
    const jest = `const fs = require('fs'), path = require('path'); const a = process.argv.slice(2); const root = process.cwd();
if (a.includes('--version')) { console.log('29.7.0'); process.exit(0); }
const all = fs.readdirSync(path.join(root, 'spec')).map((f) => path.join(root, 'spec', f)).sort();
if (a.includes('--listTests')) { console.log(JSON.stringify(all)); process.exit(0); }
const files = a.slice(a.indexOf('--runTestsByPath') + 1).map((f) => path.resolve(root, f));
fs.writeFileSync(a.find((x) => x.startsWith('--outputFile=')).slice(13), JSON.stringify({ success: true, testResults: files.map((name) => ({ name, status: 'passed', assertionResults: [...fs.readFileSync(name, 'utf8').matchAll(/it\\('([^']+)'/g)].map((m) => ({ title: m[1], fullName: m[1], ancestorTitles: [], status: 'passed', duration: 7 })) })) }));
`;
    p = await project({ 'spec/a.js': "it('one', () => {});\nit('two', () => {});\n", 'spec/b.js': "it('b', () => {});\n", 'Cargo.toml': '[package]\nname = "fx"\nversion = "0.1.0"\n', 'src/lib.rs': 'pub fn f() {}\n', 'tests/t.rs': '#[test]\nfn t_a() {}\n' });
    fs.rmSync(path.join(p.root, 'node_modules')); p.write('node_modules/jest/bin/jest.js', jest); p.write('node_modules/jest/package.json', '{"name":"jest","version":"29.7.0"}');
    await plan('jest'); expect(index('jest').files['spec/a.js'].tests).toEqual([]);
    expect((await p.json(['run', '--framework', 'jest'])).body.verdict).toBe('PASS');
    const first = index('jest').files['spec/a.js'].tests;
    expect(first.map((t) => [t.id, t.outcome, t.ms])).toEqual([['spec/a.js > one', 'passed', 7], ['spec/a.js > two', 'passed', 7]]);
    p.write('spec/a.js', "it('one', () => {});\nit('renamed', () => {});\n");
    expect((await p.json(['run', '--framework', 'jest'])).body.verdict).toBe('PASS');
    expect(index('jest').files['spec/a.js'].tests.map((t) => [t.id, t.sid, t.runs])).toEqual([['spec/a.js > one', first[0].sid, 2], ['spec/a.js > renamed', first[1].sid, 2]]);
    fs.renameSync(path.join(p.root, 'spec/a.js'), path.join(p.root, 'spec/c.js'));
    expect((await p.json(['run', '--framework', 'jest'])).body.verdict).toBe('PASS');
    expect(index('jest').files['spec/c.js'].tests.map((t) => [t.sid, t.runs, t.was.at(-1)])).toEqual([[first[0].sid, 3, 'spec/a.js > one'], [first[1].sid, 3, 'spec/a.js > renamed']]);
    if (process.platform === 'win32') return; // the cargo stand-in is a shell script
    p.write('bin/cargo', "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'cargo 1.80.0'; exit 0; }\nprintf '     Running tests/t.rs (target/debug/deps/t-0a)\\n\\nrunning 1 test\\ntest t_a ... ok\\n\\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\\n\\n'\n");
    fs.chmodSync(path.join(p.root, 'bin/cargo'), 0o755);
    const env = { PATH: `${path.join(p.root, 'bin')}${path.delimiter}${process.env.PATH}` };
    const run = (await p.json(['run', '--framework', 'cargo'], env)).body;
    expect([run.verdict, run.counts.passed]).toEqual(['PASS', 1]);
    expect(index('cargo').files['tests/t.rs']).toMatchObject({ runner: 'cargo@1.80.0', tests: [{ outcome: 'passed', runs: 1 }] });
  }, 120_000);
});
