#!/usr/bin/env node
// Warn-level upstream check for the managed REA provider pin (plan-a §13.A).
//   node scripts/release/check-rea-upstream.mjs [--registry-json <file>] [--try <ver>] [--strict] [--json]
// Drift never fails the run; only a script error under --strict exits non-zero.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function parseV(v) { const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(String(v)); return m ? m.slice(1).map(Number) : null; }
const cmp = (a, b) => (a[0] - b[0]) || (a[1] - b[1]) || (a[2] - b[2]);

/** Does semver-ish `range` ("^a || ^b || >=c", also ">=x") admit `version`? */
export function rangeAdmits(range, version) {
  const v = parseV(version);
  if (!v || !range) return false;
  return String(range).split('||').some((part) => {
    const t = part.trim();
    let m = /^\^(\d+\.\d+\.\d+)$/.exec(t);
    if (m) { const b = parseV(m[1]); return v[0] === b[0] && cmp(v, b) >= 0; }
    m = /^>=\s*(\d+\.\d+\.\d+)$/.exec(t);
    if (m) return cmp(v, parseV(m[1])) >= 0;
    m = /^>=\s*(\d+)$/.exec(t);
    if (m) return v[0] >= Number(m[1]);
    return false;
  });
}

/** Lowest Node the adapter supports: the UKit package engines floor (">=20"). */
export function supportedNodeFloor(pkg) {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(pkg?.engines?.node ?? '');
  return m ? `${m[1]}.${m[2] ?? 0}.${m[3] ?? 0}` : '20.0.0';
}

/** Pure report. `reg` = parsed `npm view rea-agents versions engines dist-tags --json`. */
export function buildReport(reg, { pin, floor, supportedNodes = [] }) {
  const versions = Array.isArray(reg?.versions) ? reg.versions : (reg?.versions ? [reg.versions] : []);
  const pinV = parseV(pin);
  const newer = versions
    .filter((v) => parseV(v) && !/-/.test(v) && cmp(parseV(v), pinV) > 0)
    .sort((a, b) => cmp(parseV(a), parseV(b)))
    .map((version) => {
      const engine = reg?.engines?.[version]?.node ?? reg?.engines?.node ?? (version === reg?.['dist-tags']?.latest ? reg?.engines?.node : null) ?? null;
      const nodes = [floor, ...supportedNodes];
      return { version, engine, admitsFloor: engine ? rangeAdmits(engine, floor) : null, admitsAll: engine ? nodes.every((n) => rangeAdmits(engine, n)) : null };
    });
  return { pin, floor, latest: reg?.['dist-tags']?.latest ?? null, newer, drift: newer.length > 0 };
}

