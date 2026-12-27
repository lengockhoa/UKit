#!/usr/bin/env node
// Opt-in E2E: upgrade from a REAL published v3 through the OLD CLI's `ukit update`.
//
// Mechanism: v3's updater runs `npm install -g @ngockhoale/ukit` (src/core/update.js) and has no
// override, but it spawns npm with the inherited environment. So we set
// `npm_config_@ngockhoale:registry` to a tiny local static registry that serves ONLY the packed
// candidate tarball for @ngockhoale/ukit (other packages, e.g. `yaml`, still come from npmjs via
// the default registry). Isolated HOME, npm prefix and cache: nothing touches the real ~/.ukit
// or global npm. Network use: npm registry reads only.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = '@ngockhoale/ukit';

// Windows: npm is npm.cmd, which Node only spawns through a shell (args here are fixed, no user input).
const winShell = (cmd) => (process.platform === 'win32' && cmd === 'npm' ? { shell: true } : {});

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 600000, ...winShell(cmd), ...opts });
  return { status: r.status, stdout: r.stdout || '', out: `${r.stdout || ''}${r.stderr || ''}`, error: r.error };
}

// Async runner: the local registry lives in THIS process, so any child that talks to it must be
// spawned without blocking the event loop (spawnSync would deadlock the registry).
function runAsync(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const c = spawn(cmd, args, { ...winShell(cmd), ...opts });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => c.kill('SIGKILL'), 600000);
    c.on('close', (status) => { clearTimeout(t); resolve({ status, stdout: out, out }); });
    c.on('error', (error) => { clearTimeout(t); resolve({ status: null, stdout: out, out: `${out}${error.message}` }); });
  });
}

function latestV3() {
  const r = run('npm', ['view', PKG, 'versions', '--json']);
  const all = JSON.parse(r.stdout.slice(r.stdout.indexOf('[')));
  const p = (s) => s.split('.').map(Number);
  const v3 = all.filter((v) => /^3\.\d+\.\d+$/.test(v)).sort((a, b) => p(a)[1] - p(b)[1] || p(a)[2] - p(b)[2]);
  if (!v3.length) throw new Error('no published 3.x found');
  return v3.at(-1);
}

export function startRegistry(tarball, version, manifest) {
  const buf = fs.readFileSync(tarball);
  const integrity = `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (url.endsWith('.tgz')) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(buf); }
    if (url === `/${PKG}`) {
      const base = `http://127.0.0.1:${server.address().port}`;
      const body = { name: PKG, 'dist-tags': { latest: version }, versions: { [version]: { ...manifest, dist: { tarball: `${base}/${PKG}/-/ukit-${version}.tgz`, integrity } } } };
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(body));
    }
    res.writeHead(404);
    res.end('{}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function readJson(p) { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } }
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, base, out); else out.push(path.relative(base, f));
  }
  return out;
}
function hashTree(dir) {
  const o = {};
  for (const f of walk(dir)) {
    const full = path.join(dir, f);
    const st = fs.lstatSync(full);
    o[f] = st.isSymbolicLink() ? `link:${fs.readlinkSync(full)}` : st.isFile() ? crypto.createHash('sha1').update(fs.readFileSync(full)).digest('hex') : 'other';
  }
  return o;
}
function projectVersion(proj) {
  for (const p of [path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), path.join(proj, '.ukit', 'install.json'), path.join(proj, '.claude', 'ukit', 'install.json'), path.join(proj, '.ukit', 'storage', 'install.json')]) {
    const j = readJson(p);
    if (j?.version || j?.ukitVersion) return j.version || j.ukitVersion;
  }
  return null;
}

