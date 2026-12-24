// @test-size large
// Part 2 section 23 on whatever machine runs it: the packed UKit is installed by real npm into an isolated prefix (from a
// registry inside this process), set up in a product whose folder has spaces and Vietnamese letters, and driven only through
// the installed files. No step is skipped on Windows; a platform is proven only by a run of this file ON that platform.
//   UKIT_L2_RECORD=<file.json> npx vitest run tests/trace/b48/l2-platform.test.js   writes what was observed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nativePlatformKey } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { REPO } from './l2-project.mjs';

const win = process.platform === 'win32';
const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await new Promise((r) => setTimeout(r, 100)); } return Boolean(fn()); };
const T = (from, name, body) => `import { it, expect } from 'vitest';\nimport { ${name} } from '${from}';\nit('${name}', () => { ${body} });\n`;
const COMPILERS = ['cc', 'gcc', 'g++', 'c++', 'clang', 'clang++', 'cl', 'make', 'cmake', 'cargo', 'rustc', 'rustup', 'zig', 'node-gyp'];
const LONG = `src/${Array.from({ length: 6 }, (_, i) => `mot-thu-muc-rat-dai-de-kiem-tra-duong-dan-${i}`).join('/')}/rate.js`;
const FILES = {
  'package.json': '{"name":"cham-cong","version":"1.0.0","type":"module","scripts":{"test":"vitest run"}}\n', '.gitignore': 'node_modules\n.cache\n.ukit\n',
  'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'], cache: false, testTimeout: 120000 } };\n",
  'src/manday.js': 'export const manday = (h) => h / 8;\n', 'src/chấm công/giờ.js': 'export const gio = (d) => d * 8;\n', 'src/two words/tax rate.js': 'export const tax = (n) => n * 0.1;\n', [LONG]: 'export const rate = 3;\n',
  'tests/manday.test.js': T('../src/manday.js', 'manday', 'expect(manday(12)).toBe(1.5);'),
  'tests/chấm công/giờ.test.js': T('../../src/chấm công/giờ.js', 'gio', 'expect(gio(2)).toBe(16);'),
  'tests/two words/tax rate.test.js': T('../../src/two words/tax rate.js', 'tax', 'expect(tax(10)).toBe(1);'),
  'tests/long.test.js': T(`../${LONG}`, 'rate', 'expect(rate).toBe(3);'),
};
const TESTS = Object.keys(FILES).filter((f) => f.startsWith('tests/')).sort();

