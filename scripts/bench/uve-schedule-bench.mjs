#!/usr/bin/env node
// Two measurements of the shipped runner on generated vitest projects.
//   schedule: three projects verified (a) one after the other with one worker, (b) all at once with a fixed worker count and no
//     coordination, (c) all at once under the shared queue and the machine-wide worker budget.
//   batches: one project in batches of 2 and of 24 files, cold (no record of an earlier run), warm, and with files
//     that share an expensive helper.
// Arms alternate within each round, so load from other work hits all of them. macOS and Linux.
//   node scripts/bench/uve-schedule-bench.mjs --scratch <new dir> --out <file> [--reps 3]
// --real <dir>,<dir>,... schedules different existing projects (copies, all their own tests) instead, and leaves the batches out.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readMemory } from '../../template_project/.claude/ukit/index/uve-slots.mjs';
import { CAN_COST } from './process-cost.mjs';
import { measure } from './uve-scale-run.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNNER = path.join(HERE, 'template_project/.claude/ukit/index/test-batches.mjs');
export const WORKERS = 8; export const FILES = 24; export const CASES = 4;
const arg = (name, fallback = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };

/** 24 files of 4 cases: every other file computes for 100 ms a case, the rest wait for 100 ms. `shared`: all import a helper that costs 400 ms per process. */
export function project(root, { shared = false, coordinated = false } = {}) {
  const write = (f, s) => { const p = path.join(root, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
  write('package.json', '{"name":"bench","type":"module"}\n'); write('vitest.config.js', "export default { test: { include: ['tests/*.test.js'] } };\n");
  write('tests/helpers/db.js', 'const end = performance.now() + 400; while (performance.now() < end);\nexport const db = { rows: 3 };\n');
  for (let i = 0; i < FILES; i += 1) {
    const body = i % 2 ? 'const end = performance.now() + 100; while (performance.now() < end);' : 'await new Promise((r) => setTimeout(r, 100));';
    write(`tests/f${i}.test.js`, `import { it, expect } from 'vitest';\n${shared ? "import { db } from './helpers/db.js';\n" : 'const db = { rows: 3 };\n'}${Array.from({ length: CASES }, (_, c) => `it('case ${c}', async () => { ${body} expect(db.rows).toBe(3); });`).join('\n')}\n`);
  }
  write('.ukit/storage/config.json', JSON.stringify({ uve: { resourceCoordinator: coordinated } }));
  fs.symlinkSync(path.join(HERE, 'node_modules'), path.join(root, 'node_modules'));
  return root;
}

/** A copy of an existing project with its installed packages. */
export function copyReal(dir, root, { coordinated = false } = {}) {
  fs.cpSync(dir, root, { recursive: true, verbatimSymlinks: true, filter: (f) => !['.ukit', '.cache'].includes(path.relative(dir, f)) });
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ uve: { resourceCoordinator: coordinated } }));
  return root;
}

