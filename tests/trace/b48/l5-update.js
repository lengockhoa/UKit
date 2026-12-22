// b48 lane 5: the ordinary `ukit update` route, offline. A local npm registry (this process) serves the packed candidate
// and an older UKit: the same package at an older version that still ships files the candidate retired (two Skills and one
// hook wrapper, all on the product's own retirement lists) and an older body of one live Skill. The older global CLI is
// installed with a real `npm install -g` into an isolated prefix/HOME, and its own `ukit update` pulls the candidate.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { hostless, packPrefix, readJson, write } from './l5-installed.js';

export const PKG = '@ngockhoale/ukit';
export const OLD = '4.90.0';
const WIN = process.platform === 'win32';
export const RETIRED = '.claude/skills/root-cause-tracing/SKILL.md';
export const RETIRED_EDITED = '.claude/skills/testing-anti-patterns/SKILL.md';
export const RETIRED_HOOK = '.claude/hooks/pre-edit-backup.sh';
export const LIVE_CHANGED = '.claude/skills/next-step/SKILL.md';
export const LEDGER = '.claude/ukit/.ukit/install.json';
export const JOURNAL = '.claude/ukit/.ukit/install.journal.json';
const OLD_LINE = '\nolder shipped guidance line\n';

const sri = (buf) => `sha512-${crypto.createHash('sha512').update(buf).digest('base64')}`;
const tar = (args) => { const t = spawnSync('tar', args, { encoding: 'utf8', timeout: 120_000, env: { ...process.env, COPYFILE_DISABLE: '1' } }); if (t.status !== 0) throw new Error(`tar failed: ${t.stderr}`); };
const manifestItem = (id, type, rel) => `\n  - id: ${id}\n    type: ${type}\n    sourceTemplate: ${rel}\n    targetPath: ${rel}\n    requires: []\n    mergeStrategy: overwrite_with_backup\n    variables: []\n    enabledByDefault: true\n    packs:\n      - core\n`;

/** Re-pack `pkg` under `version`, after `edit(dir)` changed the copy. */
export function repack(base, pkg, version, edit = () => {}) {
  const root = path.join(base, `repack-${version}`);
  const dir = path.join(root, 'package');
  fs.cpSync(pkg, dir, { recursive: true, filter: (f) => f !== path.join(pkg, 'node_modules') });
  const meta = readJson(path.join(dir, 'package.json'));
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...meta, version }, null, 2));
  edit(dir);
  const tgz = path.join(root, `ukit-${version}.tgz`);
  tar(['-czf', tgz, '-C', root, 'package']);
  return tgz;
}

/** `extra(dir)` adds what a test needs the older version to have shipped as well. */
export function olderPackage(base, pkg, extra = () => {}) {
  return repack(base, pkg, OLD, (dir) => {
    const t = (rel) => path.join(dir, 'template_project', rel);
    write(t('.'), RETIRED, '---\nname: root-cause-tracing\ndescription: older skill\n---\nTrace the cause.\n');
    write(t('.'), RETIRED_EDITED, '---\nname: testing-anti-patterns\ndescription: older skill\n---\nAvoid these.\n');
    write(t('.'), RETIRED_HOOK, '#!/bin/sh\nexit 0\n');
    fs.appendFileSync(t(LIVE_CHANGED), OLD_LINE);
    const m = path.join(dir, 'manifests/platform.full.yaml');
    const text = fs.readFileSync(m, 'utf8');
    fs.writeFileSync(m, text.replace(/\nitems:\n/, `\nitems:${manifestItem('old-rct', 'skill', RETIRED)}${manifestItem('old-tap', 'skill', RETIRED_EDITED)}${manifestItem('old-peb', 'hook', RETIRED_HOOK)}\n`));
    extra(dir);
  });
}

/** `published` maps package name -> [{ version, tgz }]; the last entry is dist-tag latest. `tamper(name, version)` may replace the advertised integrity. */
export async function startRegistry() {
  const published = {}; const log = [];
  const reg = { published, log, tamper: null, onTarball: null };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]).slice(1);
    log.push(url);
    const origin = `http://127.0.0.1:${server.address().port}`;
    for (const [name, versions] of Object.entries(published)) {
      const hit = versions.find((v) => url === `${name}/-/${v.version}.tgz`);
      if (hit) { reg.onTarball?.(name, hit.version); res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(fs.readFileSync(hit.tgz)); }
      if (url === name) {
        const body = { name, 'dist-tags': { latest: versions.at(-1).version }, versions: {} };
        for (const v of versions) {
          const buf = fs.readFileSync(v.tgz);
          body.versions[v.version] = { ...v.manifest, name, version: v.version, dist: { tarball: `${origin}/${name}/-/${v.version}.tgz`, integrity: reg.tamper?.(name, v.version, log) ?? sri(buf), shasum: crypto.createHash('sha1').update(buf).digest('hex') } };
        }
        res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(body));
      }
    }
    res.writeHead(404); return res.end('{}');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  reg.url = `http://127.0.0.1:${server.address().port}/`;
  reg.close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return reg;
}

