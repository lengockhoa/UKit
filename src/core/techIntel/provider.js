// provider.js — managed REA provider: setup (staging -> verify -> selftest -> atomic rename ->
// active.json) and resolve (receipt + manifest + hash verification). Never uses PATH, project
// node_modules or npx; never downloads except in explicit `setupRea`.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { spawnNpm } from '../npmCommand.js';
import { runHookProcess } from '../../../template_project/.claude/ukit/runtime/hook-process.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LOCK_DIR = path.join(HERE, 'provider-lock');
export const SELFTEST_FIXTURE = path.join(HERE, 'selftest-fixture');
export const WATCHDOG_PATH = path.join(HERE, 'watchdog.cjs');

export const REA_VERSION = '6.7.0';
export const REA_INTEGRITY = 'sha512-yhIx2ioJYYT1C/tONfYeitC6LhnKmCh+ZwRUOgYuhSc733lGhkkt73zhug9WmLgxoMdKuqIYGCoBfD4fXkOhFw==';
export const REA_ENGINE_RANGE = '^22.19.0 || ^24.11.0 || >=26.0.0';
export const REA_ENTRY = path.join('node_modules', 'rea-agents', 'scripts', 'rea.mjs');
export const MANIFEST_FILE = 'tree-manifest.json';
export const RECEIPT_FILE = 'ukit-provider.json';
export const NPM_CI_ARGS = ['ci', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund'];
export const SELFTEST_DEADLINE_MS = 30_000;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ---------- identity ----------
export async function readProfile() {
  const norm = async (f) => (await fs.readFile(path.join(LOCK_DIR, f), 'utf8')).replace(/\r\n/g, '\n');
  const pkg = await norm('package.json');
  const lock = await norm('package-lock.json');
  const profileId = sha256(`${pkg}\0${lock}`);
  return { profileId, profileId8: profileId.slice(0, 8), lock: JSON.parse(lock) };
}

export function providersRoot(homeDir = os.homedir()) {
  return path.join(homeDir, '.ukit', 'providers', 'rea');
}
export const activePath = (homeDir) => path.join(providersRoot(homeDir), 'active.json');
export const installDirName = (profileId8) => `${REA_VERSION}-${profileId8}`;

// ---------- node engine ----------
function parseV(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v));
  return m ? m.slice(1).map(Number) : null;
}
const cmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);

/** Exact range `^22.19.0 || ^24.11.0 || >=26.0.0`. */
export function nodeSupported(version = process.versions.node) {
  const v = parseV(version);
  if (!v) return false;
  if (v[0] === 22) return cmp(v, [22, 19, 0]) >= 0;
  if (v[0] === 24) return cmp(v, [24, 11, 0]) >= 0;
  return v[0] >= 26;
}

export function checkNode(version = process.versions.node) {
  return nodeSupported(version)
    ? { ok: true }
    : { ok: false, code: 'node-unsupported', detail: `Node ${version} does not satisfy ${REA_ENGINE_RANGE}` };
}

// ---------- child process helpers ----------
const ENV_KEYS = ['PATH', 'HOME', 'LANG', 'SystemRoot', 'USERPROFILE', 'APPDATA'];
export function buildChildEnv({ tmpDir, env = process.env } = {}) {
  const out = {};
  for (const k of Object.keys(env)) {
    if (ENV_KEYS.includes(k) || k.startsWith('LC_')) out[k] = env[k];
  }
  if (tmpDir) { out.TMPDIR = tmpDir; out.TEMP = tmpDir; out.TMP = tmpDir; }
  return out;
}

const SETUP_ENV_EXTRA = ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'no_proxy', 'NODE_EXTRA_CA_CERTS'];
function buildSetupEnv(env = process.env) {
  const out = buildChildEnv({ env });
  for (const k of SETUP_ENV_EXTRA) if (env[k]) out[k] = env[k];
  return out;
}

export function reaInvocation(root, args) {
  return {
    command: process.execPath,
    args: ['--require', WATCHDOG_PATH, path.join(root, REA_ENTRY), ...args],
    cwd: root,
  };
}

// ---------- tree walk ----------
async function walk(root, { withHash = false, only = null } = {}) {
  const entries = [];
  const problems = [];
  async function rec(dir, rel) {
    let names;
    try { names = await fs.readdir(dir, { withFileTypes: true }); } catch (e) { problems.push(`unreadable:${rel || '.'}`); return; }
    for (const d of names) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isSymbolicLink()) { problems.push(`symlink:${r}`); continue; }
      if (d.isDirectory()) { await rec(path.join(dir, d.name), r); continue; }
      if (!d.isFile()) { problems.push(`special:${r}`); continue; }
      if (only && !only(r)) continue;
      const st = await fs.lstat(path.join(dir, d.name));
      const e = { rel: r, size: st.size };
      if (withHash) e.sha256 = sha256(await fs.readFile(path.join(dir, d.name)));
      entries.push(e);
    }
  }
  await rec(root, '');
  entries.sort((a, b) => (a.rel < b.rel ? -1 : 1));
  return { entries, problems };
}

