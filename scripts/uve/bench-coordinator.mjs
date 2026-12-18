#!/usr/bin/env node
// Bench: N concurrent synthetic "projects" run short CPU+alloc jobs, uncontrolled vs coordinated (uve-slots).
// Usage: node scripts/uve/bench-coordinator.mjs [--out file] [--ms 400] [--mb 150]
// Child mode (internal): --child <coordinated 0|1> <slotsDir> <ms> <mb>
// Contention mode: node scripts/uve/bench-coordinator.mjs --contention [--reps 3] [--ns 2,3,4] [--cases 2000] [--cap N]
//   real vitest runs over synthetic projects (scripts/bench/uve-scale.mjs generate), uncontrolled vs uve-slots admission.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(here), '..', '..');
const argv = process.argv.slice(2);

if (argv[0] === '--child') {
  const [, coordinated, dir, ms, mb] = argv;
  process.env.UKIT_UVE_SLOTS_DIR = dir;
  const { acquireSlot } = await import(path.join(root, 'template_project/.claude/ukit/index/uve-slots.mjs'));
  const t0 = Date.now();
  let slot = null;
  if (coordinated === '1') slot = await acquireSlot({ project: `bench-${process.pid}`, cap: 2, memEstimateMb: Number(mb), pollMs: 20, installHandlers: false, timeoutMs: 120000 });
  const lockMs = Date.now() - t0;
  const buf = Buffer.alloc(Number(mb) * 1048576, 1);
  const end = Date.now() + Number(ms);
  let x = 0; while (Date.now() < end) { for (let i = 0; i < 1e5; i += 1) x += Math.sqrt(i); buf[x % buf.length] = 2; }
  slot?.release();
  console.log(JSON.stringify({ lockMs, totalMs: Date.now() - t0, rssMb: Math.round(process.memoryUsage().rss / 1048576) }));
  process.exit(0);
}

if (argv[0] === '--vchild') { // contention runner: [--vchild, coordinated, slotsDir, projectDir, cap]
  const [, coordinated, dir, proj, cap] = argv;
  process.env.UKIT_UVE_SLOTS_DIR = dir;
  const { acquireSlot, predictMemMb } = await import(path.join(root, 'template_project/.claude/ukit/index/uve-slots.mjs'));
  let slot = null; const t0 = Date.now();
  if (coordinated === '1') {
    slot = await acquireSlot({ project: proj, cap: cap ? Number(cap) : null, memEstimateMb: predictMemMb(proj), pollMs: 100, installHandlers: false, timeoutMs: 600000 });
    if (!slot.ok) { console.log(JSON.stringify({ ok: false, busy: true, queuedMs: Date.now() - t0 })); process.exit(0); }
  }
  const queuedMs = Date.now() - t0;
  const r = await new Promise((res) => {
    const p = spawn(path.join(root, 'node_modules/.bin/vitest'), ['run', '--config', 'vitest.config.js'], { cwd: proj, stdio: 'ignore' });
    const timer = setTimeout(() => { p.kill('SIGKILL'); res({ code: null, timedOut: true }); }, 300000);
    p.on('close', (code) => { clearTimeout(timer); res({ code, timedOut: false }); });
  });
  slot?.release();
  console.log(JSON.stringify({ ok: r.code === 0, code: r.code, timedOut: r.timedOut, queuedMs, execMs: Date.now() - t0 - queuedMs }));
  process.exit(0);
}

const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const out = arg('--out', path.join(root, 'docs/release/evidence/uve-coordinator-bench.json'));
const ms = Number(arg('--ms', 400)); const mb = Number(arg('--mb', 150));
const freeMb = () => Math.round(os.freemem() / 1048576);

function runChild(coordinated, dir) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [here, '--child', coordinated ? '1' : '0', dir, String(ms), String(mb)], { stdio: ['ignore', 'pipe', 'ignore'] });
    let o = ''; p.stdout.on('data', (d) => { o += d; });
    p.on('close', () => { try { resolve(JSON.parse(o.trim().split('\n').pop())); } catch { resolve(null); } });
  });
}