/** The registry runs in this process, so every child that may reach it is awaited, never spawned synchronously. */
export const run = (cmd, args, { cwd, env, timeout = 240_000 }) => new Promise((resolve) => {
  const c = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], shell: WIN && cmd.endsWith('.cmd') });
  let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  const t = setTimeout(() => c.kill('SIGKILL'), timeout);
  c.on('close', (code) => { clearTimeout(t); resolve({ code, out }); });
  c.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out: out + e.message }); });
});

/** Packed candidate + older package + registry. */
export async function updateLab(base, { older } = {}) {
  const cand = packPrefix(base);
  const reg = await startRegistry();
  const yamlDir = path.join(cand.pkg, 'node_modules/yaml');
  const yroot = path.join(base, 'yaml'); fs.mkdirSync(yroot);
  fs.cpSync(yamlDir, path.join(yroot, 'package'), { recursive: true });
  const ytgz = path.join(yroot, 'yaml.tgz');
  tar(['-czf', ytgz, '-C', yroot, 'package']);
  reg.published.yaml = [{ version: readJson(path.join(yamlDir, 'package.json')).version, tgz: ytgz, manifest: { bin: readJson(path.join(yamlDir, 'package.json')).bin } }];
  const manifest = (({ dependencies, bin, engines }) => ({ dependencies, bin, engines }))(readJson(path.join(cand.pkg, 'package.json')));
  const old = { version: OLD, tgz: olderPackage(base, cand.pkg, older), manifest };
  const next = { version: cand.version, tgz: cand.tgz, manifest };
  return { base, cand, reg, old, next, manifest };
}

/** An isolated machine: own HOME, npm prefix and cache; the older UKit is installed globally through npm. */
export async function world(lab, name, { version = OLD } = {}) {
  const root = path.join(lab.base, name);
  const w = { root, home: path.join(root, 'home'), prefix: path.join(root, 'prefix') };
  for (const d of [w.home, w.prefix]) fs.mkdirSync(d, { recursive: true });
  w.env = { ...hostless(), HOME: w.home, USERPROFILE: w.home, CODEX_HOME: path.join(w.home, '.codex'), npm_config_prefix: w.prefix, npm_config_cache: path.join(root, 'npm-cache'), npm_config_registry: lab.reg.url, 'npm_config_@ngockhoale:registry': lab.reg.url, npm_config_userconfig: path.join(w.home, 'npmrc'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', NO_COLOR: '1' };
  w.pkg = path.join(w.prefix, ...(WIN ? [] : ['lib']), 'node_modules', '@ngockhoale', 'ukit');
  const r = await run(WIN ? 'npm.cmd' : 'npm', ['install', '-g', `${PKG}@${version}`], { cwd: root, env: w.env });
  if (r.code !== 0) throw new Error(`npm install -g failed: ${r.out.slice(-800)}`);
  w.globalVersion = () => readJson(path.join(w.pkg, 'package.json')).version;
  w.ukit = (cwd, args, env = {}) => run(process.execPath, [path.join(w.pkg, 'bin/ukit'), ...args], { cwd, env: { ...w.env, ...env } });
  w.project = async (dir, files = {}) => {
    const p = path.join(root, dir, 'app');
    fs.mkdirSync(p, { recursive: true });
    for (const [rel, text] of Object.entries({ 'package.json': '{"name":"app","type":"module"}', 'src/a.js': 'export const alphaOne = () => 1;\n', '.gitignore': 'node_modules\n', ...files })) write(p, rel, text);
    spawnSync('git', ['init', '-q'], { cwd: p });
    const i = await w.ukit(p, ['install']);
    if (i.code !== 0) throw new Error(`ukit install failed: ${i.out.slice(-800)}`);
    return p;
  };
  return w;
}

export const read = (p, rel) => { try { return fs.readFileSync(path.join(p, rel), 'utf8'); } catch { return null; } };
export const ledger = (p) => readJson(path.join(p, LEDGER));
export const owned = (p) => Object.fromEntries(ledger(p).files.map((e) => [e.p, e.h ?? null]));
/** Every file under `rel` as path -> sha256 (links as their target), runtime state excluded. */
export function tree(p, rel = '.claude') {
  const out = {};
  const walk = (d) => { for (const e of fs.readdirSync(path.join(p, d), { withFileTypes: true })) {
    const f = `${d}/${e.name}`;
    if (/^\.claude\/ukit\/(\.ukit|\.cache)(\/|$)|\/(skill-router-state|cli)\.json$/.test(f)) continue;
    if (e.isSymbolicLink()) out[f] = `link:${fs.readlinkSync(path.join(p, f))}`;
    else if (e.isDirectory()) walk(f);
    else out[f] = crypto.createHash('sha256').update(fs.readFileSync(path.join(p, f))).digest('hex');
  } };
  if (fs.existsSync(path.join(p, rel))) walk(rel);
  return out;
}
export const differing = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