const isMeta = (rel) => rel === MANIFEST_FILE || rel === RECEIPT_FILE;

async function removeBinLinks(root) {
  async function rec(dir) {
    let names;
    try { names = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const d of names) {
      const p = path.join(dir, d.name);
      if (d.name === '.bin' && d.isDirectory()) { await fs.rm(p, { recursive: true, force: true }); continue; }
      if (d.isDirectory()) await rec(p);
    }
  }
  await rec(root);
}

/** Verify installed package.json name/version against the lock graph. Returns problems[]. */
export async function verifyLockGraph(root, lock) {
  const problems = [];
  const pkgs = lock.packages ?? {};
  const { entries } = await walk(path.join(root, 'node_modules'), { only: (r) => r.endsWith('/package.json') || r === 'package.json' });
  const seen = new Set();
  for (const e of entries) {
    const rel = `node_modules/${e.rel}`;
    const m = /^(node_modules\/(?:.*\/node_modules\/)?(?:@[^/]+\/)?[^/]+)\/package\.json$/.exec(rel);
    if (!m) continue;
    const key = m[1];
    const want = pkgs[key];
    if (!want) continue; // nested fixtures inside packages are not graph nodes
    seen.add(key);
    try {
      const pj = JSON.parse(await fs.readFile(path.join(root, rel), 'utf8'));
      if (pj.version !== want.version) problems.push(`version-mismatch:${key}`);
    } catch { problems.push(`unreadable-package-json:${key}`); }
  }
  for (const [key, want] of Object.entries(pkgs)) {
    if (!key || want.optional || want.link) continue;
    if (!seen.has(key)) problems.push(`missing:${key}`);
  }
  const rea = pkgs['node_modules/rea-agents'];
  if (!rea || rea.version !== REA_VERSION || rea.integrity !== REA_INTEGRITY) problems.push('rea-integrity-lock-mismatch');
  return problems;
}

/** Write tree-manifest.json + receipt for a finished provider tree. */
export async function finalizeProviderDir(dir, { profileId, installedAt = new Date().toISOString() } = {}) {
  const { entries, problems } = await walk(dir, { withHash: true });
  if (problems.length) throw Object.assign(new Error(`tree has ${problems[0]}`), { code: 'provider-corrupt' });
  const files = entries.filter((e) => !isMeta(e.rel));
  const manifestText = JSON.stringify({ schema: 1, files }, null, 1);
  await fs.writeFile(path.join(dir, MANIFEST_FILE), manifestText, { mode: 0o600 });
  const receipt = {
    schema: 1, version: REA_VERSION, integrity: REA_INTEGRITY, profileId, installedAt,
    manifestSha256: sha256(manifestText),
  };
  await fs.writeFile(path.join(dir, RECEIPT_FILE), JSON.stringify(receipt, null, 2), { mode: 0o600 });
  return receipt;
}

