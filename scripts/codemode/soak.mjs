#!/usr/bin/env node
// Code Mode soak: a deterministic seeded mix of programs through executeProgram with the REAL native engine, bounded
// concurrency, checkpoints, zero-accumulation assertions, JSON report + exit code (0 pass, 1 assertion failed, 2 cannot run).
//   node scripts/codemode/soak.mjs <100|1000|10000|100000|N> [--seed S] [--concurrency C] [--checkpoints K] [--out report.json]
// The TMPDIR/TEMP of this process is redirected to an isolated directory so slot files and temp files are countable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { analyzeCheckpoints } from './growth.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CM_DIR = path.join(ROOT, 'template_project', '.claude', 'ukit', 'codemode');
const MiB = 1024 * 1024;
export const STORAGE_CAP_BYTES = 50 * MiB;
export const SCALES = Object.freeze([100, 1000, 10000, 100000]);

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// kind -> { weight, expect: {status, category}, program(rng), budgets, cancelAfterMs }
export const KINDS = Object.freeze({
  ok: { weight: 40, expect: { status: 'ok' }, program: (r) => `const g = await tools.glob({ pattern: 'src/**/*.txt', maxEntries: 50 });\nconst o = await Promise.all(tools.parallel(g.paths.slice(0, ${2 + Math.floor(r() * 6)}).map((p) => ({ tool: 'read', args: { path: p } }))));\nreturn { n: o.length, bytes: o.reduce((a, x) => a + x.text.length, 0) };` },
  syntax: { weight: 8, expect: { category: 'syntax' }, program: () => 'const = ;' },
  throw: { weight: 8, expect: { category: 'model-output' }, program: (r) => `throw new Error('boom-${Math.floor(r() * 1000)}');` },
  timeout: { weight: 6, expect: { category: 'timeout' }, program: () => 'while (true) {}', budgets: { deadlineMs: 400 } },
  memory: { weight: 6, expect: { category: 'memory' }, program: () => "const a = []; while (true) a.push('x'.repeat(1048576) + a.length);", budgets: { heapBytes: 16 * MiB } },
  toolLimit: { weight: 8, expect: { category: 'tool-call-limit' }, program: () => "for (let i = 0; i < 50; i++) await tools.stat({ path: 'src/d00/f000.txt' });\nreturn 1;", budgets: { maxToolCalls: 5 } },
  denied: { weight: 8, expect: { status: 'denied' }, program: () => "return await tools.read({ path: '../../../../etc/passwd' });" },
  cancel: { weight: 6, expect: { status: 'stopped' }, program: () => 'while (true) {}', cancelAfterMs: 120 },
  large: { weight: 10, expect: { category: 'output-too-large' }, program: () => "return 'y'.repeat(200000);" },
});

/** Deterministic plan: an array of { kind, program, budgets, cancelAfterMs } of length `total`. */
export function buildPlan(total, seed = 1) {
  const rng = mulberry32(seed);
  const names = Object.keys(KINDS); const sum = names.reduce((a, k) => a + KINDS[k].weight, 0);
  const plan = [];
  for (let i = 0; i < total; i += 1) {
    let x = rng() * sum; let kind = names[0];
    for (const k of names) { x -= KINDS[k].weight; if (x < 0) { kind = k; break; } }
    const spec = KINDS[kind];
    plan.push({ kind, program: spec.program(rng), budgets: spec.budgets ?? {}, cancelAfterMs: spec.cancelAfterMs ?? 0 });
  }
  return plan;
}

// ---- measurements -----------------------------------------------------------------------------------------------------
function dirStats(dir) {
  let files = 0; let bytes = 0; let tmp = 0;
  const walk = (d) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { files += 1; try { bytes += fs.statSync(p).size; } catch { /* raced */ } if (/\.tmp$|\.reclaim-/.test(e.name)) tmp += 1; }
    }
  };
  walk(dir);
  return { files, bytes, tmp };
}

function openFds() {
  if (process.platform === 'win32') return { value: null, skipped: 'open-fd count unavailable on Windows' };
  for (const d of ['/proc/self/fd', '/dev/fd']) {
    try { return { value: fs.readdirSync(d).length - 1 }; } catch { /* next */ } // minus the directory handle itself
  }
  return { value: null, skipped: 'neither /proc/self/fd nor /dev/fd readable' };
}

