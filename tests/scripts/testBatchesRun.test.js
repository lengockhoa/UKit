import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// End-to-end: the real CLI drives real pytest / vitest processes in a temp project.
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(repo, 'template_project/.claude/ukit/index/test-batches.mjs');
const PY = process.env.UKIT_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
// The suite runs under a throwaway HOME (tests/setup/isolated-home.mjs), which also hides a pytest installed in
// the developer's Python user site. Point ONLY the child interpreter at that user base (read-only imports:
// the runner disables pytest's cache provider and bytecode writes); HOME itself stays isolated.
const userBase = (() => {
  const res = spawnSync(PY, ['-c', 'import site;print(site.getuserbase())'], { encoding: 'utf8', env: { ...process.env, HOME: os.userInfo().homedir } });
  return res.status === 0 ? res.stdout.trim() : null;
})();
const PY_ENV = userBase ? { PYTHONUSERBASE: userBase } : {};
const hasPytest = spawnSync(PY, ['-m', 'pytest', '--version'], { encoding: 'utf8', env: { ...process.env, ...PY_ENV } }).status === 0;
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tb-run-'));
  roots.push(root);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  return root;
}
const cli = (root, args) => {
  const res = spawnSync(process.execPath, [CLI, ...args, '--json'], { cwd: root, encoding: 'utf8', timeout: 120_000, env: { ...process.env, ...PY_ENV } });
  return { code: res.status, json: JSON.parse(res.stdout || '{}'), stderr: res.stderr };
};

describe.skipIf(!hasPytest)('test-batches run — pytest', () => {
  const PYTEST = {
    'pytest.ini': '[pytest]\ntestpaths = tests\n',
    'tests/test_a.py': [
      'import pytest', '@pytest.mark.parametrize("x", [1, 2, 3])', 'def test_p(x): assert x',
      'def test_f(): assert 0', '@pytest.mark.xfail', 'def test_x(): assert 0',
      '@pytest.fixture', 'def bad():', '    raise RuntimeError("setup boom")', 'def test_e(bad): pass',
      '@pytest.mark.skip', 'def test_s(): pass', '',
    ].join('\n'),
    'tests/test_b.py': 'def test_ok(): pass\ndef test_ok2(): pass\n',
    'tests/test_c.py': 'def test_one(): pass\n',
    'data/auth.db': 'real',
  };

  it('accounts every collected id across batches and reports all outcome kinds', () => {
    const root = project(PYTEST);
    const { code, json } = cli(root, ['run', '--framework', 'pytest', '--batch-files', '1', '--guard', 'data']);
    expect(json.inventory).toMatchObject({ files: 3, tests: 10, idLevel: true });
    expect(json.batches).toMatchObject({ planned: 3, completed: 3 });
    expect(json.counts).toMatchObject({ passed: 6, failed: 1, error: 1, skipped: 1, xfailed: 1 });
    expect(json.unaccounted).toEqual([]);
    expect(json.failedIds.sort()).toEqual(['tests/test_a.py::test_e', 'tests/test_a.py::test_f']);
    expect(json.verdict).toBe('FAIL');
    expect(code).toBe(1);
    expect(fs.existsSync(path.join(root, json.runDir, 'summary.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, json.runDir, '.plugin'))).toBe(false);
  });

  it('a process crash is INCOMPLETE with the lost ids listed; later batches still run', () => {
    const root = project({ ...PYTEST, 'tests/test_a.py': 'def test_ok(): pass\n', 'tests/test_b.py': 'import os\ndef test_crash(): os._exit(9)\ndef test_after(): pass\n' });
    const { code, json } = cli(root, ['run', '--framework', 'pytest', '--batch-files', '1']);
    expect(json.verdict).toBe('INCOMPLETE');
    expect(code).toBe(2);
    expect(json.unaccounted).toEqual(['tests/test_b.py::test_crash', 'tests/test_b.py::test_after']);
    expect(json.counts.passed).toBe(2);
  });

  it('a test that writes into a guarded real-data path makes the run UNSAFE', () => {
    const root = project({ ...PYTEST, 'tests/test_a.py': 'import pathlib\ndef test_w():\n    pathlib.Path("data/auth.db").write_text("clobbered")\n' });
    const { code, json } = cli(root, ['run', '--framework', 'pytest', '--guard', 'data']);
    expect(json.verdict).toBe('UNSAFE');
    expect(code).toBe(3);
    expect(json.isolation.changed).toEqual(['data/auth.db modified']);
  });

  it('collection errors stop the run as INCOMPLETE before any batch', () => {
    const root = project({ ...PYTEST, 'tests/test_a.py': 'import does_not_exist_ukit\n' });
    const { code, json } = cli(root, ['run', '--framework', 'pytest']);
    expect(code).toBe(2);
    expect(json.error).toMatch(/collection failed/);
  });

  it('detect-leaks reports in-process samples for one file', () => {
    const root = project({ ...PYTEST, 'tests/test_a.py': 'KEEP = []\n' + Array.from({ length: 6 }, (_, i) => `def test_${i}(): KEEP.append(bytearray(1024))`).join('\n') + '\n' });
    const { json } = cli(root, ['detect-leaks', '--framework', 'pytest', '--file', 'tests/test_a.py']);
    expect(json.series.samples).toBe(12);
    expect(['warmup-then-flat', 'some-growth-recheck', 'likely-unbounded-growth', 'insufficient-samples']).toContain(json.series.verdict);
  });
});

describe('test-batches run — vitest', () => {
  it('runs file batches in fresh processes and surfaces import errors as failures', () => {
    const root = project({
      'package.json': '{"name":"p","type":"module","devDependencies":{"vitest":"2"}}',
      'tests/a.test.js': 'import {test,expect} from "vitest";\ntest.each([1,2])("p %s",()=>{});\ntest("bad",()=>{expect(1).toBe(2)});\n',
      'tests/b.test.js': 'import {test} from "vitest";\ntest("ok",()=>{});\n',
      'tests/c.test.js': 'throw new Error("import boom");\n',
    });
    fs.symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    const { code, json } = cli(root, ['run', '--framework', 'vitest', '--batch-files', '2']);
    expect(json.inventory.files).toBe(3);
    expect(json.batches).toMatchObject({ planned: 2, completed: 2 });
    expect(json.counts).toMatchObject({ passed: 3, failed: 1 });
    expect(json.failedIds).toEqual(['tests/a.test.js > bad']);
    expect(json.fileErrors.map((e) => e.file)).toEqual(['tests/c.test.js']);
    expect(code).toBe(1);
  }, 60_000);
});