async function writeActive(homeDir, data) {
  const root = providersRoot(homeDir);
  await fs.mkdir(root, { recursive: true, mode: 0o700 });
  const tmp = path.join(root, `.active-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
  await fs.rename(tmp, activePath(homeDir));
}

// ---------- self test ----------
const REQUIRED_EVIDENCE_KEYS = ['evidence_id', 'subject', 'provider', 'operation', 'normalized_result', 'confidence', 'limitations'];

/** Check the evidence keys the UKit adapter relies on. Returns missing[] */
export function missingEvidenceKeys(j) {
  const miss = REQUIRED_EVIDENCE_KEYS.filter((k) => j?.[k] === undefined);
  const n = j?.normalized_result;
  if (n) {
    for (const k of ['summary', 'statistics', 'graph', 'limitations']) if (n[k] === undefined) miss.push(`normalized_result.${k}`);
    if (n.graph && (!Array.isArray(n.graph.nodes) || !Array.isArray(n.graph.edges))) miss.push('normalized_result.graph.nodes|edges');
  }
  if (j?.subject && !j.subject.digest?.sha256) miss.push('subject.digest.sha256');
  return miss;
}

/** Run the analyzer on the bundled tiny fixture under a deadline. Never throws. */
export async function selfTestRea(root, { deadlineMs = SELFTEST_DEADLINE_MS, env = process.env, runner = runHookProcess, fixture = SELFTEST_FIXTURE } = {}) {
  const at = new Date().toISOString();
  let tmp = null;
  try {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rea-selftest-'));
    await fs.chmod(tmp, 0o700);
    const inv = reaInvocation(root, ['analyze-javascript-application', fixture, '--format', 'json']);
    const res = await runner({
      command: inv.command, args: inv.args, cwd: inv.cwd, deadlineMs,
      maxBuffer: 8 * 1024 * 1024, env: buildChildEnv({ tmpDir: tmp, env }),
    });
    if (res.failureKind === 'deadline') return { ok: false, at, reason: 'selftest-timeout' };
    if (res.code !== 0) return { ok: false, at, reason: `selftest-exit-${res.code ?? res.signal}` };
    let j;
    try { j = JSON.parse(res.stdout); } catch { return { ok: false, at, reason: 'selftest-bad-json' }; }
    const miss = missingEvidenceKeys(j);
    if (miss.length) return { ok: false, at, reason: `selftest-missing-keys:${miss.slice(0, 4).join(',')}` };
    return { ok: true, at, elapsedMs: res.elapsedMs };
  } catch (e) {
    return { ok: false, at, reason: `selftest-error:${e?.code ?? 'unknown'}` };
  } finally {
    if (tmp) await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- setup ----------
function classifyNpmFailure(res) {
  const text = `${res?.error?.code ?? ''} ${res?.error?.message ?? ''} ${res?.stderr ?? ''}`;
  if (res?.error?.code === 'ENOENT') return 'npm-missing';
  if (/ENOSPC/.test(text)) return 'setup-disk';
  if (/EACCES|EPERM/.test(text)) return 'setup-permission';
  if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|network|fetch failed|E50\d|registry/i.test(text)) return 'setup-network';
  return 'setup-failed';
}

function defaultNpmRunner({ args, cwd, env }) {
  const r = spawnNpm(args, { cwd, env, encoding: 'utf8', timeout: 10 * 60 * 1000, killSignal: 'SIGKILL' });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

async function versionOf(root, { runner = runHookProcess, env }) {
  const inv = reaInvocation(root, ['--version']);
  const res = await runner({ command: inv.command, args: inv.args, cwd: inv.cwd, deadlineMs: 20_000, maxBuffer: 65536, env: buildChildEnv({ env }) });
  return res.code === 0 ? res.stdout.trim() : null;
}

/**
 * Explicit install. Returns {ok:true, dir, receipt, selfTest} or {ok:false, code, detail}.
 * Order: staging -> npm ci -> verify -> --version -> selftest -> manifest -> atomic rename -> active.json.
 */
export async function setupRea({
  homeDir = os.homedir(), repair = false, nodeVersion = process.versions.node,
  npmRunner = defaultNpmRunner, runner = runHookProcess, env = process.env,
} = {}) {
  const node = checkNode(nodeVersion);
  if (!node.ok) return { ok: false, code: node.code, detail: node.detail };
  const { profileId, profileId8, lock } = await readProfile();
  const root = providersRoot(homeDir);
  const finalDir = path.join(root, installDirName(profileId8));
  let staging = null;
  try {
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    if (!repair) {
      const have = await resolveRea({ homeDir, nodeVersion });
      if (have.ok) return { ok: true, dir: have.root, receipt: have.receipt, selfTest: have.active.selfTest, alreadyInstalled: true };
    }
    staging = await fs.mkdtemp(path.join(root, '.staging-'));
    await fs.chmod(staging, 0o700);
    await fs.copyFile(path.join(LOCK_DIR, 'package.json'), path.join(staging, 'package.json'));
    await fs.copyFile(path.join(LOCK_DIR, 'package-lock.json'), path.join(staging, 'package-lock.json'));
    const r = await npmRunner({ args: NPM_CI_ARGS, cwd: staging, env: buildSetupEnv(env) });
    if (r?.error || r?.status !== 0) {
      const code = classifyNpmFailure(r);
      return { ok: false, code, detail: String(r?.error?.message || r?.stderr || `npm exited ${r?.status}`).split('\n').slice(-3).join(' ').slice(0, 300) };
    }
    await removeBinLinks(path.join(staging, 'node_modules'));
    const real = await fs.realpath(staging);
    const entryReal = await fs.realpath(path.join(staging, REA_ENTRY)).catch(() => null);
    if (!entryReal || !entryReal.startsWith(real + path.sep)) return { ok: false, code: 'provider-corrupt', detail: 'rea entry missing or outside staging' };
    const graph = await verifyLockGraph(staging, lock);
    if (graph.length) return { ok: false, code: 'provider-corrupt', detail: `lock graph mismatch: ${graph.slice(0, 3).join(', ')}` };
    const ver = await versionOf(staging, { runner, env });
    if (ver !== REA_VERSION) return { ok: false, code: 'provider-corrupt', detail: `--version reported ${ver ?? 'nothing'}, expected ${REA_VERSION}` };
    const selfTest = await selfTestRea(staging, { runner, env });
    if (!selfTest.ok) return { ok: false, code: 'selftest-failed', detail: selfTest.reason };
    const receipt = await finalizeProviderDir(staging, { profileId });
    // atomic activation
    let aside = null;
    if (await fs.stat(finalDir).then(() => true, () => false)) {
      aside = `${finalDir}.old-${Date.now()}`;
      await fs.rename(finalDir, aside);
    }
    await fs.rename(staging, finalDir);
    staging = null;
    await writeActive(homeDir, { dir: path.basename(finalDir), version: REA_VERSION, profileId, selfTest: { ok: true, at: selfTest.at } });
    if (aside) await fs.rm(aside, { recursive: true, force: true }).catch(() => {});
    return { ok: true, dir: finalDir, receipt, selfTest };
  } catch (e) {
    const code = e?.code === 'ENOSPC' ? 'setup-disk' : (e?.code === 'EACCES' || e?.code === 'EPERM') ? 'setup-permission' : 'setup-failed';
    return { ok: false, code, detail: String(e?.message || e).slice(0, 300) };
  } finally {
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------- resolve ----------
const fail = (code, detail) => ({ ok: false, code, detail });

/** Read active.json, verify receipt/manifest/hashes. Never uses PATH/project modules/npx. */
export async function resolveRea({ homeDir = os.homedir(), nodeVersion = process.versions.node } = {}) {
  const node = checkNode(nodeVersion);
  if (!node.ok) return fail(node.code, node.detail);
  const base = providersRoot(homeDir);
  let active;
  try { active = JSON.parse(await fs.readFile(activePath(homeDir), 'utf8')); } catch (e) {
    return e?.code === 'ENOENT' ? fail('provider-missing', 'no active REA install') : fail('provider-corrupt', 'active.json unreadable');
  }
  try {
    if (typeof active?.dir !== 'string' || active.dir !== path.basename(active.dir) || active.dir.startsWith('.')) return fail('provider-corrupt', 'active.json dir invalid');
    if (active.selfTest?.ok !== true) return fail('provider-corrupt', 'active install has no passing self-test');
    const { profileId } = await readProfile();
    if (active.profileId !== profileId) return fail('provider-corrupt', 'active install profile differs from the shipped lock profile');
    const dir = path.join(base, active.dir);
    const realBase = await fs.realpath(base);
    const root = await fs.realpath(dir).catch(() => null);
    if (!root || path.dirname(root) !== realBase) return fail('provider-missing', 'active install directory missing');
    const receipt = JSON.parse(await fs.readFile(path.join(root, RECEIPT_FILE), 'utf8'));
    if (receipt.profileId !== profileId || receipt.version !== REA_VERSION || receipt.integrity !== REA_INTEGRITY) return fail('provider-corrupt', 'receipt does not match pinned profile');
    const manifestText = await fs.readFile(path.join(root, MANIFEST_FILE), 'utf8');
    if (sha256(manifestText) !== receipt.manifestSha256) return fail('provider-corrupt', 'manifest hash mismatch');
    const manifest = JSON.parse(manifestText);
    const { entries, problems } = await walk(root);
    if (problems.length) return fail('provider-corrupt', problems[0]);
    const actual = new Map(entries.filter((e) => !isMeta(e.rel)).map((e) => [e.rel, e.size]));
    if (actual.size !== manifest.files.length) return fail('provider-corrupt', 'file count differs from manifest (extra or missing files)');
    for (const f of manifest.files) {
      if (actual.get(f.rel) !== f.size) return fail('provider-corrupt', `size mismatch or missing: ${f.rel}`);
    }
    for (const f of manifest.files) {
      if (!f.rel.startsWith('node_modules/rea-agents/')) continue;
      if (sha256(await fs.readFile(path.join(root, f.rel))) !== f.sha256) return fail('provider-corrupt', `hash mismatch: ${f.rel}`);
    }
    const entry = await fs.realpath(path.join(root, REA_ENTRY)).catch(() => null);
    if (!entry || !entry.startsWith(root + path.sep)) return fail('provider-corrupt', 'entry outside provider root');
    return { ok: true, root, entry, receipt, active, profileId, version: REA_VERSION };
  } catch (e) {
    return fail('provider-corrupt', `verification error: ${e?.code ?? e?.message ?? 'unknown'}`.slice(0, 200));
  }
}
