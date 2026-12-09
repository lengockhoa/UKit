#!/usr/bin/env node
// UVE 780 bench: fixture-affinity batching vs file-level isolation vs conventional framework execution (plain vitest run),
// on one synthetic project (scripts/bench/uve-scale.mjs generate), interleaved arms, N reps.
// Usage: node scripts/bench/uve-affinity-arms.mjs [--cases 2000] [--reps 3] [--out file]
// Every number is measured wall-clock on this host; nothing is extrapolated.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { generate } from './uve-scale.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const CASES = Number(arg('--cases', 2000));
const REPS = Number(arg('--reps', 3));
const OUT = arg('--out', path.join(ROOT, 'docs/release/evidence/uve-affinity-arms.json'));
const CLI = path.join(ROOT, 'template_project/.claude/ukit/index/test-batches.mjs');
const VITEST = path.join(ROOT, 'node_modules/vitest/vitest.mjs');
const TIMEOUT = 20 * 60 * 1000;

const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-arms-'));
generate(proj, CASES);
if (!fs.existsSync(path.join(proj, 'node_modules'))) fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(proj, 'node_modules'));

const ARMS = {
  'plain-vitest': () => [process.execPath, [VITEST, 'run', '--reporter=dot']],
  'file-isolation': () => [process.execPath, [CLI, 'run', '--framework', 'vitest', '--root', proj, '--no-fixture-affinity', '--no-persistent-workers', '--json']],
  'fixture-affinity': () => [process.execPath, [CLI, 'run', '--framework', 'vitest', '--root', proj, '--fixture-affinity', '--no-persistent-workers', '--json']],
};
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

const runs = [];
const names = Object.keys(ARMS);
for (let r = 0; r < REPS; r += 1) {
  const order = r % 2 ? [...names].reverse() : names;
  for (const arm of order) {
    const [cmd, args] = ARMS[arm]();
    const t0 = Date.now();
    const res = spawnSync(cmd, args, { cwd: proj, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 256 * 1024 * 1024 });
    const wallMs = Date.now() - t0;
    let verdict = res.status === 0 ? 'PASS' : 'FAIL'; let counts = null;
    if (arm !== 'plain-vitest') { try { const j = JSON.parse(res.stdout); verdict = j.verdict; counts = j.counts; } catch { verdict = 'NO-JSON'; } }
    runs.push({ rep: r, arm, wallMs, exit: res.status, signal: res.signal, verdict, counts });
    console.error(`rep${r} ${arm} ${wallMs}ms ${verdict}`);
  }
}
const arms = Object.fromEntries(names.map((a) => { const g = runs.filter((x) => x.arm === a); const w = g.map((x) => x.wallMs); return [a, { medianMs: median(w), minMs: Math.min(...w), maxMs: Math.max(...w), verdicts: g.map((x) => x.verdict) }]; }));
const report = {
  generatedAt: new Date().toISOString(),
  host: { cpu: os.cpus()[0]?.model ?? null, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), platform: `${process.platform}/${process.arch}`, node: process.version },
  params: { casesPerProject: CASES, reps: REPS, interleaved: true, workload: 'scripts/bench/uve-scale.mjs synthetic project (shared JSON fixtures)' },
  arms, runs,
  limits: 'single host, synthetic project, wall-clock only; arms run sequentially so OS cache state differs slightly between arms.',
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
fs.rmSync(proj, { recursive: true, force: true });
console.log(JSON.stringify(arms, null, 2));