describe('UVE part 2: the installed engine on this platform', () => {
  let dir; let root; let env; let traps; let server; let cli; const seen = { platform: nativePlatformKey(), node: process.version, os: `${os.type()} ${os.release()}`, steps: {} };
  const start = (cmd, args, opt = {}) => spawn(cmd, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], shell: false, ...opt });
  const run = (cmd, args, opt) => new Promise((ok) => { const c = start(cmd, args, opt); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (status) => ok({ status, out, err })); });
  const npm = (line, cwd) => run(`npm ${line}`, [], { cwd, shell: true }); // npm is a .cmd on Windows
  const engine = async (...a) => { const r = await run(process.execPath, [cli, ...a, '--json']); return { ...r, json: (() => { try { return JSON.parse(r.out); } catch { return null; } })() }; };
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  const git = (...a) => execFileSync('git', ['-c', 'core.longpaths=true', '-c', 'core.autocrlf=false', ...a], { cwd: root, env, stdio: 'pipe', encoding: 'utf8' });
  const need = (plan) => Object.keys(plan.files).filter((f) => plan.files[f].status === 'required').sort();
  const step = (name, value) => { seen.steps[name] = value; };

  beforeAll(async () => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'l2 nền tảng ')));
    root = path.join(dir, 'dự án chấm công'); fs.mkdirSync(root); fs.mkdirSync(path.join(dir, 'home')); fs.mkdirSync(path.join(dir, 'box'));
    fs.cpSync(path.join(REPO, 'node_modules/yaml'), path.join(dir, 'box/package'), { recursive: true, dereference: true, filter: () => true }); // with a filter Node copies in JavaScript; its native copy loses non-ASCII folders on Windows
    execFileSync('tar', ['-czf', 'yaml.tgz', 'package'], { cwd: path.join(dir, 'box'), stdio: 'pipe' });
    const yaml = fs.readFileSync(path.join(dir, 'box/yaml.tgz')); const y = JSON.parse(fs.readFileSync(path.join(dir, 'box/package/package.json'), 'utf8'));
    server = http.createServer((q, s) => {
      if (q.url.endsWith('.tgz')) { s.end(yaml); return; }
      s.setHeader('content-type', 'application/json'); if (!q.url.startsWith('/yaml')) { s.statusCode = 404; s.end('{}'); return; }
      s.end(JSON.stringify({ name: 'yaml', 'dist-tags': { latest: y.version }, versions: { [y.version]: { name: 'yaml', version: y.version, dist: { tarball: `http://127.0.0.1:${server.address().port}/-/yaml.tgz` } } } }));
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const HOME = path.join(dir, 'home'); const prefix = path.join(dir, 'prefix');
    const drop = /^(npm_config_|UKIT_|VITEST|NODE_ENV$)/i; const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !drop.test(k)));
    const PATH = Object.keys(clean).find((k) => k.toUpperCase() === 'PATH');
    fs.writeFileSync(path.join(dir, 'npmrc'), '');
    env = { ...clean, [PATH]: `${win ? prefix : path.join(prefix, 'bin')}${path.delimiter}${clean[PATH]}`, HOME, USERPROFILE: HOME, CODEX_HOME: path.join(HOME, '.codex'), npm_config_prefix: prefix, npm_config_cache: path.join(dir, 'cache'), npm_config_userconfig: path.join(dir, 'npmrc'), npm_config_registry: `http://127.0.0.1:${server.address().port}/`, npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false', UKIT_UVE_MAX_SLOTS: '1', UKIT_UVE_SLOTS_DIR: path.join(dir, 'slots') };
    const packed = await run('npm pack --ignore-scripts --silent', [], { cwd: REPO, shell: true, env: { ...env, npm_config_pack_destination: dir } }); if (packed.status !== 0) throw new Error(packed.err);
    fs.renameSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('ngockhoale-ukit-'))), path.join(dir, 'ukit.tgz'));
    // No compiler for this consumer: every compiler command it could find first fails and leaves its name in the log.
    traps = path.join(dir, 'no-compiler'); fs.mkdirSync(traps); const log = path.join(dir, 'compiler-calls.txt'); fs.writeFileSync(log, '');
    for (const c of COMPILERS) fs.writeFileSync(path.join(traps, win ? `${c}.cmd` : c), win ? `@echo ${c}>>"${log}"\r\n@exit /b 127\r\n` : `#!/bin/sh\necho ${c} >> "${log}"\nexit 127\n`, { mode: 0o755 });
    env[PATH] = `${traps}${path.delimiter}${env[PATH]}`; const probe = await run(`${COMPILERS[0]} --version`, [], { shell: true }); step('compiler', { status: probe.status, calls: fs.readFileSync(log, 'utf8').trim() }); fs.writeFileSync(log, '');
    step('install', await npm('install -g ./ukit.tgz', dir));
    for (const [rel, text] of Object.entries(FILES)) write(rel, text);
    fs.mkdirSync(path.join(root, 'node_modules'));
    for (const n of fs.readdirSync(path.join(REPO, 'node_modules'))) { const at = path.join(REPO, 'node_modules', n); if (!['.vite', '.cache', 'left-lib'].includes(n) && fs.statSync(at).isDirectory()) fs.symlinkSync(fs.realpathSync(at), path.join(root, 'node_modules', n), win ? 'junction' : undefined); }
    git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x');
    step('version', await run('ukit --version', [], { shell: true })); step('setup', await run('ukit install', [], { shell: true }));
    step('compilerCalls', fs.readFileSync(log, 'utf8').trim());
    cli = path.join(root, '.claude/ukit/index/test-batches.mjs');
    git('add', '-A'); git('commit', '-qm', 'base');
  }, 400_000);
  afterAll(async () => {
    if (process.env.UKIT_L2_RECORD) fs.writeFileSync(process.env.UKIT_L2_RECORD, `${JSON.stringify({ kind: 'uve-platform-run', schema: 1, date: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim(), command: 'UKIT_L2_RECORD=<file> npx vitest run tests/trace/b48/l2-platform.test.js', package: pkg.version, ...seen }, null, 1).replaceAll(JSON.stringify(dir).slice(1, -1), '<dir>')}\n`);
    await new Promise((ok) => (server ? server.close(ok) : ok())); if (dir) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }, 60_000);

  it('UVE-P2:L497 npm installs the package and its command answers with the packed version', () => {
    expect(seen.steps.install.status, seen.steps.install.err).toBe(0);
    expect(seen.steps.version.out.trim()).toContain(pkg.version); expect(seen.steps.setup.status, seen.steps.setup.err).toBe(0);
  });
  it('UVE-P2:L498 UVE-P2:L499 the binary for this platform is the one the package promises, and it starts', async () => {
    const at = path.join(root, '.claude/ukit/native'); const file = path.join(at, win ? 'ukit-native.exe' : 'ukit-native');
    expect(sha(file)).toBe(JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds/manifest.json'), 'utf8')).targets[prebuildKeyFor()].sha256); // the Linux files are named by their C library too
    const r = await run(process.execPath, ['--input-type=module', '-e', "const m = await import('./.claude/ukit/index/lib/native.mjs'); const b = m.resolveNativeBackend(); const h = await m.runNativeOp('handshake', {}); console.log(JSON.stringify({ file: b.bin, source: b.source, version: b.version, ok: h.ok, protocols: h.value?.protocols }));"]);
    const hs = JSON.parse(r.out); step('handshake', { ok: hs.ok, version: hs.version, protocols: hs.protocols });
    expect(hs).toMatchObject({ ok: true, source: 'installed', version: pkg.version }); expect(hs.protocols).toContain(2); expect(fs.realpathSync.native(hs.file)).toBe(fs.realpathSync.native(file));
  });
  it('V5-11:127 V5-11:322 a clean consumer without a compiler installs the candidate and gets the binary of its own platform', () => {
    expect(seen.steps.compiler.status).not.toBe(0); expect(seen.steps.compiler.calls).toBe(COMPILERS[0]); // the consumer really finds no working compiler
    expect(seen.steps.install.status).toBe(0); expect(seen.steps.setup.status).toBe(0); expect(seen.steps.compilerCalls).toBe('');
    expect(fs.existsSync(path.join(root, '.claude/ukit/native', win ? 'ukit-native.exe' : 'ukit-native'))).toBe(true);
  });
  it('UVE-P2:L500 UVE-P2:L505 UVE-P2:L506 UVE-P2:L507 UVE-P2:L508 every test is found and executed under its own name: Vietnamese, spaced and over-long paths too', async () => {
    expect(path.join(root, LONG).length).toBeGreaterThan(300);
    const p = await engine('plan', '--changed'); expect(Object.keys(p.json?.plan?.files ?? {}).map((f) => f.normalize('NFC')).sort(), p.err).toEqual(TESTS);
    const r = await engine('run', '--changed'); step('run', { verdict: r.json?.verdict, passed: r.json?.counts?.passed });
    expect(r.json, r.err).toMatchObject({ verdict: 'PASS', counts: { passed: TESTS.length } });
  }, 200_000);
  it('UVE-P2:L501 UVE-P2:L505 UVE-P2:L506 UVE-P2:L507 UVE-P2:L508 UVE-P2:L510 a later process finds the stored results and asks only for the test of the edited file', async () => {
    expect(need((await engine('plan', '--changed')).json.plan)).toEqual([]);
    const picked = {};
    for (const [src, test] of [['src/manday.js', TESTS.find((f) => f.endsWith('manday.test.js'))], ['src/chấm công/giờ.js', 'tests/chấm công/giờ.test.js'], ['src/two words/tax rate.js', 'tests/two words/tax rate.test.js'], [LONG, 'tests/long.test.js']]) {
      write(src, `${FILES[src]}// changed\n`); picked[test] = need((await engine('plan', '--changed')).json.plan).map((f) => f.normalize('NFC')); write(src, FILES[src]);
    }
    step('selection', picked); for (const [test, got] of Object.entries(picked)) expect(got).toEqual([test]);
  }, 200_000);
  it('UVE-P2:L502 two runs at once take turns through the lock and both pass', async () => {
    write('tests/turn.test.js', "import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nit('turn', async () => { fs.appendFileSync('.cache/turns', 'start '); for (let i = 0; i < 8; i += 1) await new Promise((r) => setTimeout(r, 200)); fs.appendFileSync('.cache/turns', 'end '); expect(1).toBe(1); });\n");
    const both = await Promise.all([engine('run'), engine('run')]); const turns = fs.readFileSync(path.join(root, '.cache/turns'), 'utf8').trim(); step('lock', turns);
    fs.rmSync(path.join(root, 'tests/turn.test.js'));
    expect(both.map((r) => r.json?.verdict), both.map((r) => r.err + r.out.slice(0, 3000)).join('\n')).toEqual(['PASS', 'PASS']); expect(turns).toBe('start end start end');
  }, 200_000);
  it('UVE-P2:L503 a comparison runs in its own snapshot and leaves the working tree as it was', async () => {
    write('src/manday.js', `${FILES['src/manday.js']}// my unsaved work\n`); const before = git('status', '--porcelain', '-uall');
    const r = await engine('uve', 'shadow', '--limit', '2'); step('snapshot', r.json?.stats ?? null);
    expect(r.json?.stats, r.err + r.out).toBeTruthy(); expect(r.json.stats.comparisons).toBeGreaterThan(0); expect(git('status', '--porcelain', '-uall')).toBe(before);
    expect(git('worktree', 'list').trim().split('\n')).toHaveLength(1); write('src/manday.js', FILES['src/manday.js']);
  }, 300_000);
  const HELD = (wait) => `import { it, expect } from 'vitest';\nimport fs from 'node:fs';\nimport { spawn } from 'node:child_process';\nit('leaves a helper', async () => { const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }); c.unref(); fs.writeFileSync('.cache/pids', c.pid + ' ' + process.pid); await new Promise((r) => setTimeout(r, ${wait})); expect(1).toBe(1); });\n`;
  const pids = () => { try { return fs.readFileSync(path.join(root, '.cache/pids'), 'utf8').split(' ').map(Number); } catch { return []; } };
  const left = async () => { await until(() => !pids().some(alive), 10_000); const l = pids().filter(alive); for (const x of l) process.kill(x, 'SIGKILL'); fs.rmSync(path.join(root, '.cache/pids'), { force: true }); return l; };
  it('UVE-P2:L504 a helper process a test left running is gone after the run', async () => {
    write('tests/held.test.js', HELD(0)); const r = await engine('run'); expect(r.json?.verdict, r.err).toBe('PASS'); expect(pids()).toHaveLength(2);
    const l = await left(); step('cleanup', l.length); expect(l).toEqual([]);
  }, 200_000);
  it('UVE-P2:L509 a cancelled run ends with its worker, its helper and its slot', async () => {
    write('tests/held.test.js', HELD(100_000)); const c = start(process.execPath, [cli, 'run', '--json'], { stdio: 'ignore' }); const ended = new Promise((ok) => c.once('exit', ok));
    expect(await until(() => pids().length === 2, 60_000)).toBe(true); expect(pids().every(alive)).toBe(true);
    c.kill('SIGTERM'); await ended; const l = await left(); step('cancel', l.length); fs.rmSync(path.join(root, 'tests/held.test.js'));
    expect(l).toEqual([]); expect((await engine('run')).json?.verdict).toBe('PASS'); // the slot is free again
  }, 200_000);
  it('UVE-P2:L511 installing over an older setup replaces the engine, keeps the owner\'s text and settings, and the suite still runs', async () => {
    const mine = '\n<!-- ghi chú của chủ dự án -->\n'; const own = path.join(root, 'PROJECT_IMPORTANT.md'); fs.appendFileSync(own, mine);
    write('.ukit/storage/test-batches.json', '{"batchFiles":2}\n'); const state = path.join(root, '.ukit/storage/cli.json'); const old = JSON.parse(fs.readFileSync(state, 'utf8')); fs.writeFileSync(state, JSON.stringify({ ...old, version: '5.0.0' }));
    const uve = path.join(root, '.claude/ukit/index/uve.mjs'); fs.writeFileSync(uve, '// engine of an older version\n');
    const r = await run('ukit install', [], { shell: true }); step('upgrade', r.status); expect(r.status, r.err).toBe(0);
    expect(sha(uve)).toBe(sha(path.join(REPO, 'template_project/.claude/ukit/index/uve.mjs'))); expect(JSON.parse(fs.readFileSync(state, 'utf8')).version).toBe(pkg.version);
    expect(fs.readFileSync(own, 'utf8')).toContain(mine.trim()); expect(fs.readFileSync(path.join(root, '.ukit/storage/test-batches.json'), 'utf8')).toBe('{"batchFiles":2}\n');
    expect((await engine('run')).json).toMatchObject({ verdict: 'PASS', counts: { passed: TESTS.length } });
  }, 300_000);
});
