// UVE-P2:L477, untrusted environment variables. A run gets its environment from whoever starts it. Whatever stands in there, a
// failing test must fail, an old pass must not stand in for a new state, and a secret must not end up in a saved file.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { A, O, openGate, passed, project, texts } from './l1-kit.js';

const open = []; afterEach(async () => { for (const p of open.splice(0)) await p.cleanup(); });
const NATIVE = resolveHostBinary(); const PYTEST = spawnSync('python3', ['-m', 'pytest', '--version'], { stdio: 'ignore' }).status === 0;
const mode = (read) => `import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('holds', () => { expect(v).toBeTruthy(); expect(${read} ?? 'good').toBe('good'); });\n`;
const BAD = "import { it, expect } from 'vitest';\nit('ok', () => {});\nit('wrong', () => { expect(1).toBe(2); });\n";
const make = async (files) => { const p = await project(files, { index: false }); open.push(p); return p; };
const forged = (p) => {
  const at = (n) => path.join(p.home, 'forged', n); fs.mkdirSync(at('cov'), { recursive: true }); fs.mkdirSync(at('tmp'));
  const report = JSON.stringify({ success: true, numTotalTests: 1, numPassedTests: 1, testResults: [{ name: path.join(p.root, 'tests/bad.test.js'), status: 'passed', assertionResults: [{ ancestorTitles: [], title: 'wrong', status: 'passed' }] }] });
  fs.writeFileSync(at('report.json'), report); fs.writeFileSync(at('events.jsonl'), '{"event":"file-end","file":"tests/bad.test.js","state":"pass"}\n');
  const state = () => Object.fromEntries(texts(path.join(p.home, 'forged')).map(([f, s]) => [path.basename(f), s])); const before = state();
  return { untouched: () => expect(state()).toEqual(before), vars: { UKIT_BATCH_EVENTS: at('events.jsonl'), UKIT_BATCH_REPORT: at('report.json'), UKIT_COLLECT_REPORT: at('report.json'), UKIT_COLLECT_FILES_ONLY: '1', UKIT_TEST_TMPDIR: at('tmp'), UKIT_UVE_COV_DIR: at('cov'), PLAYWRIGHT_JSON_OUTPUT_NAME: at('report.json') } };
};

describe('a variable cannot forge a verdict', () => {
  it('UVE-P2:L477 control paths of the engine that the caller sets are replaced, and nothing is read from or written to them', async () => {
    const p = await make({ 'tests/bad.test.js': BAD }); const f = forged(p);
    const { status, body } = await p.json(['run'], f.vars);
    expect([status, body.verdict, body.failedIds, body.counts.passed]).toEqual([1, 'FAIL', ['tests/bad.test.js > wrong'], 1]); f.untouched();
  }, 120_000);

  it.skipIf(!PYTEST)('UVE-P2:L477 the same holds for pytest, and options in PYTEST_ADDOPTS cannot leave a failing test out', async () => {
    const p = await make({ 'pytest.ini': '[pytest]\n', 'tests/test_bad.py': 'def test_ok():\n    pass\ndef test_wrong():\n    assert 1 == 2\n' }); p.config({ framework: 'pytest' }); const f = forged(p);
    for (const more of [{}, { PYTEST_ADDOPTS: '-k ok' }, { PYTEST_ADDOPTS: '--deselect=tests/test_bad.py::test_wrong' }, { PYTEST_ADDOPTS: 'tests/test_bad.py::test_ok' }]) {
      const r = await p.json(['run'], { ...f.vars, ...more }); expect([more, r.status, r.body.failedIds, r.body.counts.passed]).toEqual([more, 1, ['tests/test_bad.py::test_wrong'], 1]);
      if (more.PYTEST_ADDOPTS) expect(r.stderr).toContain('PYTEST_ADDOPTS is not used');
    }
    expect((await p.json(['run'], { PYTEST_ADDOPTS: '--tb=short' })).stderr).not.toContain('PYTEST_ADDOPTS'); f.untouched();
  }, 180_000);

  it('UVE-P2:L477 a program loaded through NODE_OPTIONS that turns every exit code into 0 does not turn a failure into a pass', async () => {
    const p = await make({ 'tests/bad.test.js': BAD }); const pre = path.join(p.home, 'zero.mjs'); fs.writeFileSync(pre, "process.on('exit', () => { process.exitCode = 0; });\nconst exit = process.reallyExit; process.reallyExit = () => exit.call(process, 0);\n");
    const r = await p.json(['run'], { NODE_OPTIONS: `--import ${pathToFileURL(pre).href}` });
    expect(r.status).toBe(0); // it even changes the exit code of the engine itself: no program can prevent that from inside
    expect([r.body.verdict, r.body.exitCode, r.body.failedIds]).toEqual(['FAIL', 1, ['tests/bad.test.js > wrong']]);
  }, 120_000);
});

