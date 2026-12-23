// Lane 1: what a framework does by itself (parameters, fixtures, hooks, set-up, tear-down, reporting) is what it does under UKit.
// The same project runs once with the bare framework and once through the shipped CLI; every step the tests take is logged.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';

const open = [];
afterAll(() => { for (const p of open) p.cleanup(); });
const VITEST = {
  'tests/setup.js': "import { appendFileSync } from 'node:fs';\nimport { afterAll, beforeAll } from 'vitest';\nconst log = (s) => appendFileSync(process.env.L1_LOG, `${s}\\n`);\nbeforeAll(() => log('setup file'));\nafterAll(() => log('setup file done'));\n",
  'vitest.config.js': "export default { test: { setupFiles: ['./tests/setup.js'] } };\n",
  'tests/life.test.js': `import { appendFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, test } from 'vitest';
const log = (s) => appendFileSync(process.env.L1_LOG, s + '\\n');
const withDb = test.extend({ db: async ({}, use) => { log('open db'); await use({ n: 7 }); log('close db'); } });
beforeAll(() => log('before all')); afterAll(() => log('after all'));
describe('group', () => {
  beforeEach(() => log('before each')); afterEach(() => log('after each'));
  it.each([[1, 2], [2, 4]])('doubles %i', (a, b) => { log('case ' + a); expect(a * 2).toBe(b); });
  withDb('uses the fixture', ({ db }) => { log('db ' + db.n); });
  it.skip('left out on purpose', () => { log('never'); }); // 2026-12-23: a skipped case is what this fixture is about
  it('fails loudly', () => { console.log('OUT-' + 'line'); console.error('ERR-' + 'line'); log('fail'); expect('left').toBe('right'); });
});
`,
};
const PYTEST = {
  'pytest.ini': '[pytest]\n',
  'tests/conftest.py': "import os\nimport pytest\n\ndef log(s):\n    open(os.environ['L1_LOG'], 'a').write(s + '\\n')\n\n@pytest.fixture(scope='session')\ndef db():\n    log('open db')\n    yield 7\n    log('close db')\n\n@pytest.fixture(autouse=True)\ndef around(request):\n    log('before ' + request.node.name)\n    yield\n    log('after ' + request.node.name)\n",
  'tests/test_life.py': "import sys\nimport pytest\nfrom conftest import log\n\ndef setup_module():\n    log('module up')\n\ndef teardown_module():\n    log('module down')\n\n@pytest.mark.parametrize('a,b', [(1, 2), (2, 4)])\ndef test_double(a, b):\n    log(f'case {a}')\n    assert a * 2 == b\n\ndef test_db(db):\n    log(f'db {db}')\n\n@pytest.mark.skip\ndef test_left_out():\n    log('never')\n\ndef test_fails():\n    print('OUT-' + 'line')\n    print('ERR-' + 'line', file=sys.stderr)\n    log('fail')\n    assert 'left' == 'right'\n",
};
const steps = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n') : []);

describe('framework behaviour through the runner', () => {
  it.each([
    ['vitest', VITEST, (p) => [process.execPath, [path.join(p.root, 'node_modules/vitest/vitest.mjs'), 'run']], ['setup file', 'open db', 'after each', 'setup file done']],
    ['pytest', PYTEST, () => ['python3', ['-m', 'pytest', '-q', '-p', 'no:cacheprovider']], ['module up', 'open db', 'close db', 'module down']],
  ])('UVE:413 UVE:414 UVE:415 %s keeps parameters, fixtures, hooks, skips, order and output', async (name, files, bare, must) => {
    const p = await project(files, { index: false }); open.push(p); p.config({ framework: name });
    const [alone, through] = ['alone', 'through'].map((n) => path.join(p.home, `${n}.log`));
    const [cmd, args] = bare(p); const direct = spawnSync(cmd, args, { cwd: p.root, env: { ...process.env, ...p.env, L1_LOG: alone }, encoding: 'utf8' });
    expect(direct.status, direct.stdout + direct.stderr).toBe(1);
    const { status, body } = await p.json(['run'], { L1_LOG: through });
    expect([status, body.verdict]).toEqual([1, 'FAIL']);
    expect(steps(alone)).toEqual(expect.arrayContaining(must)); expect(steps(alone)).not.toContain('never');
    expect(steps(through)).toEqual(steps(alone)); // the same steps in the same order, each exactly once
    expect(body.counts).toMatchObject({ passed: 3, failed: 1, skipped: 1 });
    const kept = ['output.log', 'report.json'].map((n) => fs.readFileSync(path.join(p.runDir(body), 'batch-001', n), 'utf8')).join('\n');
    const said = fs.readFileSync(path.join(p.runDir(body), 'batch-001', 'output.log'), 'utf8'); expect([said.includes('OUT-line'), said.includes('ERR-line')]).toEqual([true, true]);
    for (const s of ['OUT-line', 'ERR-line', 'left', 'right']) expect(kept).toContain(s);
    expect(body.failedIds).toHaveLength(1); expect(body.failedIds[0]).toMatch(/life.*fails/);
    expect(fs.existsSync(path.join(p.runDir(body), 'batch-001', 'report.json'))).toBe(true);
  }, 240_000);
});