async function scenario(n, coordinated) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-bench-'));
  const base = freeMb(); let min = base; let stop = false;
  const sampler = (async () => { while (!stop) { min = Math.min(min, freeMb()); await new Promise((r) => setTimeout(r, 25)); } })();
  const t0 = Date.now();
  const res = (await Promise.all(Array.from({ length: n }, () => runChild(coordinated, dir)))).filter(Boolean);
  const wallMs = Date.now() - t0;
  stop = true; await sampler;
  fs.rmSync(dir, { recursive: true, force: true });
  const lock = res.map((r) => r.lockMs);
  return { projects: n, coordinated, completed: res.length, wallMs, peakFreeMemDropMb: Math.max(0, base - min), maxLockWaitMs: Math.max(0, ...lock), childRssMb: Math.max(0, ...res.map((r) => r.rssMb)) };
}

const median = (a) => { const b = [...a].sort((x, y) => x - y); const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const pct = (a, q) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.ceil(q * b.length) - 1)]; };
const stat = (a) => ({ median: median(a), min: Math.min(...a), max: Math.max(...a) });

function descendantsRssMb(rootPids) { // sum RSS of all processes under the given pids
  let t; try { t = execFileSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8', timeout: 5000 }); } catch { return 0; }
  const kids = new Map(); const rss = new Map();
  for (const l of t.trim().split('\n')) { const [pid, ppid, r] = l.trim().split(/\s+/).map(Number); rss.set(pid, r); (kids.get(ppid) ?? kids.set(ppid, []).get(ppid)).push(pid); }
  let sum = 0; const stack = [...rootPids];
  while (stack.length) { const p = stack.pop(); sum += rss.get(p) || 0; stack.push(...(kids.get(p) || [])); }
  return Math.round(sum / 1024);
}

async function contentionRun(n, coordinated, projs, cap) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-cont-'));
  const { readMemory } = await import(path.join(root, 'template_project/.claude/ukit/index/uve-slots.mjs'));
  const m0 = readMemory(); let minAvail = m0.availableMb; let worst = m0.pressure; let peakRss = 0; let stop = false;
  const rank = { normal: 0, warn: 1, critical: 2 };
  const pids = [];
  const sampler = (async () => { while (!stop) { const m = readMemory(); minAvail = Math.min(minAvail, m.availableMb); if ((rank[m.pressure] ?? 0) > (rank[worst] ?? 0)) worst = m.pressure; peakRss = Math.max(peakRss, descendantsRssMb(pids)); await new Promise((r) => setTimeout(r, 250)); } })();
  const t0 = Date.now();
  const runs = await Promise.all(projs.slice(0, n).map((proj) => new Promise((resolve) => {
    const p = spawn(process.execPath, [here, '--vchild', coordinated ? '1' : '0', dir, proj, cap ? String(cap) : ''], { stdio: ['ignore', 'pipe', 'ignore'] });
    pids.push(p.pid);
    let o = ''; p.stdout.on('data', (d) => { o += d; });
    p.on('close', () => { const done = Date.now() - t0; try { resolve({ doneMs: done, ...JSON.parse(o.trim().split('\n').pop()) }); } catch { resolve({ doneMs: done, ok: false, crashed: true }); } });
  })));
  const makespanMs = Date.now() - t0;
  stop = true; await sampler; fs.rmSync(dir, { recursive: true, force: true });
  const done = runs.map((r) => r.doneMs);
  return { n, coordinated, makespanMs, perProjectMs: done, p50Ms: pct(done, 0.5), p95Ms: pct(done, 0.95), minAvailMb: minAvail, startAvailMb: m0.availableMb, worstPressure: worst, peakRssSumMb: peakRss, failures: runs.filter((r) => !r.ok).length, timeouts: runs.filter((r) => r.timedOut).length, queuedMs: runs.map((r) => r.queuedMs ?? null) };
}

