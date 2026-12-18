import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Behavioural acceptance scenarios (C, D, E) against REAL pytest processes in throwaway projects.
// Synthetic fixtures model the Sanic incident (global app registry that keeps every app alive) without Sanic itself.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(repo, 'template_project/.claude/ukit/index/test-batches.mjs');
const PY = process.env.UKIT_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const userBase = (() => {
  const res = spawnSync(PY, ['-c', 'import site;print(site.getuserbase())'], { encoding: 'utf8', env: { ...process.env, HOME: os.userInfo().homedir } });
  return res.status === 0 ? res.stdout.trim() : null;
})();
const PY_ENV = userBase ? { PYTHONUSERBASE: userBase } : {};
const hasPytest = spawnSync(PY, ['-m', 'pytest', '--version'], { encoding: 'utf8', env: { ...process.env, ...PY_ENV } }).status === 0;
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tb-scn-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
// Async so the scenarios (each in its own throwaway project) overlap instead of queueing behind scenario C.
const cli = (root, args, timeout = 300_000) => new Promise((resolve) => {
  const child = execFile(process.execPath, [CLI, ...args, '--json'], { cwd: root, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...PY_ENV } }, (err, stdout, stderr) => {
    resolve({ code: err ? (typeof err.code === 'number' ? err.code : null) : 0, json: JSON.parse(stdout || '{}'), stderr });
  });
  child.stdin.on('error', () => {});
  child.stdin.end();
});

// Fake framework with a class-level registry, like Sanic._app_registry.
const FAKE_APP = [
  'class App:',
  '    registry = {}',
  '    def __init__(self, name):',
  '        self.name = name',
  '        self.blob = bytearray(64 * 1024)',
  '        App.registry[name] = self',
  '',
].join('\n');
const leakyConftest = [
  'import itertools, pytest',
  'from fakeapp import App',
  '_n = itertools.count()',
  '@pytest.fixture',
  'def app():',
  '    return App(f"app_{next(_n)}")',
  '',
].join('\n');
const leakyFile = (cases) => [
  'import pytest',
  `@pytest.mark.parametrize("i", range(${cases}))`,
  'def test_route(app, i):',
  '    assert app.name',
  '',
].join('\n');

describe.concurrent.skipIf(!hasPytest)('scenario C — 10,000 synthetic app tests', () => {
  it('discovers and accounts every id across bounded fresh-process batches, measures memory, never touches guarded data', async () => {
    const files = { 'pytest.ini': '[pytest]\ntestpaths = tests\npythonpath = .\n', 'fakeapp.py': FAKE_APP, 'tests/conftest.py': leakyConftest, 'data/auth.db': 'real' };
    for (let f = 0; f < 20; f += 1) files[`tests/test_routes_${String(f).padStart(2, '0')}.py`] = leakyFile(500);
    const root = project(files);
    const { code, json } = await cli(root, ['run', '--framework', 'pytest', '--guard', 'data']);
    expect(json.inventory).toMatchObject({ files: 20, tests: 10_000, idLevel: true });
    expect(json.reported).toBe(10_000);
    expect(json.unaccounted).toEqual([]);
    expect(json.batches.planned).toBe(20);
    expect(json.batches.completed).toBe(20);
    expect(json.batchDetail.every((b) => b.reported === 500)).toBe(true);
    expect(json.batchDetail.every((b) => b.peakMb == null || b.peakMb > 0)).toBe(true);
    expect(json.isolation.changed).toEqual([]);
    expect(json.oversized).toHaveLength(20);
    expect(json.verdict).toBe('PASS');
    expect(code).toBe(0);
    expect(fs.readFileSync(path.join(root, 'data/auth.db'), 'utf8')).toBe('real');
  }, 300_000);

  it('audit flags the retention pattern (per-test app, unique name, no teardown) in new files', async () => {
    const root = project({ 'pytest.ini': '[pytest]\ntestpaths = tests\npythonpath = .\n', 'fakeapp.py': FAKE_APP.replace('class App', 'class Sanic'), 'tests/conftest.py': leakyConftest.replace(/App/g, 'Sanic'), 'tests/test_r.py': leakyFile(3) });
    const { json } = await cli(root, ['audit', '--framework', 'pytest']);
    const codes = [...json.errors, ...json.warnings].map((f) => f.code);
    expect(codes).toEqual(expect.arrayContaining(['fixture-no-teardown', 'app-per-test', 'registry-growth']));
  }, 60_000);
});

describe.concurrent.skipIf(!hasPytest)('scenario D — existing oversized file', () => {
  it('split-oversized runs a 250-case legacy file as id chunks, accounts all ids, edits no test file', async () => {
    const big = 'import pytest\n@pytest.mark.parametrize("i", range(250))\ndef test_route(i):\n    assert i >= 0\n';
    const root = project({ 'pytest.ini': '[pytest]\ntestpaths = tests\n', 'tests/test_legacy.py': big, 'tests/test_small.py': 'def test_a(): pass\n' });
    const plan = await cli(root, ['plan', '--framework', 'pytest']);
    expect(plan.json.oversized.map((o) => o.file)).toEqual(['tests/test_legacy.py']);
    const { code, json } = await cli(root, ['run', '--framework', 'pytest', '--split-oversized']);
    expect(json.batches.planned).toBe(4); // 3 id chunks + the small file
    expect(json.reported).toBe(251);
    expect(json.unaccounted).toEqual([]);
    expect(json.verdict).toBe('PASS');
    expect(code).toBe(0);
    expect(fs.readFileSync(path.join(root, 'tests/test_legacy.py'), 'utf8')).toBe(big);
  }, 120_000);
});

describe.concurrent.skipIf(!hasPytest || process.platform === 'win32')('scenario E — one test needs more memory than any batch size allows', () => {
  it('a SIGKILLed single-file batch is INCOMPLETE, classified as resource exhaustion, with every lost id listed', async () => {
    const root = project({
      'pytest.ini': '[pytest]\ntestpaths = tests\n',
      'tests/test_ok.py': 'def test_ok(): pass\n',
      // Simulates the OOM killer deterministically (allocating real GBs in CI is not acceptable).
      'tests/test_huge.py': 'import os, signal\ndef test_huge(): os.kill(os.getpid(), signal.SIGKILL)\ndef test_after(): pass\n',
    });
    const { code, json } = await cli(root, ['run', '--framework', 'pytest', '--batch-files', '1']);
    expect(json.verdict).toBe('INCOMPLETE');
    expect(code).toBe(2);
    expect(json.unaccounted).toEqual(['tests/test_huge.py::test_huge', 'tests/test_huge.py::test_after']);
    expect(json.infraFailures).toHaveLength(1);
    // GNU time / no wrapper name the signal (SIGKILL); macOS time only reports "terminated abnormally".
    expect(['killed-resource-exhaustion-suspected', 'killed-by-signal-unknown']).toContain(json.infraFailures[0].kind);
    expect(json.infraFailures[0].note).toMatch(/smaller batches cannot fix this/);
    expect(json.counts.failed).toBe(0);
  }, 60_000);
});
