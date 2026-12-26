// b48 lane 5: a real packed UKit (npm pack of this tree) unpacked into an isolated npm-style prefix, plus disposable
// projects installed from it. No registry access: the one runtime dependency is copied from this checkout.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export const write = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };

export function mkBase(name) { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ukit-l5-${name}-`))); }

/** This process's environment without the developer's own host homes, gateway or fault seams. */
export function hostless() {
  const env = { ...process.env, UKIT_CODEX_PLUGIN: 'off' };
  for (const k of Object.keys(env)) if (/^(CODEX_HOME|CLAUDE_CONFIG_DIR|CLAUDE_PROJECT_DIR|ANTHROPIC_.*|UKIT_TEST_FAULT_AT|UKIT_TEST_TMPDIR|UKIT_BATCH_EVENTS|UKIT_UVE_COV_DIR|NODE_COMPILE_CACHE|UKIT_DECISION_.*)$/.test(k)) delete env[k];
  return env;
}

/** Pack this checkout (or take the `given` tarball) and lay it out as `<prefix>/lib/node_modules/@ngockhoale/ukit`. */
export function packPrefix(base, given = null) {
  const packDir = path.join(base, 'pack');
  fs.mkdirSync(packDir);
  const env = { ...hostless(), HOME: path.join(base, 'home'), CODEX_HOME: path.join(base, 'home/.codex'), npm_config_cache: path.join(base, 'npm-cache'), npm_config_update_notifier: 'false' };
  fs.mkdirSync(env.HOME);
  const win = process.platform === 'win32';
  if (given) fs.copyFileSync(given, path.join(packDir, path.basename(given)));
  else {
  const r = spawnSync(win ? 'npm.cmd' : 'npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packDir], { cwd: REPO, env, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, shell: win });
  if (r.status !== 0) throw new Error(`npm pack failed: ${String(r.stderr).slice(-500)}`);
  }
  const tgz = path.join(packDir, fs.readdirSync(packDir).find((n) => n.endsWith('.tgz')));
  const scope = path.join(base, 'prefix', 'lib', 'node_modules', '@ngockhoale');
  fs.mkdirSync(scope, { recursive: true });
  const t = spawnSync('tar', ['-xzf', tgz, '-C', scope], { encoding: 'utf8', timeout: 120_000 });
  if (t.status !== 0) throw new Error(`tar failed: ${t.stderr}`);
  const pkg = path.join(scope, 'ukit');
  fs.renameSync(path.join(scope, 'package'), pkg);
  fs.cpSync(fs.realpathSync(path.join(REPO, 'node_modules', 'yaml')), path.join(pkg, 'node_modules', 'yaml'), { recursive: true });
  return { pkg, tgz, env, version: readJson(path.join(pkg, 'package.json')).version };
}

export const ukit = (prefix, cwd, args, env = {}) => spawnSync(process.execPath, [path.join(prefix.pkg, readJson(path.join(prefix.pkg, 'package.json')).bin.ukit), ...args], { cwd, env: { ...prefix.env, ...env }, encoding: 'utf8', timeout: 180_000, maxBuffer: 32 * 1024 * 1024 });

/** Disposable git project with the given files; `install` runs the packed `ukit install` in it. */
export function project(base, name, files, prefix = null) {
  const root = path.join(base, name);
  fs.mkdirSync(root);
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  spawnSync('git', ['init', '-q'], { cwd: root });
  if (prefix) {
    const r = ukit(prefix, root, ['install']);
    if (r.status !== 0) throw new Error(`ukit install failed: ${r.stdout}\n${r.stderr}`);
  }
  return root;
}
export const linkDeps = (root) => fs.symlinkSync(fs.realpathSync(path.join(REPO, 'node_modules')), path.join(root, 'node_modules'), 'junction');

// Fixture suite whose cases append to ops.log only while a batch executes them (the runner sets UKIT_TEST_TMPDIR for a
// batch process, not while it lists tests), so ops.log counts real executions.
const MARK = "import fs from 'node:fs';import path from 'node:path';\nexport const mark = (n, extra = {}) => { if (process.env.UKIT_TEST_TMPDIR) fs.appendFileSync(path.join(__dirname, '../../ops.log'), JSON.stringify({ n, pid: process.pid, at: Date.now(), ...extra }) + '\\n'); };\n";
export const testFile = (name, { fixture = null, cases = 2, ms = 0, fail = -1, body = '' } = {}) => [
  "import { it, expect } from 'vitest';", "import { mark } from '../log/mark.js';", fixture ? `import '../${fixture}/helpers.js';` : '',
  ...Array.from({ length: cases }, (_, i) => `it('case ${i}', async () => { mark('${name}#${i}'); ${ms ? `await new Promise((r) => setTimeout(r, ${ms}));` : ''} ${i === 0 ? body : ''} expect(1).toBe(${i === fail ? 2 : 1}); mark('${name}#${i}:end'); });`),
].join('\n');
export const suiteFiles = (tests, fixtures = []) => ({
  'package.json': JSON.stringify({ name: 'fx', type: 'module', devDependencies: { vitest: '^2' } }),
  '.gitignore': 'node_modules\nops.log\n.ukit/\n.cache/\n',
  'tests/log/mark.js': MARK,
  ...Object.fromEntries(fixtures.map((f) => [`tests/${f}/helpers.js`, `import { mark } from '../log/mark.js';\nmark('setup:${f}');\n`])),
  ...Object.fromEntries(Object.entries(tests).map(([n, o]) => [`tests/s/${n}.test.js`, testFile(n, o)])),
});
// Without hooks: the installed post-commit hook refreshes the index in the background and could finish in the middle of a case.
export const commitAll = (root) => { spawnSync('git', ['add', '-A'], { cwd: root }); spawnSync('git', ['-c', 'core.hooksPath=no-hooks', '-c', 'user.email=f@example.invalid', '-c', 'user.name=f', 'commit', '-qm', 'c'], { cwd: root }); };

/** Run the project's INSTALLED runner; returns exit code, output, executed operations and the parsed summary. */
export function batches(root, args, env) {
  fs.rmSync(path.join(root, 'ops.log'), { force: true });
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/test-batches.mjs'), ...args], { cwd: root, env, encoding: 'utf8', timeout: 170_000, maxBuffer: 32 * 1024 * 1024 });
  const ops = fs.existsSync(path.join(root, 'ops.log')) ? fs.readFileSync(path.join(root, 'ops.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  let json = null; try { json = JSON.parse(r.stdout); } catch { /* text mode */ }
  return { code: r.status, out: r.stdout, err: r.stderr, ops, json };
}

/** A disposable copy of this checkout with its own history; `prefix` also runs the packed `ukit install` in it. */
export function repoCopy(base, name, prefix = null) {
  const root = path.join(base, name); fs.mkdirSync(root);
  const list = spawnSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout.split('\0').filter((f) => f && f !== 'node_modules' && fs.existsSync(path.join(REPO, f)));
  for (const f of list) { const to = path.join(root, f); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(path.join(REPO, f), to, { verbatimSymlinks: true }); }
  linkDeps(root); spawnSync('git', ['init', '-q'], { cwd: root });
  if (prefix) { const r = ukit(prefix, root, ['install']); if (r.status !== 0) throw new Error(`ukit install failed: ${r.stdout}\n${r.stderr}`); }
  fs.writeFileSync(path.join(root, '.git/info/exclude'), 'node_modules\n'); commitAll(root);
  return root;
}