function childCount() {
  try {
    if (process.platform === 'win32') { // the PowerShell that asks is our child while it asks: not counted
      const out = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.Name -notmatch '^(powershell|pwsh|conhost)' } | Measure-Object).Count`], { encoding: 'utf8', timeout: 15000 });
      return { value: Number.parseInt(out.trim(), 10) || 0 };
    }
    const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: 10000 });
    let n = 0;
    for (const line of out.split('\n')) { const [pid, ppid] = line.trim().split(/\s+/).map(Number); if (ppid === process.pid && pid !== process.pid) n += 1; }
    // `ps` itself is our child while it runs and is gone before we parse; it is listed, so subtract it when present.
    return { value: Math.max(0, n - 1) };
  } catch (error) { return { value: null, skipped: `child count failed: ${String(error?.message).slice(0, 80)}` }; }
}

const gc = (() => { try { v8.setFlagsFromString('--expose-gc'); return vm.runInNewContext('gc'); } catch { return null; } })();

function readBreaker(root) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'codemode', 'policy-state.json'), 'utf8'));
    const circuits = Object.entries(s.circuits ?? {}).map(([k, c]) => ({ key: k, state: c.state, consecutive: c.consecutive }));
    return { circuits: circuits.length, notClosed: circuits.filter((c) => c.state !== 'closed').length, suspensions: (s.suspensions ?? []).length };
  } catch { return { circuits: 0, notClosed: 0, suspensions: 0 }; }
}

function checkpoint({ runs, root, tmpRoot, slotDir, skips }) {
  if (gc) gc();
  const mu = process.memoryUsage();
  const fd = openFds(); const ch = childCount();
  if (fd.skipped) skips.openFds = fd.skipped;
  if (ch.skipped) skips.childProcesses = ch.skipped;
  const storage = dirStats(path.join(root, '.ukit', 'storage', 'codemode'));
  const journal = dirStats(path.join(root, '.ukit', 'storage', 'codemode', 'journal'));
  const telemetry = dirStats(path.join(root, '.ukit', 'storage', 'codemode', 'telemetry'));
  const slots = dirStats(slotDir);
  const tmp = dirStats(tmpRoot);
  return {
    runs, at: new Date().toISOString(), rssBytes: mu.rss, heapUsedBytes: mu.heapUsed, openFds: fd.value, childProcesses: ch.value,
    tempFiles: tmp.tmp + storage.tmp, slotFiles: slots.files, journalBytes: journal.bytes, telemetryBytes: telemetry.bytes,
    storageBytes: storage.bytes, tmpDirBytes: tmp.bytes, breaker: readBreaker(root),
  };
}

// ---- the soak ---------------------------------------------------------------------------------------------------------
function buildFixture(root) {
  for (let f = 0; f < 24; f += 1) {
    const dir = path.join(root, 'src', `d${String(f % 4).padStart(2, '0')}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `f${String(f).padStart(3, '0')}.txt`), Array.from({ length: 40 }, (_, i) => `line ${i} of file ${f} ${'x'.repeat(20)}`).join('\n'));
  }
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'prefer', breaker: { threshold: 50, cooldownMs: 1000, budgetViolationThreshold: 10 } } }));
}

function matches(expect, r) {
  if (expect.status && r.status !== expect.status) return false;
  if (expect.category && r.category !== expect.category) return false;
  return true;
}

