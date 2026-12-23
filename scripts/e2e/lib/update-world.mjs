// Repo-only: isolated npm worlds for real `ukit update` journeys (own HOME, npm prefix and cache per world, a local
// static registry serving genuine tarballs, real processes, hook payloads replayed through the installed commands).
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const PKG = '@ngockhoale/ukit';
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const sriOf = (buf) => `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;
export const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
export const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
export const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
export const walk = (dir, out = []) => { if (!exists(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(f, out); } else out.push(f); } return out; };
export const META = '.claude/ukit/.ukit/install.json';
export const JOURNAL = '.claude/ukit/.ukit/install.journal.json';

export function mkWorld(base, name) {
  const root = path.join(base, name);
  const w = { name, root, home: path.join(root, 'home'), prefix: path.join(root, 'prefix'), cache: path.join(base, 'npm-cache'), tmp: base, extra: {} };
  for (const d of [w.home, w.prefix, w.cache]) fs.mkdirSync(d, { recursive: true });
  return w;
}
/** A minimal environment: nothing of the developer's HOME, npm configuration or UKit variables reaches the consumer. */
export function envFor(world, extra = {}) {
  return { PATH: `${path.join(world.prefix, 'bin')}${path.delimiter}${process.env.PATH}`, HOME: world.home, USERPROFILE: world.home, CODEX_HOME: path.join(world.home, '.codex'), npm_config_prefix: world.prefix, npm_config_cache: world.cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: world.tmp, UKIT_CODEX_PLUGIN: 'off', ...world.extra, ...extra };
}
export const useRegistry = (world, server) => { world.extra = { 'npm_config_@ngockhoale:registry': `http://127.0.0.1:${server.address().port}/` }; return world; };

export function sh(cmd, args, { cwd, env, input, timeout = 300000 } = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', timeout: timeout, env, maxBuffer: 64 * 1024 * 1024 });
  return { exit: r.status ?? (r.error ? -1 : -2), signal: r.signal ?? null, stdout: r.stdout || '', out: `${r.stdout || ''}${r.stderr || ''}`, ms: Date.now() - t0 };
}
/** Async runner: the registry lives in this process, so a child talking to it must not block the event loop. */
export function shA(cmd, args, { cwd, env, timeout = 480000, detached = false } = {}) {
  const t0 = Date.now(); let c;
  const p = new Promise((resolve) => {
    c = spawn(cmd, args, { cwd, env, detached, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { try { process.kill(detached ? -c.pid : c.pid, 'SIGKILL'); } catch { /* gone */ } }, timeout);
    c.on('close', (code, sig) => { clearTimeout(t); resolve({ exit: code ?? -9, signal: sig, stdout: out, out, ms: Date.now() - t0 }); });
    c.on('error', (e) => { clearTimeout(t); resolve({ exit: -1, signal: null, stdout: out, out: `${out}${e.message}`, ms: Date.now() - t0 }); });
  });
  p.child = c; return p;
}

/** Static registry for one package; any other package is resolved by npm from its default registry. */
export function startRegistry(tarballs, latest) {
  const log = [];
  const meta = tarballs.map((file) => {
    const buf = fs.readFileSync(file);
    const manifest = JSON.parse(spawnSync('tar', ['-xzOf', file, 'package/package.json'], { timeout: 120_000, encoding: 'utf8' }).stdout);
    return { version: manifest.version, buf, manifest, integrity: sriOf(buf), shasum: crypto.createHash('sha1').update(buf).digest('hex') };
  });
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    log.push(`${req.method} ${url}`);
    const base = `http://127.0.0.1:${server.address().port}`;
    const tgz = meta.find((m) => url.endsWith(`ukit-${m.version}.tgz`));
    if (tgz) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(tgz.buf); }
    if (url === `/${PKG}`) {
      const body = { name: PKG, 'dist-tags': { latest }, versions: Object.fromEntries(meta.map((m) => [m.version, { ...m.manifest, dist: { tarball: `${base}/${PKG}/-/ukit-${m.version}.tgz`, integrity: m.integrity, shasum: m.shasum } }])) };
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(body));
    }
    res.writeHead(404); return res.end('{}');
  });
  server.log = log; server.meta = meta;
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

