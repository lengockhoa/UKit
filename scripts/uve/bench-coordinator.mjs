#!/usr/bin/env node
// Bench: N concurrent synthetic "projects" run short CPU+alloc jobs, uncontrolled vs coordinated (uve-slots).
// Usage: node scripts/uve/bench-coordinator.mjs [--out file] [--ms 400] [--mb 150]
// Child mode (internal): --child <coordinated 0|1> <slotsDir> <ms> <mb>
import { spawn } from 'node:child_process';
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
