#!/usr/bin/env node
// Controlled experiment: full cold run vs shared-core selected run (file list as argv), alternating, N reps.
// Usage: node scripts/bench/uve-shared-core.mjs --sizes 25000,50000 --reps 3 [--variants full,selected,pattern,chunked] [--out file]
// macOS only (/usr/bin/time -l for peak RSS). Writes to the OS tmp dir by default so a re-run never overwrites the
// committed evidence; the committed JSON merges several runs and adds the hand-recorded `machine`/`pattern50k` keys.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generate, selectTests } from './uve-scale.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BASE = process.env.UVE_SCALE_BASE || path.join(os.tmpdir(), 'ukit-uve-shared-core');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SIZES = arg('--sizes', '25000,50000').split(',').map(Number);
const REPS = Number(arg('--reps', '3'));
const VARIANTS = arg('--variants', 'full,selected').split(',');
const OUT = arg('--out', path.join(os.tmpdir(), 'uve-shared-core-result.json'));
const VITEST = path.join(ROOT, 'node_modules/.bin/vitest');

function timed(args, cwd) {
  const t0 = performance.now();
  const r = spawnSync('/usr/bin/time', ['-l', VITEST, ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 25 * 60 * 1000 });
  const wallS = (performance.now() - t0) / 1000; const err = r.stderr ?? '';
  const num = (re) => { const m = err.match(re); return m ? Number(m[1]) : 0; };
  return { wallS: +wallS.toFixed(1), cpuS: +(num(/([\d.]+)\s+user/) + num(/([\d.]+)\s+sys/)).toFixed(1), peakRssMB: Math.round(num(/(\d+)\s+maximum resident set size/) / 1048576), status: r.status };
}
const base = ['run', '--config', 'vitest.config.js'];
const runVariant = (v, dir, sel) => {
  if (v === 'full') return timed(base, dir);
  if (v === 'selected') return timed([...base, ...sel], dir);
  if (v === 'pattern') return timed([...base, 'tests/'], dir); // single filter covering the selection
  if (v === 'chunked') { // 4 sequential chunks of the list
    const n = 4, size = Math.ceil(sel.length / n); const agg = { wallS: 0, cpuS: 0, peakRssMB: 0, status: 0 };
    for (let i = 0; i < n; i++) { const r = timed([...base, ...sel.slice(i * size, (i + 1) * size)], dir); agg.wallS += r.wallS; agg.cpuS += r.cpuS; agg.peakRssMB = Math.max(agg.peakRssMB, r.peakRssMB); agg.status ||= r.status; }
    agg.wallS = +agg.wallS.toFixed(1); agg.cpuS = +agg.cpuS.toFixed(1); return agg;
  }
  throw new Error(v);
};
const out = { date: '2026-12-08', node: process.version, os: `${os.type()} ${os.release()}`, reps: REPS, variants: VARIANTS, results: [] };
for (const total of SIZES) {
  const dir = path.join(BASE, `p${total}`);
  generate(dir, total);
  const imports = JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/imports.json'), 'utf8'));
  const sel = selectTests(imports, ['src/core/util0.js']);
  const runs = [];
  for (let i = 0; i < REPS; i++) for (const v of VARIANTS) { const r = runVariant(v, dir, sel); runs.push({ rep: i + 1, variant: v, ...r }); console.log(total, i + 1, v, JSON.stringify(r)); }
  out.results.push({ totalCases: total, testFiles: total / 20, selectedFiles: sel.length, runs });
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + '\n');
  fs.rmSync(dir, { recursive: true, force: true });
}
