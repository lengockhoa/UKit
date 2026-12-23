// Shared helpers for the b27 lane C UVE tests (no test cases): a throwaway git repo with real vitest tests (node_modules
// symlinked), the real refresh-index / test-batches CLIs, and an isolated HOME so the UVE integrity key never touches the user's.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';

export const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
export const CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs');
export const REFRESH = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'refresh-index.mjs');
const NM = path.join(REPO, 'node_modules');

export const T = (n, dep = 'v', expected = 1) => `import { it, expect } from 'vitest';\nimport { ${dep} } from '../src/${dep}.js';\nit('t${n}', () => expect(${dep}).toBe(${expected}));\n`;
export const FILES = {
  'src/v.js': 'export const v = 1;\n',
  'src/w.js': 'export const w = 1;\n',
  'tests/a.test.js': T('a', 'v'),
  'tests/b.test.js': T('b', 'w'),
};

export function sh(args, cwd, env = {}) {
  return new Promise((resolve) => {
    const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
    c.stdin?.on('error', () => {});
    c.stdin?.end();
  });
}

/** Create a committed fixture repo; `home` is an isolated HOME for every CLI call made through `run`/`plan`. */
export async function repo(files = FILES, { extraBase = {}, index = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27-uve-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27-home-')));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  for (const [rel, text] of Object.entries({ 'package.json': '{"name":"uve-fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...extraBase, ...files })) write(rel, text);
  fs.symlinkSync(NM, path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'x');
  git('add', '-A'); git('commit', '-qm', 'base');
  const env = { HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') };
  const p = {
    root, home, write, git, env,
    // Windows gives a folder free a moment after the last process in it has ended (seen on the hosted machines: rmSync gave up on the
    // first EBUSY, its own retry did not wait). A process that stays for good still fails here.
    cleanup: () => { const end = Date.now() + 8000; for (const d of [root, home]) for (;;) { try { fs.rmSync(d, { recursive: true, force: true }); break; } catch (e) { if (!['EBUSY', 'EPERM', 'ENOTEMPTY'].includes(e.code) || Date.now() > end) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); } } },
    refresh: (...changed) => sh([REFRESH, '--root', root, ...(changed.length ? ['--changed', ...changed] : [])], root, env),
    cli: (args, extraEnv = {}) => sh([CLI, ...args, '--root', root], root, { ...env, ...extraEnv }),
    json: async (args, extraEnv = {}) => { const r = await p.cli([...args, '--json'], extraEnv); return { ...r, body: JSON.parse(r.stdout) }; },
    evidence: () => { const d = path.join(root, '.ukit', 'storage', 'uve', 'evidence'); return fs.existsSync(d) ? fs.readdirSync(d).sort().map((n) => ({ name: n, file: path.join(d, n), rec: JSON.parse(fs.readFileSync(path.join(d, n), 'utf8')) })) : []; },
  };
  if (index) await p.refresh();
  return p;
}