export async function runSoak({ total = 100, seed = 1, concurrency = 4, checkpoints = 20, log = () => {} } = {}) {
  const started = Date.now();
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-soak-')));
  const tmpRoot = path.join(base, 'tmp'); const root = path.join(base, 'project');
  fs.mkdirSync(tmpRoot); fs.mkdirSync(root);
  const prev = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
  process.env.TMPDIR = tmpRoot; process.env.TEMP = tmpRoot; process.env.TMP = tmpRoot;
  try {
    buildFixture(root);
    if (!process.env.UKIT_NATIVE_BIN) {
      const dev = path.join(ROOT, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
      if (fs.existsSync(dev)) process.env.UKIT_NATIVE_BIN = dev;
    }
    const mod = (n) => import(pathToFileURL(path.join(CM_DIR, `${n}.mjs`)).href);
    const [{ executeProgram }, sched, engineMod] = await Promise.all([mod('run'), mod('scheduler'), mod('engine')]);
    const avail = await engineMod.nativeQuickJsEngine.available();
    if (!avail.ok) return { ok: false, cannotRun: true, reason: `native engine unavailable: ${avail.reason}`, nativeBin: process.env.UKIT_NATIVE_BIN ?? null };
    const slotDir = sched.slotDirFor();

    const plan = buildPlan(total, seed);
    const per = Math.max(1, Math.ceil(total / Math.max(1, checkpoints)));
    const skips = {}; const cps = [];
    const counts = {}; const unexpected = []; let breakerResets = 0; let policySkipped = 0; let peakBreakerNotClosed = 0;
    let cursor = 0;

    const one = async (i) => {
      const item = plan[i];
      const ac = new AbortController();
      const timer = item.cancelAfterMs ? setTimeout(() => ac.abort(), item.cancelAfterMs) : null;
      let r;
      try {
        r = await executeProgram({ program: item.program, projectRoot: root, sessionId: `soak-${i % 7}`, integration: 'soak', budgets: { maxConcurrent: concurrency, ...item.budgets } }, { signal: ac.signal });
      } finally { if (timer) clearTimeout(timer); }
      const c = (counts[item.kind] ??= { runs: 0, matched: 0 }); c.runs += 1;
      if (r.strategy === 'traditional' && r.category === 'unavailable') { policySkipped += 1; fs.rmSync(path.join(root, '.ukit', 'storage', 'codemode', 'policy-state.json'), { force: true }); breakerResets += 1; return; } // the breaker/budget suspension declined (injected failures trip it by design; covered in failure-injection tests): reset so the soak keeps exercising the engine
      if (matches(KINDS[item.kind].expect, r)) c.matched += 1;
      else if (unexpected.length < 20) unexpected.push({ i, kind: item.kind, status: r.status, category: r.category, detail: r.detail ?? r.guidance?.slice(0, 120) });
    };

    while (cursor < total) {
      const end = Math.min(total, cursor + per);
      let next = cursor;
      const worker = async () => { while (next < end) { const i = next; next += 1; await one(i); } };
      await Promise.all(Array.from({ length: Math.min(concurrency, end - cursor) }, worker));
      cursor = end;
      const cp = checkpoint({ runs: cursor, root, tmpRoot, slotDir, skips });
      cps.push(cp);
      peakBreakerNotClosed = Math.max(peakBreakerNotClosed, cp.breaker.notClosed);
      if (cp.breaker.notClosed || cp.breaker.suspensions) { fs.rmSync(path.join(root, '.ukit', 'storage', 'codemode', 'policy-state.json'), { force: true }); breakerResets += 1; }
      log(`checkpoint ${cursor}/${total} rss ${(cp.rssBytes / MiB).toFixed(0)}MiB heap ${(cp.heapUsedBytes / MiB).toFixed(1)}MiB fds ${cp.openFds} children ${cp.childProcesses} slots ${cp.slotFiles} tmp ${cp.tempFiles} storage ${(cp.storageBytes / MiB).toFixed(2)}MiB`);
    }

    const final = cps[cps.length - 1];
    const childRegistry = dirStats(path.join(root, '.ukit', 'storage', 'codemode', 'children'));
    const growth = analyzeCheckpoints(cps);
    const assertions = [
      { name: 'growth-slopes-below-thresholds', ok: growth.ok, detail: Object.fromEntries(Object.entries(growth.metrics).map(([k, v]) => [k, v.skipped ? `skipped: ${v.reason}` : { ok: v.ok, projected: Math.round(v.projected), allowed: Math.round(v.allowed) }])) },
      { name: 'no-orphan-processes', ok: final.childProcesses === null ? true : final.childProcesses === 0, skipped: final.childProcesses === null ? skips.childProcesses : undefined, value: final.childProcesses },
      { name: 'no-slot-files-left', ok: final.slotFiles === 0, value: final.slotFiles },
      { name: 'no-child-registry-files-left', ok: childRegistry.files === 0, value: childRegistry.files },
      { name: 'no-temp-files-left', ok: final.tempFiles === 0, value: final.tempFiles },
      { name: 'storage-within-50MiB', ok: final.storageBytes <= STORAGE_CAP_BYTES && cps.every((c) => c.storageBytes <= STORAGE_CAP_BYTES), value: Math.max(...cps.map((c) => c.storageBytes)) },
      { name: 'outcomes-match-expectation', ok: unexpected.length === 0, value: unexpected.length },
      { name: 'engine-runs-not-all-skipped', ok: policySkipped < total * 0.05, value: policySkipped },
    ];
    return {
      ok: assertions.every((a) => a.ok),
      label: 'real ukit-native QuickJS engine, local fixture project; no model or provider involved',
      scale: total, seed, concurrency, checkpointEvery: per, platform: `${process.platform}-${process.arch}`, node: process.version,
      nativeBin: process.env.UKIT_NATIVE_BIN ?? '(loader)', elapsedMs: Date.now() - started, runsPerSec: Number((total / ((Date.now() - started) / 1000)).toFixed(2)),
      skips, kinds: counts, policySkipped, breakerResets, peakBreakerNotClosed, unexpected, assertions, growth: growth.metrics, checkpoints: cps,
    };
  } finally {
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(base, { recursive: true, force: true });
  }
}

const argNum = (argv, name, d) => { const i = argv.indexOf(name); const n = i === -1 ? NaN : Number(argv[i + 1]); return Number.isFinite(n) && n > 0 ? Math.floor(n) : d; };

async function main(argv) {
  const total = Number(argv.find((a) => /^\d+$/.test(a)) ?? 100);
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  const report = await runSoak({ total, seed: argNum(argv, '--seed', 1), concurrency: argNum(argv, '--concurrency', 4), checkpoints: argNum(argv, '--checkpoints', 20), log: (m) => console.error(m) });
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2)); }
  const failed = (report.assertions ?? []).filter((a) => !a.ok).map((a) => a.name);
  console.log(`SOAK ${report.cannotRun ? 'CANNOT-RUN' : report.ok ? 'PASS' : 'FAIL'} scale=${total}${report.cannotRun ? ` reason=${report.reason}` : ` elapsed=${report.elapsedMs}ms failed=[${failed.join(',')}]`}`);
  process.exitCode = report.cannotRun ? 2 : report.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
