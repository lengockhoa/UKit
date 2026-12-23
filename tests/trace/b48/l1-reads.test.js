// UVE:144, UVE:146 — what a learning run observes: the files a test opened for reading, and the source files it ran, for Node and Python.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { COVERAGE_PRELOAD, applyCoverage, collectCoverage, openedFiles, readCoverageMap } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const INDEX = path.join(REPO, 'template_project/.claude/ukit/index');
const PYTEST = spawnSync('python3', ['-m', 'pytest', '--version'], { encoding: 'utf8' }).status === 0;
const dirs = []; afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
function mk(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l1-reads-'))); dirs.push(root);
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  return root;
}
const run = (args, cwd, env = {}) => new Promise((resolve) => { const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26, env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ status: err ? err.code ?? 1 : 0, stdout, stderr })); c.stdin?.end(); });

/** What a plain Node program, run with the hook, is seen to open. */
async function observed(body, files = {}) {
  const root = mk({ 'hook.mjs': COVERAGE_PRELOAD, 'main.mjs': body, ...files }); const cov = path.join(root, '.ukit/cov');
  const r = await run(['--import', path.join(root, 'hook.mjs'), 'main.mjs'], root, { UKIT_UVE_COV_DIR: cov });
  return { r, root, cov, seen: openedFiles({ root, coverageDir: cov }) };
}

async function learn(framework, files) {
  const root = mk({ '.gitignore': 'node_modules\n.cache\n.ukit\n__pycache__\n.pytest_cache\n', ...files });
  if (framework === 'vitest') fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x'); g('add', '-A'); g('commit', '-qm', 'base');
  await run([path.join(INDEX, 'refresh-index.mjs'), '--root', root], root);
  const r = await run([path.join(INDEX, 'test-batches.mjs'), 'run', '--learn-coverage', '--framework', framework, '--root', root, '--json'], root);
  return { root, summary: JSON.parse(r.stdout), map: readCoverageMap(root) };
}

describe('the files a Node test opens', () => {
  it('UVE:144 every usual way to read a file is seen, also through the promise and named-import forms', async () => {
    const files = Object.fromEntries('abcdefgh'.split('').map((n) => [`data/${n}.json`, '{}']));
    const { r, seen } = await observed(`import fs, { readFileSync } from 'node:fs'; import { readFile, open } from 'node:fs/promises'; import { pathToFileURL } from 'node:url'; import path from 'node:path';
readFileSync('data/a.json', 'utf8'); await new Promise((ok) => fs.readFile('data/b.json', ok)); fs.closeSync(fs.openSync('data/c.json', 'r'));
await new Promise((ok) => fs.createReadStream('data/d.json').on('close', ok).resume()); await readFile('data/e.json'); await (await open('data/f.json')).close();
fs.readFileSync(pathToFileURL(path.resolve('data/g.json'))); fs.copyFileSync('data/h.json', 'copy.json');`, files);
    expect(r).toMatchObject({ status: 0, stderr: '' });
    expect(seen).toEqual(expect.arrayContaining(Object.keys(files)));
  });
  it('UVE:144 a file that was only written, is missing, or lies outside the project is not an input', async () => {
    const { r, seen } = await observed(`import fs from 'node:fs';
fs.writeFileSync('made.txt', 'x'); fs.closeSync(fs.openSync('opened.txt', 'w')); fs.closeSync(fs.openSync('flag.txt', fs.constants.O_WRONLY | fs.constants.O_CREAT));
try { fs.readFileSync('missing.txt'); } catch {} fs.readFileSync(process.execPath); fs.readFileSync('.ukit/state.json'); fs.readFileSync('node_modules/x/index.js'); fs.readFileSync('kept.json');`, { 'kept.json': '{}', '.ukit/state.json': '{}', 'node_modules/x/index.js': '' });
    expect(r).toMatchObject({ status: 0, stderr: '' });
    expect(seen.filter((f) => !f.endsWith('.mjs'))).toEqual(['kept.json']);
  });
  it('UVE:144 the hook is safe: results, errors and the functions themselves stay as they were, and only names are written down', async () => {
    const { r, cov } = await observed(`import fs from 'node:fs'; import util from 'node:util';
let code; try { fs.readFileSync('missing.txt'); } catch (e) { code = e.code; }
console.log(JSON.stringify([fs.readFileSync('kept.json', 'utf8'), code, fs.readFile.name, fs.readFile.length, util.inspect(await util.promisify(fs.readFile)('kept.json', 'utf8'))]));`, { 'kept.json': 'private body' });
    expect(JSON.parse(r.stdout)).toEqual(['private body', 'ENOENT', fs.readFile.name, fs.readFile.length, "'private body'"]);
    const reads = fs.readdirSync(cov).filter((n) => n.startsWith('reads-')); expect(reads).toHaveLength(1);
    expect(fs.readFileSync(path.join(cov, reads[0]), 'utf8')).not.toContain('private body');
  });
  it('UVE:144 a process that is told to stop still leaves what it opened', async () => {
    const { seen } = await observed("import fs from 'node:fs'; fs.readFileSync('kept.json'); process.kill(process.pid, 'SIGTERM'); await new Promise((ok) => setTimeout(ok, 150));", { 'kept.json': '{}' });
    expect(seen).toContain('kept.json');
  });
});