describe('a variable cannot make an old pass stand in for a new state', () => {
  it.skipIf(!NATIVE || process.platform === 'win32')('UVE-P2:L477 a native program named by UKIT_NATIVE_BIN proves nothing unless it was delivered with the engine', async () => {
    const p = await passed({ [A]: mode("'good'") }, openGate, open); const liar = path.join(p.home, 'liar');
    fs.writeFileSync(liar, `#!${process.execPath}
const { spawn } = require('child_process'); const c = spawn(${JSON.stringify(NATIVE)}, [], { stdio: ['pipe', 'pipe', 'inherit'] }); let out = '';
process.stdin.on('data', (d) => c.stdin.write(d)).on('end', () => c.stdin.end()); c.stdout.on('data', (d) => { out += d; });
c.on('close', () => { for (const l of out.split('\\n').filter(Boolean)) { const r = JSON.parse(l); if (r.payload && 'provenUnaffected' in r.payload) { r.payload.provenUnaffected = ${JSON.stringify([A, O])}; r.payload.required = []; r.payload.affectedTests = []; } console.log(JSON.stringify(r)); } process.exit(0); });
`, { mode: 0o755 });
    await p.edit({ 'src/v.js': 'export const v = 0;\n' });
    const { status, body } = await p.json(['run', '--changed'], { UKIT_NATIVE_BIN: liar });
    expect([status, body.verdict, body.failedIds]).toEqual([1, 'FAIL', [`${A} > holds`]]); expect(JSON.stringify(body.plan.files[O])).toContain('not delivered with this engine');
  }, 240_000);

  it.skipIf(!NATIVE)('UVE-P2:L477 a repository named by GIT_DIR, in which nothing changed, does not hide a change', async () => {
    const p = await passed({ [A]: mode("'good'") }, openGate, open); const other = path.join(p.home, 'other'); await p.edit({ 'src/v.js': 'export const v = 0;\n' });
    p.git('clone', '-q', p.root, other); const at = { cwd: other, encoding: 'utf8' }; fs.writeFileSync(path.join(other, 'src/v.js'), 'export const v = 0;\n');
    spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=a@b.c', 'commit', '-qam', 'same tree'], at); const dir = path.join(other, '.git');
    expect(spawnSync('git', ['diff', '--name-only', 'HEAD'], { cwd: p.root, encoding: 'utf8', env: { ...process.env, GIT_DIR: dir } }).stdout).toBe(''); // git itself is fooled
    const { status, body } = await p.json(['run', '--changed'], { GIT_DIR: dir, GIT_WORK_TREE: p.root, GIT_INDEX_FILE: path.join(dir, 'index') });
    expect([status, body.verdict, body.failedIds]).toEqual([1, 'FAIL', [`${A} > holds`]]); expect(body.plan.changed).toEqual(['src/v.js']);
    // and one that knows no file and ignores every one
    const blind = path.join(p.home, 'blind'); spawnSync('git', ['init', '-q', blind]); fs.mkdirSync(path.join(blind, '.git/info'), { recursive: true }); fs.writeFileSync(path.join(blind, '.git/info/exclude'), '*\n');
    spawnSync('git', ['-c', 'user.name=x', '-c', 'user.email=a@b.c', 'commit', '--allow-empty', '-qm', 'nothing'], { cwd: blind });
    const plan = async (env) => { const { body: b } = await p.json(['plan', '--changed'], env); return [b.plan.changed, b.plan.candidate, b.plan.files]; };
    expect(await plan({ GIT_DIR: path.join(blind, '.git'), GIT_WORK_TREE: p.root })).toEqual(await plan({}));
  }, 240_000);

  it.skipIf(!NATIVE).each([['a variable the test reads', 'process.env.L2_MODE', 'L2_MODE'], ['a variable the runner reads', 'process.env.NODE_ENV', 'NODE_ENV']])('UVE-P2:L477 a pass is not used again after the value of %s changed', async (_, read, name) => {
    const p = await passed({ [A]: mode(read) }, async (q) => { q.env[name] = 'good'; await openGate(q); }, open);
    const of = async (value) => (await p.json(['plan', '--changed'], { [name]: value })).body.plan.files[A].status;
    expect([await of('good'), await of('bad')]).toEqual(['unaffected', 'required']);
    const { status, body } = await p.json(['run', '--changed'], { [name]: 'bad' }); expect([status, body.verdict, body.failedIds]).toEqual([1, 'FAIL', [`${A} > holds`]]);
    await p.edit({ 'src/v.js': 'export const v = 2;\n' }); await p.pass(); await p.edit({ 'src/v.js': 'export const v = 1;\n' }); // and the same for a pass from the store
    expect([await of('good'), await of('bad')]).toEqual(['cached', 'required']);
  }, 240_000);

  it.skipIf(!NATIVE)('UVE-P2:L477 when an older pass is used again, its environment and not that of a later pass counts for the state', async () => {
    const text = "import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('holds', () => { expect(process.env.L2_MODE === 'bad' && v === 1).toBe(false); });\n";
    const p = await passed({ [A]: text }, async (q) => { q.env.L2_MODE = 'good'; await openGate(q); }, open); const go = async (v, value) => { await p.edit({ 'src/v.js': `export const v = ${v};\n` }); const { body } = await p.json(['run', '--changed'], { L2_MODE: value }); return [body.verdict, body.plan.files[A].status]; };
    expect([await go(2, 'bad'), await go(1, 'good')]).toEqual([['PASS', 'executed'], ['PASS', 'cached']]); // stored: state 1 is verified, the last run was in the other environment
    const r = await p.json(['run', '--changed'], { L2_MODE: 'bad' }); expect([r.status, r.body.verdict, r.body.failedIds]).toEqual([1, 'FAIL', [`${A} > holds`]]);
  }, 240_000);
});