export async function runRealV3Upgrade({ log = console.log, keep = false } = {}) {
  const checks = [];
  const check = (name, ok, detail = '') => { checks.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` -- ${detail}` : ''}`); };
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v3up-'));
  const home = path.join(root, 'home'); const prefix = path.join(root, 'prefix'); const cache = path.join(root, 'cache');
  const proj = path.join(root, 'project'); const pack = path.join(root, 'pack');
  for (const d of [home, prefix, cache, proj, pack]) fs.mkdirSync(d, { recursive: true });
  const realHome = os.homedir();
  const snapshotReal = () => ['.ukit', '.claude'].map((d) => { try { return fs.statSync(path.join(realHome, d)).mtimeMs; } catch { return null; } });
  const realBefore = snapshotReal();
  const baseEnv = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_prefix: prefix, npm_config_cache: cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  for (const k of Object.keys(baseEnv)) if (/^npm_config_.*registry$/i.test(k)) delete baseEnv[k];
  const binDir = process.platform === 'win32' ? prefix : path.join(prefix, 'bin');
  const ukit = path.join(globalRootOf(prefix), PKG, 'bin', 'ukit');
  const installedVersion = () => readJson(path.join(globalRootOf(prefix), PKG, 'package.json'))?.version;
  let server;
  let predecessor = null;
  let candidateVersion = null;
  try {
    const v3 = latestV3();
    predecessor = v3;
    log(`latest published 3.x: ${v3}`);
    const i3 = run('npm', ['install', '-g', `${PKG}@${v3}`], { env: baseEnv });
    check('install real v3 globally (isolated prefix)', i3.status === 0 && installedVersion() === v3, i3.status === 0 ? '' : i3.out.slice(-300));

    const sub = { cwd: proj, env: { ...baseEnv, PATH: `${binDir}${path.delimiter}${process.env.PATH}` } };
    run('git', ['init', '-q'], sub);
    const inst = run(process.execPath, [ukit, 'install'], sub);
    check('old v3 `ukit install` succeeds', inst.status === 0, inst.status === 0 ? '' : inst.out.slice(-400));
    check('v3 ukit --version', run(process.execPath, [ukit, '--version'], sub).out.trim().endsWith(v3));

    const claudeMd = path.join(proj, 'CLAUDE.md');
    const marker = 'OWNER-CUSTOM-SECTION-12345';
    fs.appendFileSync(claudeMd, `\n## Owner Notes\n${marker}\n`);
    const skillDir = path.join(proj, '.claude', 'skills', 'owner-custom-skill');
    fs.mkdirSync(skillDir, { recursive: true });
    const skillBody = '---\nname: owner-custom-skill\ndescription: owner\n---\nmine\n';
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), skillBody);
    const cfgPath = path.join(proj, '.ukit', 'storage', 'config.json');
    check('v3 wrote .ukit/storage/config.json', fs.existsSync(cfgPath));
    const cfg = readJson(cfgPath) || {};
    cfg.ownerToggle = { enabled: true, note: 'owner-set' };
    fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const v3Files = walk(proj);

    const pk = run('npm', ['pack', '--pack-destination', pack, '--json'], { cwd: REPO, env: { ...process.env, npm_config_cache: cache } });
    const meta = JSON.parse(pk.stdout.slice(pk.stdout.indexOf('[')))[0];
    const manifest = readJson(path.join(REPO, 'package.json'));
    candidateVersion = manifest.version;
    server = await startRegistry(path.join(pack, meta.filename), manifest.version, manifest);
    const regUrl = `http://127.0.0.1:${server.address().port}/`;
    log(`candidate ${manifest.version} served at ${regUrl} via npm_config_@ngockhoale:registry`);
    const upEnv = { ...sub.env, 'npm_config_@ngockhoale:registry': regUrl };

    const up = await runAsync(process.execPath, [ukit, 'update'], { ...sub, env: upEnv });
    log(up.out.split('\n').slice(-25).join('\n'));
    check('old v3 `ukit update` exits 0', up.status === 0);
    check('global package is candidate', installedVersion() === manifest.version, String(installedVersion()));
    check('project install.json version is candidate', projectVersion(proj) === manifest.version, String(projectVersion(proj)));
    // root CLAUDE.md is `managed_template` (section merge): an owner-added section survives in place,
    // and the replaced v3 file is also kept in a backup.
    const backupDir = path.join(proj, '.claude', 'ukit', '.ukit', 'backups');
    const backups = fs.existsSync(backupDir) ? fs.readdirSync(backupDir).filter((f) => f.startsWith('CLAUDE.md.')) : [];
    check('CLAUDE.md owner section recoverable from backup', backups.some((f) => fs.readFileSync(path.join(backupDir, f), 'utf8').includes(marker)), backups.join(','));
    check('CLAUDE.md owner section retained in place', fs.readFileSync(claudeMd, 'utf8').includes(marker));
    check('custom skill preserved byte-identical', fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8') === skillBody);
    check('config toggle preserved', readJson(cfgPath)?.ownerToggle?.note === 'owner-set');
    const after = new Set(walk(proj));
    const pruned = v3Files.filter((f) => !after.has(f));
    log(`v3 files no longer present after update: ${pruned.length}${pruned.length ? ` (e.g. ${pruned.slice(0, 6).join(', ')})` : ''}`);
    const stop = JSON.stringify(readJson(path.join(proj, '.claude', 'settings.json'))?.hooks?.Stop ?? []);
    // 5.2.44 (owner: V3.9 behaviour restored): the Stop completion gate is registered again; only the
    // retired v3 task-watchdog Stop entry must be gone, and the gate must appear exactly once.
    check('no legacy ukit Stop hook left in settings', !stop.includes('task-watchdog'), stop.slice(0, 200));
    check('restored Stop completion gate registered once', (stop.match(/completion-gate\.sh/g) || []).length === 1, stop.slice(0, 200));

    const doc = await runAsync(process.execPath, [ukit, 'doctor'], { cwd: proj, env: upEnv });
    log(doc.status === 0 ? doc.out.split('\n').slice(-15).join('\n') : doc.out.split('\n').filter((l) => /✗|FAIL|Some checks/.test(l)).join('\n'));
    check('ukit doctor clean (exit 0)', doc.status === 0);

    const snap1 = hashTree(proj);
    const stateBefore = { install: fs.readFileSync(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'), cli: fs.readFileSync(path.join(proj, '.ukit', 'storage', 'cli.json'), 'utf8') };
    const up2 = await runAsync(process.execPath, [ukit, 'update'], { ...sub, env: upEnv });
    check('second update exits 0', up2.status === 0, up2.status === 0 ? '' : up2.out.slice(-300));
    const snap2 = hashTree(proj);
    // install.json / cli.json carry run timestamps; compare them with ISO timestamps and epoch-ms
    // numbers masked, so only a real content change (hashes, file list, version) counts. The record of which
    // run wrote the file (id, install or update, process numbers) differs by design.
    const mask = (s) => s.replace(/"id": "(?:install|update)-[\w-]+"/g, '"id": "RUN"').replace(/"kind": "(?:install|update)"/g, '"kind": "RUN"').replace(/"(controllerPid|pid)": \d+/g, '"$1": N').replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, 'T').replace(/\b1[67]\d{11}\b/g, 'N').replace(/"(create|update|unchanged|skip)": \d+/g, '"$1": N');
    const stateAfter = { install: fs.readFileSync(path.join(proj, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'), cli: fs.readFileSync(path.join(proj, '.ukit', 'storage', 'cli.json'), 'utf8') };
    const diffLines = (a, b) => { const x = mask(a).split('\n'); const y = mask(b).split('\n'); const d = []; for (let k = 0; k < Math.max(x.length, y.length); k++) if (x[k] !== y[k]) d.push(`${k}: ${(x[k] ?? '').trim().slice(0, 80)} => ${(y[k] ?? '').trim().slice(0, 80)}`); return d.slice(0, 4).join(' | '); };
    const sd = [diffLines(stateBefore.install, stateAfter.install), diffLines(stateBefore.cli, stateAfter.cli)].filter(Boolean).join(' || ');
    const sum = JSON.parse(stateAfter.install).summary ?? {};
    check('second update summary is a no-op (create=0, update=0)', sum.create === 0 && sum.update === 0, JSON.stringify(sum));
    check('install.json / cli.json stable modulo timestamps', sd === '', sd);
    const volatile = /(^|[\\/])((\.claude[\\/]ukit[\\/]\.ukit[\\/](install\.json|update\.created\.json|update-snapshots|backups))|(\.ukit[\\/](storage[\\/](cli\.json|cache|journal|logs|runtime)|update-snapshots))|\.cache)([\\/]|$)/;
    const changed = Object.keys({ ...snap1, ...snap2 }).filter((f) => snap1[f] !== snap2[f] && !volatile.test(f));
    check('second update idempotent (no managed-file changes)', changed.length === 0, changed.slice(0, 8).join(', '));

    check('real HOME untouched', JSON.stringify(snapshotReal()) === JSON.stringify(realBefore));
  } finally {
    server?.close();
    if (keep) log(`kept ${root}`); else fs.rmSync(root, { recursive: true, force: true });
  }
  return { ok: checks.every((c) => c.ok), checks, predecessor, candidate: candidateVersion };
}

function globalRootOf(prefix) {
  return process.platform === 'win32' ? path.join(prefix, 'node_modules') : path.join(prefix, 'lib', 'node_modules');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = await runRealV3Upgrade({ keep: process.argv.includes('--keep') });
  console.log(r.ok ? 'REAL V3 UPGRADE: PASS' : 'REAL V3 UPGRADE: FAIL');
  // Evidence file the staged release report reads: names the predecessor and candidate this run actually updated between.
  const ei = process.argv.indexOf('--evidence');
  if (ei > 0 && process.argv[ei + 1]) {
    fs.mkdirSync(path.dirname(process.argv[ei + 1]), { recursive: true });
    let candidateFingerprint = null;
    try { candidateFingerprint = (await import('../release/candidate-state.mjs')).candidateFingerprint(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')); } catch { /* not a git checkout */ }
    fs.writeFileSync(process.argv[ei + 1], `${JSON.stringify({ schema: 'ukit-upgrade-evidence/1', ok: r.ok, predecessor: r.predecessor, candidate: r.candidate, candidateFingerprint, via: 'ukit update', finishedAt: new Date().toISOString() }, null, 2)}\n`);
  }
  process.exit(r.ok ? 0 : 1);
}