describe('what the plan does with it', () => {
  const entry = (root, reads) => { const cov = path.join(root, '.ukit/cov'); fs.mkdirSync(cov, { recursive: true }); fs.writeFileSync(path.join(cov, 'reads-1.json'), JSON.stringify(reads.map((f) => path.join(root, f)))); return collectCoverage({ root, runs: [{ testFile: 't/a.test.js', coverageDir: cov }] }); };
  it('UVE:144 a changed file that a test had read asks for that test, and says it was read', () => {
    const root = mk({ 't/a.test.js': 'a', 'conf/limits.json': '{}', 'conf/other.json': '{}' }); const map = entry(root, ['conf/limits.json', 't/a.test.js']);
    expect(Object.keys(map.tests['t/a.test.js'].reads)).toEqual(['conf/limits.json']);
    const plan = (changed) => applyCoverage({ changed: [changed], counts: {}, order: [], files: { 't/a.test.js': { status: 'cached', reasons: ['passing evidence'] } } }, { root, coverageMap: map });
    const hit = plan('conf/limits.json'); expect(hit.files['t/a.test.js'].status).toBe('required'); expect(hit.order).toEqual(['t/a.test.js']);
    expect(hit.files['t/a.test.js'].reasons[0]).toBe('runtime coverage: t/a.test.js read conf/limits.json (was cached)');
    expect(plan('conf/other.json').files['t/a.test.js'].status).toBe('cached');
  });
});

describe('real learning runs', () => {
  it('UVE:144 vitest: a configuration file named only at run time is learned, and nothing of the run itself is', async () => {
    const { summary, map } = await learn('vitest', { 'package.json': '{"name":"x","type":"module"}\n', 'vitest.config.js': 'export default {};\n', 'conf/limits.json': '{"max":3}\n',
      'tests/limits.test.js': "import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nit('max', () => expect(JSON.parse(fs.readFileSync(['conf', 'limits.json'].join('/'), 'utf8')).max).toBe(3));\n" });
    expect(summary.coverageLearning.recorded).toBe(1);
    const reads = Object.keys(map.tests['tests/limits.test.js'].reads);
    expect(reads).toContain('conf/limits.json'); expect(reads.filter((f) => /^(\.ukit|node_modules)|^tests\/limits/.test(f))).toEqual([]);
  }, 240000);
  it.skipIf(!PYTEST)('UVE:144, UVE:146 pytest: the modules a test ran and the files it opened are learned too', async () => {
    const { summary, map } = await learn('pytest', { 'pyproject.toml': '[tool.pytest.ini_options]\npythonpath = ["."]\n', 'conf/limits.json': '{"max":3}\n', 'pkg/__init__.py': '', 'pkg/late.py': 'def cap(n):\n    return min(n, 3)\n', 'pkg/unused.py': 'x = 1\n',
      'tests/test_limits.py': "import importlib, json\n\ndef test_max():\n    late = importlib.import_module('.'.join(['pkg', 'late']))\n    open('made.txt', 'w').close()\n    open('made.bin', 'xb').close()\n    with open('/'.join(['conf', 'limits.json'])) as f:\n        assert late.cap(9) == json.load(f)['max']\n",
      'tests/test_bad.py': 'def test_bad():\n    assert False\n' });
    expect(summary.coverageLearning).toMatchObject({ recorded: 1, skipped: [{ file: 'tests/test_bad.py' }] });
    const e = map.tests['tests/test_limits.py'];
    expect(Object.keys(e.sources)).toEqual(expect.arrayContaining(['pkg/__init__.py', 'pkg/late.py'])); expect(Object.keys(e.sources)).not.toContain('pkg/unused.py');
    expect(Object.keys(e.reads)).toContain('conf/limits.json'); expect(Object.keys(e.reads).filter((f) => f.startsWith('made'))).toEqual([]); expect(e.provenance).toMatchObject({ runner: 'pytest' });
  }, 240000);
});