function defaultRunner(command, args, opts = {}) {
  const r = spawnSync(command, args, { encoding: 'utf8', timeout: opts.timeout ?? 60_000, cwd: opts.cwd, maxBuffer: 32 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

/** Fetch registry info. Per-version engines come from `rea-agents@<v> engines` when a runner is used. */
export function fetchRegistry({ registryJson, runner = defaultRunner } = {}) {
  if (registryJson) return JSON.parse(fs.readFileSync(registryJson, 'utf8'));
  const r = runner('npm', ['view', 'rea-agents', 'versions', 'engines', 'dist-tags', '--json']);
  if (r.error || r.status !== 0) throw new Error(`npm view failed: ${r.error?.message ?? r.stderr.trim().split('\n').pop()}`);
  const reg = JSON.parse(r.stdout);
  // npm view returns engines for latest only; fetch per-version engines for newer ones lazily.
  return reg;
}

function engineFor(version, reg, runner) {
  if (reg?.engines?.[version]) return reg.engines[version];
  if (version === reg?.['dist-tags']?.latest && reg?.engines && typeof reg.engines.node === 'string') return reg.engines;
  const r = runner('npm', ['view', `rea-agents@${version}`, 'engines', '--json']);
  if (r.error || r.status !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}

export function tryVersion(version, { runner = defaultRunner, reaInvocationFlags = [], fixture, missingEvidenceKeys, tmpBase = os.tmpdir() } = {}) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok, detail });
  const dir = fs.mkdtempSync(path.join(tmpBase, 'ukit-rea-try-'));
  try {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'rea-try', private: true, version: '1.0.0' }));
    const inst = runner('npm', ['install', `rea-agents@${version}`, '--ignore-scripts', '--omit=optional', '--no-fund'], { cwd: dir, timeout: 10 * 60_000 });
    add('install', !inst.error && inst.status === 0, inst.status === 0 ? '' : String(inst.stderr).split('\n').slice(-2).join(' '));
    if (checks[0].ok) {
      const au = runner('npm', ['audit', '--json', '--omit=dev'], { cwd: dir });
      let high = null;
      try { const v = JSON.parse(au.stdout).metadata?.vulnerabilities ?? {}; high = (v.high ?? 0) + (v.critical ?? 0); } catch { /* unparseable */ }
      add('audit', high === 0, high === null ? 'audit output unreadable' : `${high} high/critical`);
      const entry = path.join(dir, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs');
      const an = runner(process.execPath, [entry, 'analyze-javascript-application', fixture, '--format', 'json'], { cwd: dir, timeout: 60_000 });
      let miss = ['unparseable'];
      if (an.status === 0) { try { miss = missingEvidenceKeys(JSON.parse(an.stdout)); } catch { /* keep */ } }
      add('evidence-schema', an.status === 0 && miss.length === 0, an.status === 0 ? `missing: ${miss.join(',') || 'none'}` : `analyze exit ${an.status}`);
      const help = runner(process.execPath, [entry, '--help'], { cwd: dir });
      const text = `${help.stdout}${help.stderr}`;
      const absent = reaInvocationFlags.filter((f) => !text.includes(f));
      add('cli-flags', help.status === 0 && absent.length === 0, absent.length ? `missing: ${absent.join(',')}` : 'ok');
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return checks;
}

export async function main(argv = process.argv.slice(2), { runner = defaultRunner, log = console.log } = {}) {
  const flag = (n) => argv.includes(n);
  const val = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const strict = flag('--strict');
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const provider = await import(pathToFileURL(path.join(ROOT, 'src/core/techIntel/provider.js')).href);
    const floor = supportedNodeFloor(pkg);
    let reg;
    try { reg = fetchRegistry({ registryJson: val('--registry-json'), runner }); } catch (e) {
      if (val('--registry-json')) throw e;
      log(`[rea-upstream] WARNING: registry unavailable (${e.message}) — skipped`);
      return 0;
    }
    const versions = (Array.isArray(reg.versions) ? reg.versions : []);
    const regFull = { ...reg, engines: typeof reg.engines === 'object' && reg.engines && !reg.engines.node ? reg.engines : { ...(reg.engines && reg.engines.node ? { [reg['dist-tags']?.latest]: reg.engines } : {}) } };
    for (const v of versions) { if (parseV(v) && cmp(parseV(v), parseV(provider.REA_VERSION)) > 0 && !/-/.test(v) && !regFull.engines[v] && !val('--registry-json')) { const e = engineFor(v, regFull, runner); if (e) regFull.engines[v] = e; } }
    const report = buildReport(regFull, { pin: provider.REA_VERSION, floor });
    log(`[rea-upstream] pin ${report.pin}, latest ${report.latest ?? '?'}, UKit Node floor ${floor}`);
    if (!report.drift) log('[rea-upstream] PASS: pin is the newest published version');
    for (const n of report.newer) {
      const verdict = n.admitsFloor === null ? 'engine unknown' : n.admitsFloor ? 'admits floor' : `FAIL engine: excludes Node ${floor}`;
      log(`[rea-upstream] WARNING: ${n.version} newer than pin; engines.node=${n.engine ?? '?'} -> ${verdict}`);
    }
    const tryVer = val('--try');
    if (tryVer) {
      const checks = tryVersion(tryVer, { runner, fixture: provider.SELFTEST_FIXTURE, missingEvidenceKeys: provider.missingEvidenceKeys, reaInvocationFlags: ['analyze-javascript-application', 'inspect-artifact', '--format'] });
      for (const c of checks) log(`[rea-upstream] ${c.ok ? 'PASS' : 'FAIL'} ${c.name}${c.detail ? ` (${c.detail})` : ''}`);
      if (checks.every((c) => c.ok)) log(`[rea-upstream] ${tryVer} compatible. Update lock profile: set rea-agents ${tryVer} in src/core/techIntel/provider-lock/package.json, run npm install --package-lock-only there, then update REA_VERSION/REA_INTEGRITY/REA_ENGINE_RANGE in provider.js.`);
      else log(`[rea-upstream] ${tryVer} NOT compatible; keep pin ${report.pin}.`);
    }
    return 0;
  } catch (e) {
    log(`[rea-upstream] ERROR: ${e.message}`);
    return strict ? 1 : 0;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((c) => { process.exitCode = c; });
}