async function contention() {
  const reps = Number(arg('--reps', 3)); const ns = arg('--ns', '2,3,4').split(',').map(Number); const cases = Number(arg('--cases', 2000));
  const cap = arg('--cap', '');
  const cout = arg('--out', path.join(root, 'docs/release/evidence/uve-coordinator-contention.json'));
  const { generate } = await import(path.join(root, 'scripts/bench/uve-scale.mjs'));
  const { maxSlots } = await import(path.join(root, 'template_project/.claude/ukit/index/uve-slots.mjs'));
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-cont-proj-'));
  const projs = Array.from({ length: Math.max(...ns) }, (_, i) => { const d = path.join(base, `p${i}`); generate(d, cases); return d; });
  // warm-up so first-run disk cache does not bias the first cell
  await contentionRun(1, false, projs, null);
  const runs = [];
  for (let r = 0; r < reps; r += 1) for (const n of ns) for (const c of (r % 2 ? [true, false] : [false, true])) { const x = await contentionRun(n, c, projs, cap); x.rep = r; runs.push(x); console.error(`rep${r} n=${n} ${c ? 'coord' : 'uncontrolled'} makespan=${x.makespanMs} minAvail=${x.minAvailMb} fail=${x.failures}`); }
  const cells = [];
  for (const n of ns) for (const c of [false, true]) {
    const g = runs.filter((x) => x.n === n && x.coordinated === c);
    cells.push({ n, coordinated: c, makespanMs: stat(g.map((x) => x.makespanMs)), p50Ms: stat(g.map((x) => x.p50Ms)), p95Ms: stat(g.map((x) => x.p95Ms)), minAvailMb: stat(g.map((x) => x.minAvailMb)), peakRssSumMb: stat(g.map((x) => x.peakRssSumMb)), failures: g.reduce((a, x) => a + x.failures, 0), timeouts: g.reduce((a, x) => a + x.timeouts, 0), worstPressure: g.map((x) => x.worstPressure) });
  }
  const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', timeout: 10000 }).trim(); } catch { return null; } };
  const machine = { cpu: sh('sysctl', ['-n', 'machdep.cpu.brand_string']), cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), os: `${os.type()} ${os.release()}`, node: process.version, platform: `${process.platform}/${process.arch}`, effectiveSlotCap: cap ? Number(cap) : maxSlots() };
  const report = { generatedAt: new Date().toISOString(), machine, params: { reps, ns, casesPerProject: cases, workload: 'vitest run (default workers, forks pool) over scripts/bench/uve-scale.mjs synthetic project', cap: cap || 'default maxSlots()' }, cells, runs, limits: 'macOS arm64 only, shared dev machine, wall-clock of a few reps; Linux cgroup / Windows unverified.' };
  fs.mkdirSync(path.dirname(cout), { recursive: true });
  fs.writeFileSync(cout, `${JSON.stringify(report, null, 2)}\n`);
  fs.rmSync(base, { recursive: true, force: true });
  console.log(JSON.stringify({ machine, cells }, null, 2));
}
if (argv.includes('--contention')) { await contention(); process.exit(0); }

const results = [];
for (const n of [1, 2, 4]) for (const c of [false, true]) results.push(await scenario(n, c));
// lock overhead: uncontended acquire+release round trip
const { acquireSlot } = await import(path.join(root, 'template_project/.claude/ukit/index/uve-slots.mjs'));
const odir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-bench-oh-'));
process.env.UKIT_UVE_SLOTS_DIR = odir;
const t0 = process.hrtime.bigint(); const reps = 20;
for (let i = 0; i < reps; i += 1) (await acquireSlot({ cap: 1, installHandlers: false })).release();
const overheadMs = Number(process.hrtime.bigint() - t0) / 1e6 / reps;
fs.rmSync(odir, { recursive: true, force: true });

const report = { generatedAt: new Date().toISOString(), platform: `${process.platform}/${process.arch}`, cpus: os.cpus().length, params: { jobMs: ms, allocMb: mb, coordinatedCap: 2 }, uncontendedLockOverheadMs: Number(overheadMs.toFixed(2)), results, limits: 'Synthetic jobs on a shared machine with other load: wall times and free-memory drops are noisy single runs, not statistics. macOS only; Linux/Windows unverified.' };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