export const globalPkgDir = (world) => path.join(world.prefix, 'lib', 'node_modules', PKG);
export const globalVersion = (world) => readJson(path.join(globalPkgDir(world), 'package.json'))?.version ?? null;
export const projectVersion = (proj) => readJson(path.join(proj, META))?.version ?? null;
export const ukit = (world, proj, args, opts = {}) => sh('ukit', args, { cwd: proj, env: envFor(world, opts.env), timeout: opts.timeout });
/** 4.x has no `--session` flag: a world that starts there names its one CLI session (`world.session`), the default key of both versions. */
export const mission = (world, proj, session, args) => ukit(world, proj, ['mission', ...(world.session ? [] : ['--session', session]), ...args]);
export const planOf = (world, proj, session) => { try { return JSON.parse(mission(world, proj, session, ['plan', 'json']).stdout); } catch { return null; } };

export function mkProject(world, name) {
  const p = path.join(world.root, name); fs.mkdirSync(p, { recursive: true });
  fs.writeFileSync(path.join(p, 'a.js'), 'exports.add = (a, b) => a + b;\n');
  fs.writeFileSync(path.join(p, '.gitignore'), 'node_modules/\n# owner-gitignore-line\nowner-private.log\n');
  for (const a of [['init', '-q'], ['add', '.'], ['commit', '-qm', 'init']]) sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', ...a], { cwd: p, env: envFor(world) });
  return p;
}

/** Replay a host payload (`world.payload`: fields the host sends with every event of the session) through the exact commands the installed .claude/settings.json registers for the event. */
export function hook(world, proj, event, tool, payload) {
  const s = readJson(path.join(proj, '.claude', 'settings.json')); const res = [];
  for (const g of s?.hooks?.[event] || []) {
    if (g.matcher && !new RegExp(`^(?:${g.matcher})$`).test(tool || '')) continue;
    for (const h of g.hooks) {
      const r = sh('sh', ['-c', h.command], { cwd: proj, input: JSON.stringify({ hook_event_name: event, cwd: proj, ...(tool ? { tool_name: tool } : {}), ...(world.payload || {}), ...payload, ...(world.session && payload.session_id !== 'sess-route' ? { session_id: world.session } : {}) }), env: envFor(world, { CLAUDE_PROJECT_DIR: proj }), timeout: 120000 });
      let json = null; for (const l of [r.stdout, ...r.stdout.split('\n')]) { try { json = JSON.parse(l); break; } catch { /* next */ } }
      res.push({ exit: r.exit, out: r.out, decision: json?.decision || json?.hookSpecificOutput?.permissionDecision || null });
    }
  }
  return res;
}
export const prompt = (world, proj, session, text) => hook(world, proj, 'UserPromptSubmit', '', { session_id: session, prompt: text });

/** Every regular file of the project (host-managed state excluded) with its content hash and mtime. */
export function tree(proj, skip = /^(\.git|\.cache|\.ukit\/storage|\.claude\/ukit\/\.ukit)(\/|$)/) {
  const out = {};
  for (const f of walk(proj)) { const r = path.relative(proj, f).split(path.sep).join('/'); if (skip.test(r)) continue; const st = fs.lstatSync(f); out[r] = st.isSymbolicLink() ? { h: `link:${fs.readlinkSync(f)}`, m: 0 } : { h: sha256(fs.readFileSync(f)), m: st.mtimeMs }; }
  return out;
}
export const changedPaths = (a, b, key = 'h') => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k]?.[key] !== b[k]?.[key]).sort();
export const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
export const spawnJob = () => { const c = spawn(process.execPath, ['-e', 'setTimeout(()=>{},3000000)'], { detached: true, stdio: 'ignore' }); c.unref(); return c.pid; };
export const killTree = (pid) => { try { process.kill(-pid, 'SIGKILL'); return true; } catch { return false; } };
