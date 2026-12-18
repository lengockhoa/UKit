#!/usr/bin/env node
// UVE 795: measure the release critical path (wall clock of `yarn release:verify`, plus the per-phase timeline from its
// result.json) independently from the total CPU-seconds it consumed (user+sys of the whole reaped process tree,
// via POSIX `/usr/bin/time -p`). Usage: node scripts/bench/release-wall-vs-cpu.mjs --root <release worktree> [--out file]
// POSIX only (macOS/Linux). Writes a JSON artifact; it never changes the release gate itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const target = path.resolve(arg('--root', ROOT));
const OUT = arg('--out', path.join(ROOT, 'docs/release/evidence/release-wall-vs-cpu.json'));
if (process.platform === 'win32') { console.error('POSIX only'); process.exit(2); }

const t0 = Date.now();
const res = spawnSync('/usr/bin/time', ['-p', process.execPath, 'scripts/release/verify-release.mjs'], {
  cwd: target, encoding: 'utf8', timeout: 60 * 60 * 1000, maxBuffer: 256 * 1024 * 1024, env: { ...process.env, UKIT_HANDOFF_DEPS_ROOT: target },
});
const wallMs = Date.now() - t0;
const num = (k) => { const m = new RegExp(`^${k}\\s+([\\d.]+)`, 'm').exec(res.stderr ?? ''); return m ? Number(m[1]) : null; };
const user = num('user'); const sys = num('sys');
const runDir = /run evidence (\S+)/.exec(res.stdout ?? '')?.[1] ?? null;
let phases = []; let result = null; let candidate = null;
try {
  const r = JSON.parse(fs.readFileSync(path.join(runDir, 'result.json'), 'utf8'));
  result = r.result; candidate = r.candidate;
  phases = (r.phases ?? []).filter(Boolean).map((p) => ({ label: p.label, elapsedMs: p.elapsedMs, startedAt: p.startedAt, finishedAt: p.finishedAt }));
} catch { /* reported as null below */ }
const sumPhaseMs = phases.reduce((a, p) => a + (p.elapsedMs ?? 0), 0);
const report = {
  generatedAt: new Date().toISOString(),
  host: { cpu: os.cpus()[0]?.model ?? null, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), platform: `${process.platform}/${process.arch}`, node: process.version },
  candidate, result, exit: res.status,
  criticalPathWallMs: wallMs,
  cpuSeconds: user != null && sys != null ? Math.round((user + sys) * 10) / 10 : null,
  cpuUserSeconds: user, cpuSysSeconds: sys,
  sumOfPhaseWallMs: sumPhaseMs,
  parallelism: { cpuToWall: user != null && sys != null ? Math.round(((user + sys) * 1000 / wallMs) * 100) / 100 : null, phaseOverlap: wallMs ? Math.round((sumPhaseMs / wallMs) * 100) / 100 : null },
  phases,
  method: '/usr/bin/time -p around node scripts/release/verify-release.mjs: real = critical path; user+sys = CPU of every reaped descendant. Per-phase wall from result.json.',
  limits: 'single run on one host; CPU of descendants that are not reaped through the tree (detached daemons) is not counted.',
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ result, criticalPathWallMs: wallMs, cpuSeconds: report.cpuSeconds, parallelism: report.parallelism }, null, 2));