const runOne = (root, args, env) => new Promise((resolve) => {
  const started = performance.now(); const startedAt = Date.now(); let out = '';
  const child = spawn(process.execPath, [RUNNER, 'run', '--json', '--root', root, ...args], { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
  child.stdout.on('data', (d) => { out += d; });
  child.on('close', (status) => { let b = {}; try { b = JSON.parse(out); } catch { /* reported as no verdict */ } resolve({ startedAt, status, verdict: b.verdict ?? null, passed: b.counts?.passed ?? null, workers: b.workers ?? null, lease: b.workerLease?.reason ?? null, batches: b.batchDetail?.length ?? null, readyMs: Math.round(performance.now() - started), timing: b.timing ?? null }); });
});

/** One arm in its own process, so that `measure` sees its whole tree: prints one JSON line. */
async function drive(spec) {
  let low = readMemory(); const rank = { normal: 0, warn: 1, critical: 2 }; let pressure = low.pressure;
  const look = setInterval(() => { const m = readMemory(); if (m.availableMb < low.availableMb) low = m; if ((rank[m.pressure] ?? 0) > (rank[pressure] ?? 0)) pressure = m.pressure; }, 500);
  const began = performance.now(); const runs = [];
  if (spec.together) runs.push(...await Promise.all(spec.roots.map((r, i) => runOne(r, spec.args, spec.shared ? {} : { UKIT_UVE_SLOTS_DIR: path.join(process.env.HOME, `alone${i}`) }))));
  else for (const r of spec.roots) { const at = performance.now() - began; const x = await runOne(r, spec.args, {}); runs.push({ ...x, readyMs: Math.round(at + x.readyMs) }); }
  clearInterval(look); console.log(JSON.stringify({ runs, lowestAvailableMb: low.availableMb, worstPressure: pressure }));
}

if (process.argv[2] === '--drive') await drive(JSON.parse(process.argv[3]));
else if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const scratch = arg('--scratch'); const outFile = arg('--out'); const reps = Number(arg('--reps', '3'));
  if (!scratch || !outFile || !CAN_COST || fs.existsSync(scratch)) { console.error('usage (macOS, Linux): uve-schedule-bench.mjs --scratch <new dir> --out <file> [--reps 3] [--real <dir>,<dir>]'); process.exit(2); }
  fs.mkdirSync(path.join(scratch, 'home'), { recursive: true }); const base = fs.realpathSync(scratch); const home = path.join(base, 'home');
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') };
  const arm = async (spec) => {
    const out = path.join(base, 'out'); const cost = await measure([fileURLToPath(import.meta.url), '--drive', JSON.stringify(spec)], base, env, out);
    return { ...cost, ...JSON.parse(fs.readFileSync(out, 'utf8')) };
  };
  const real = (arg('--real') ?? '').split(',').filter(Boolean).map((d) => fs.realpathSync(d));
  const trio = (name, coordinated) => real.length ? real.map((d) => copyReal(d, path.join(base, `${name}-${path.basename(d)}`), { coordinated })) : [0, 1, 2].map((i) => project(path.join(base, `${name}${i}`), { coordinated }));
  const schedule = { sequential: { roots: trio('s', false), args: ['--workers', '1'] }, fixed: { roots: trio('f', false), args: ['--workers', String(WORKERS)], together: true }, scheduler: { roots: trio('c', true), args: ['--workers', String(WORKERS)], together: true, shared: true } };
  const plain = project(path.join(base, 'plain')); const shared = project(path.join(base, 'shared'), { shared: true });
  const forget = (root) => fs.rmSync(path.join(root, '.ukit/storage/test-batches'), { recursive: true, force: true }); // vitest 2 keeps no transform cache of its own
  const doc = { schema: 1, kind: 'uve-schedule-bench', date: new Date().toISOString(), machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version }, project: { files: FILES, cases: FILES * CASES }, workersAsked: WORKERS, note: 'generated projects on a machine that was also doing other work (loadBefore); arms alternate within a round', schedule: [], batches: [] };
  const save = () => fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 1)}\n`);
  for (let rep = 1; rep <= reps; rep += 1) {
    const names = Object.keys(schedule); if (rep % 2 === 0) names.reverse();
    for (const name of names) { const r = await arm(schedule[name]); doc.schedule.push({ rep, arm: name, ...r }); save(); console.error(`[schedule] ${rep} ${name}: ${r.wallMs} ms, ${r.cpuS} s CPU, ${r.runs.map((x) => x.verdict)}`); }
    for (const size of real.length ? [] : rep % 2 ? [2, FILES] : [FILES, 2]) for (const scene of ['cold', 'warm', 'shared-fixture']) {
      const root = scene === 'shared-fixture' ? shared : plain; if (scene !== 'warm') forget(root);
      const r = await arm({ roots: [root], args: ['--batch-files', String(size)] }); doc.batches.push({ rep, batchFiles: size, scene, ...r }); save(); console.error(`[batches] ${rep} ${size} ${scene}: ${r.wallMs} ms, ${r.cpuS} s CPU, ${r.runs[0].verdict}`);
    }
  }
}
