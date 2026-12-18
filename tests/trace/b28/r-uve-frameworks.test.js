// @test-size medium
// b28 lane R (UVE:744/745): the real test-batches CLI discovers supported test frameworks and their INSTALLED versions
// from authoritative project metadata — vitest (package.json dep + installed bin), pytest (pytest.ini + the project's
// python), cargo (Cargo.toml + the project's cargo) and jest (package.json dep + jest.config, version of the actually
// resolved jest artifact).
// Variation: package manager lockfiles, a project-owned Python venv (with and without pytest), a Cargo workspace with
// member crates, and test-configuration include patterns. Cases: 2
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { REPO, CLI } from '../b27/_uve-fixture.js';

const NM = path.join(REPO, 'node_modules');
const dirs = [];
const mkRaw = (files, { nodeModules = false } = {}) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28-r4-')));
  dirs.push(root);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  }
  if (nodeModules) fs.symlinkSync(NM, path.join(root, 'node_modules'));
  return root;
};
const plan = (root, args = []) => {
  const r = spawnSync(process.execPath, [CLI, 'plan', ...args, '--root', root], { cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, HOME: os.tmpdir(), UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9', UKIT_INDEX_EMBED_AUTO: '0' } });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, stdout: r.stdout };
};
const planLine = (root, args = []) => plan(root, args).stdout.split('\n').find((l) => l.startsWith('[test-batches] plan '));
const realVitestVersion = () => JSON.parse(fs.readFileSync(path.join(NM, 'vitest', 'package.json'), 'utf8')).version;
const realPytestVersion = () => { const r = spawnSync('python3', ['-m', 'pytest', '--version'], { encoding: 'utf8' }); return /pytest\s+([\d.]+)/.exec(`${r.stdout}${r.stderr}`)[1]; };
const realCargoVersion = () => /cargo\s+([\d.]+)/.exec(spawnSync('cargo', ['--version'], { encoding: 'utf8' }).stdout)[1];
// The jest artifact must be resolved deterministically: a bare `npx --no-install jest` depends on ambient machine
// state (global installs / pre-existing npx caches) that an isolated test environment cannot rely on, so the fixture
// installs its own jest from its package.json and the plan carries that locally resolved version.
const installJest = (root) => {
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: root, encoding: 'utf8', timeout: 600000 });
  if (r.status !== 0) throw new Error(`fixture jest install failed (exit ${r.status}): ${(r.stderr || r.stdout || '').slice(-300)}`);
  return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'jest', 'package.json'), 'utf8')).version;
};

afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('b28 lane R: framework discovery from authoritative project metadata', () => {
  it('[UVE:744] every supported framework is discovered with its installed version from authoritative metadata: vitest, pytest, cargo and jest plans each carry the version of the artifact actually resolved for the project', () => {
    // vitest: version comes from the project's installed vitest
    const vt = mkRaw({
      'package.json': `${JSON.stringify({ name: 'fx-vt', type: 'module', devDependencies: { vitest: realVitestVersion() } })}\n`,
      'vitest.config.js': 'export default {};\n',
      'tests/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n",
    }, { nodeModules: true });
    const vtLine = planLine(vt);
    expect(vtLine).toBe(`[test-batches] plan vitest ${realVitestVersion()}: 1 files, 1 tests, 1 batches`);

    // pytest: version comes from the project's python environment running its installed pytest
    const py = mkRaw({
      'pytest.ini': '[pytest]\n',
      'tests/test_x.py': 'def test_x():\n    pass\n',
    });
    expect(planLine(py)).toBe(`[test-batches] plan pytest ${realPytestVersion()}: 1 files, 1 tests, 1 batches`);

    // cargo: version comes from the project's cargo toolchain
    const cargo = mkRaw({
      'Cargo.toml': '[package]\nname = "fx-cargo"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub fn f() {}\n',
      'tests/t.rs': '#[test]\nfn t_a() { assert!(true); }\n',
    });
    expect(planLine(cargo)).toBe(`[test-batches] plan cargo ${realCargoVersion()}: 1 files, unknown (file-level) tests, 1 batches`);

    // jest: detected from the project's authoritative metadata (package.json dep + jest.config), and the plan
    // carries the version of the jest artifact actually resolved for the project (its own npm-installed jest)
    const js = mkRaw({
      'package.json': `${JSON.stringify({ name: 'fx-js', type: 'module', devDependencies: { jest: '^29.7.0' } })}\n`,
      'jest.config.js': 'export default {};\n',
      'tests/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n",
    });
    const jestVer = installJest(js);
    const r = plan(js);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/jest/);
    expect(r.stdout).toContain(`[test-batches] plan jest ${jestVer}: 1 files, unknown (file-level) tests, 1 batches`);
  });

  it('[UVE:745] discovery does not assume one package manager, Python environment, Rust workspace or test configuration: each variation is honored from the project itself', () => {
    // package manager variation: yarn / pnpm / npm lockfiles around the same package.json metadata
    const baseFiles = (lock) => ({
      'package.json': `${JSON.stringify({ name: 'fx-pm', type: 'module', devDependencies: { vitest: realVitestVersion() } })}\n`,
      'vitest.config.js': 'export default {};\n',
      'tests/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n",
      [lock.name]: lock.body,
    });
    const locks = [
      { name: 'yarn.lock', body: '# yarn lockfile v1\n' },
      { name: 'pnpm-lock.yaml', body: 'lockfileVersion: 5.4\n' },
      { name: 'package-lock.json', body: '{"name":"fx-pm","lockfileVersion":3}\n' },
    ];
    for (const lock of locks) {
      const root = mkRaw(baseFiles(lock), { nodeModules: true });
      expect(planLine(root), lock.name).toBe(`[test-batches] plan vitest ${realVitestVersion()}: 1 files, 1 tests, 1 batches`);
    }

    // Python environment variation: the project's own .venv interpreter is used, with and without pytest in it
    const sysPytest = realPytestVersion();
    const venvWith = mkRaw({ 'pytest.ini': '[pytest]\n', 'tests/test_x.py': 'def test_x():\n    pass\n' });
    execFileSync('python3', ['-m', 'venv', '--system-site-packages', '.venv'], { cwd: venvWith, timeout: 120000 });
    expect(planLine(venvWith)).toBe(`[test-batches] plan pytest ${sysPytest}: 1 files, 1 tests, 1 batches`);
    const venvWithout = mkRaw({ 'pytest.ini': '[pytest]\n', 'tests/test_x.py': 'def test_x():\n    pass\n' });
    execFileSync('python3', ['-m', 'venv', '.venv'], { cwd: venvWithout, timeout: 120000 });
    const noPy = plan(venvWithout);
    expect(noPy.status).toBe(2);
    expect(noPy.out).toMatch(/pytest collection failed/); // the empty venv is honored: no silent fallback to system python
    expect(noPy.out).not.toBe(`[test-batches] plan pytest ${sysPytest}: 1 files, 1 tests, 1 batches`);

    // Rust workspace variation: member crates are walked — two crates, both test targets discovered
    const ws = mkRaw({ 'Cargo.toml': '[workspace]\nmembers = ["crates/a","crates/b"]\nresolver = "2"\n' });
    for (const k of ['a', 'b']) {
      for (const d of ['src', 'tests']) fs.mkdirSync(path.join(ws, 'crates', k, d), { recursive: true });
      fs.writeFileSync(path.join(ws, 'crates', k, 'Cargo.toml'), `[package]\nname = "k-${k}"\nversion = "0.1.0"\nedition = "2021"\n`);
      fs.writeFileSync(path.join(ws, 'crates', k, 'src', 'lib.rs'), 'pub fn f() {}\n');
      fs.writeFileSync(path.join(ws, 'crates', k, 'tests', 't.rs'), `#[test]\nfn t_${k}() { assert!(true); }\n`);
    }
    expect(planLine(ws)).toBe(`[test-batches] plan cargo ${realCargoVersion()}: 2 files, unknown (file-level) tests, 1 batches`);
    const single = mkRaw({
      'Cargo.toml': '[package]\nname = "fx-cargo"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub fn f() {}\n',
      'tests/t.rs': '#[test]\nfn t_a() { assert!(true); }\n',
    });
    expect(planLine(single)).toBe(`[test-batches] plan cargo ${realCargoVersion()}: 1 files, unknown (file-level) tests, 1 batches`);

    // test configuration variation: vitest.config include patterns decide the inventory, not a default directory
    const cfg = mkRaw({
      'package.json': `${JSON.stringify({ name: 'fx-cfg', type: 'module', devDependencies: { vitest: realVitestVersion() } })}\n`,
      'vitest.config.js': "export default { test: { include: ['spec/**/*.test.js'] } };\n",
      'spec/one.test.js': "import { it } from 'vitest';\nit('one', () => {});\n",
      'spec/two.test.js': "import { it } from 'vitest';\nit('two', () => {});\n",
      'tests/a.test.js': "import { it } from 'vitest';\nit('a', () => {});\n", // outside the configured include: not assumed
    }, { nodeModules: true });
    expect(planLine(cfg)).toBe(`[test-batches] plan vitest ${realVitestVersion()}: 2 files, 2 tests, 1 batches`);
  });
});
