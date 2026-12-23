#!/usr/bin/env node
// Repo-only: measures both sides of two speed statements of release 5.2.4 whose first figures were not kept as data.
//   node scripts/bench/uve-speed-claims.mjs --scratch <new dir> --out <json> [--reps 9] [--before v5.2.3]
// startup: one-file vitest project through the shipped compile-cache setting, with and without it, alternating.
// packing: the batch plan of the release before and of the current code over the same seeded durations; the time is computed, not run.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'); const FILE = 'template_project/.claude/ukit/index/test-batches.mjs';
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
/** Time of files on `width` lanes that take the next file as soon as they are free, longest first. */
export const onLanes = (ms, width) => { const l = Array(width).fill(0); for (const m of [...ms].sort((a, b) => b - a)) { l.sort((a, b) => a - b); l[0] += m; } return Math.max(...l); };
export function durations(n, seed) { let s = seed; const next = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; return Object.fromEntries(Array.from({ length: n }, (_, i) => [`t/f${i}.test.js`, { ms: Math.round(Math.exp(6 + next() * 3.5)), isolatedPeakMb: 150 }])); }
/** Extra time, in %, that ending every batch before the next starts costs over one queue shared by all files. */
export function tailLoss(engine, n, seed, workers) {
  const history = { files: durations(n, seed) }; const inv = engine.buildInventory({ files: Object.keys(history.files), tests: null }); const ms = (f) => history.files[f].ms;
  const batches = engine.planBatches(inv, { history, workers, batchFiles: engine.DEFAULTS.batchFiles }); const planned = batches.flatMap((b) => b.files); if (new Set(planned).size !== n || planned.length !== n) throw new Error('the plan does not hold every file once');
  return Math.round(1000 * (batches.reduce((a, b) => a + onLanes(b.files.map(ms), b.workers ?? 1), 0) / onLanes(planned.map(ms), workers) - 1)) / 10;
}

async function main() {
  const arg = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const out = path.resolve(arg('--out')); const S = path.resolve(arg('--scratch')); fs.mkdirSync(S); const before = arg('--before', 'v5.2.3'); const reps = Number(arg('--reps', '9'));
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120_000 }); const current = await import(pathToFileURL(path.join(ROOT, FILE)));
  const top = 'template_project/.claude/ukit'; for (const f of git('ls-tree', '-r', '--name-only', before, `${top}/`).trim().split('\n').filter((x) => /\.m?js$|\.json$/.test(x))) { const to = path.join(S, 'old', path.relative(top, f)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, git('show', `${before}:${f}`)); }
  const old = await import(pathToFileURL(path.join(S, 'old/index/test-batches.mjs')));
  const packing = []; for (const n of [300, 600, 1000]) for (const workers of [4, 8]) for (const seed of [7, 11, 23]) packing.push({ files: n, workers, seed, beforePct: tailLoss(old, n, seed, workers), afterPct: tailLoss(current, n, seed, workers) });

  const P = path.join(S, 'one'); fs.mkdirSync(P); fs.writeFileSync(path.join(P, 'package.json'), '{"type":"module"}\n'); fs.writeFileSync(path.join(P, 'a.test.js'), "import { it, expect } from 'vitest';\nit('a', () => expect(1).toBe(1));\n"); fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(P, 'node_modules'));
  const base = { PATH: process.env.PATH, HOME: S, TMPDIR: S }; const extra = current.compileCacheEnv({ root: P }, { name: 'vitest' }, {});
  const once = (env) => { const t = process.hrtime.bigint(); const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run'], { cwd: P, env, encoding: 'utf8', timeout: 120_000 }); if (r.status !== 0) throw new Error(r.stderr); return Number(process.hrtime.bigint() - t) / 1e6; };
  once(base); once({ ...base, ...extra }); // both sides start warm
  const startup = { without: [], with: [], loadBefore: Math.round(os.loadavg()[0] * 10) / 10 }; for (let i = 0; i < reps; i += 1) for (const side of i % 2 ? ['with', 'without'] : ['without', 'with']) startup[side].push(Math.round(once(side === 'with' ? { ...base, ...extra } : base)));
  startup.medianWithoutMs = median(startup.without); startup.medianWithMs = median(startup.with);
  const doc = { schema: 1, kind: 'uve-speed-claims', date: new Date().toISOString(), commit: git('rev-parse', 'HEAD').trim(), before, machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version }, note: 'startup was timed on a machine that was also doing other work; packing is computed from the plans, nothing ran', startup, packing };
  fs.writeFileSync(out, `${JSON.stringify(doc, null, 1)}\n`); console.log(JSON.stringify({ startup, packing }));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await main();