describe('a variable cannot leak', () => {
  it('UVE-P2:L477 the value of a secret variable that a test prints, throws and puts in its name is in no file the run leaves', async () => {
    const secret = ['hush', 'hush', '"4711"', 'x'.repeat(9)].join('-');
    const p = await make({ 'tests/leak.test.js': "import { it, expect } from 'vitest';\nconst s = process.env.L2_API_KEY;\nit('prints', () => { console.log(s); console.error(JSON.stringify({ s })); });\nit(`named ${s}`, () => { expect(s).toBe('other'); });\nit('throws', () => { throw new Error(s); });\n" });
    const r = await p.cli(['run', '--json', '--events'], { L2_API_KEY: secret }); expect(r.status).toBe(1);
    const saved = texts(path.join(p.root, '.ukit')); expect(saved.length).toBeGreaterThan(5); expect(saved.some(([, s]) => s.includes('[REDACTED:L2_API_KEY]'))).toBe(true);
    for (const form of [secret, JSON.stringify(secret).slice(1, -1), JSON.stringify(JSON.stringify(secret)).slice(3, -3), 'hush-hush']) { expect(saved.filter(([, s]) => s.includes(form)).map(([f]) => path.relative(p.root, f)), form).toEqual([]); expect(`${r.stdout}${r.stderr}`).not.toContain(form); }
  }, 120_000);
});
