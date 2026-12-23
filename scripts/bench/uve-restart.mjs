#!/usr/bin/env node
// What a verification costs after its processes were killed and after the whole system restarted, measured on the shipped commands.
// The state (index, stored results, run history) lives in one generated project; each phase is a process of its own and adds to the record:
//   node scripts/bench/uve-restart.mjs --root <project> --out <file> --phase prepare [--cases 2000]   cold run, then unchanged runs
//   … --phase killed      a changed run is killed with its whole process group while tests execute, then the same run starts again
//   … --phase leave       starts a changed run and returns while it is executing, for a restart that does not wait for it
//   … --phase restarted   unchanged run, unchanged run again, changed run. Refuses when the boot id is still the one of the phase before.
// Linux only: the kernel's boot id is what proves a restart.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { declareInputs, measure, openGate, prepare } from './uve-scale-run.mjs';
import { repoPrebuiltBin } from '../../template_project/.claude/ukit/index/uve.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const INDEX = path.join(HERE, 'template_project/.claude/ukit/index');
const arg = (name, fallback = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const boot = () => fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
const phase = arg('--phase'); const outFile = arg('--out'); const at = path.resolve(arg('--root') ?? '');
if (process.platform !== 'linux' || !outFile || !arg('--root') || !['prepare', 'killed', 'leave', 'restarted'].includes(phase)) { console.error('usage (Linux): uve-restart.mjs --root <project> --out <file> --phase prepare|killed|leave|restarted'); process.exit(2); }
const home = `${at}-home`; fs.mkdirSync(home, { recursive: true });
const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), UKIT_NATIVE_BIN: repoPrebuiltBin(HERE) ?? '' };
if (!env.UKIT_NATIVE_BIN) throw new Error('no native program for this machine');
// The gate record is signed with the key of the home folder, so this process has to write it with the same home as the runs that read it.
process.env.HOME = home; process.env.USERPROFILE = home;
const RUN = [path.join(INDEX, 'test-batches.mjs'), 'run', '--changed', '--json', '--root', at, '--workers', '2'];
const stdout = `${at}-out`;

const doc = phase === 'prepare'
  ? { schema: 1, kind: 'uve-restart', date: new Date().toISOString(), machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version, kernel: os.release(), virtual: spawnSync('systemd-detect-virt', { encoding: 'utf8', timeout: 10_000 }).stdout?.trim() ?? null }, phases: [] }
  : JSON.parse(fs.readFileSync(outFile, 'utf8'));
const last = doc.phases.at(-1); const now = { phase, bootId: boot(), uptimeS: Math.round(os.uptime()), startedAt: new Date().toISOString(), runs: [] };
if (phase === 'restarted' ? last.bootId === now.bootId : last && last.bootId !== now.bootId) throw new Error(`boot id ${now.bootId} does not fit phase ${phase} after ${last.phase}`);

/** One index refresh and one verification, each with its wall time, CPU, memory and disk traffic. */
const verify = async (name, changed = []) => {
  const index = await measure([path.join(INDEX, 'refresh-index.mjs'), '--root', at, ...(changed.length ? ['--changed', changed.join(',')] : [])], at, env, stdout);
  const run = await measure(RUN, at, env, stdout); const b = JSON.parse(fs.readFileSync(stdout, 'utf8'));
  now.runs.push({ name, changed, index, run, verdict: b.verdict, error: b.error ?? null, files: b.plan?.counts ?? null, casesRun: b.counts?.passed ?? 0, forcedAll: b.plan?.forcedAll ?? null, gateOpen: b.selection?.gateOpen ?? null });
  if (b.selection?.gateOpen !== true) throw new Error(`the selection gate is closed, so nothing could be reused: ${b.selection?.gateReason ?? 'no reason given'}`);
  console.error(`[restart] ${phase} ${name}: ${b.verdict} ${b.counts?.passed ?? 0} cases, ${index.wallMs} + ${run.wallMs} ms`);
};
const git = (...a) => { const r = spawnSync('git', a, { cwd: at, encoding: 'utf8', timeout: 600_000 }); if (r.status !== 0) throw new Error(r.stderr); };
const core = 'src/core/util0.js';
/** A new export in the shared core, so that most test files have to run again. */
const change = () => { fs.appendFileSync(path.join(at, core), `export const more${Date.now()} = 1;\n`); };
/** Starts the changed run and returns once test processes are working. */
const begin = async () => {
  spawnSync('sync', { timeout: 120_000 });
  const c = spawn(process.execPath, RUN, { cwd: at, env, stdio: 'ignore', detached: true }); let ended = false; c.on('exit', () => { ended = true; });
  const busy = () => spawnSync('ps', ['-eo', 'pgid=,args='], { encoding: 'utf8', timeout: 10_000 }).stdout.split('\n').filter((l) => /vitest/.test(l)).length;
  for (let i = 0; i < 1200 && !ended && busy() < 2; i += 1) await new Promise((r) => { setTimeout(r, 50); });
  await new Promise((r) => { setTimeout(r, 1500); });
  if (ended) throw new Error('the run was over before it could be interrupted'); c.unref();
  return { pid: c.pid, vitestProcesses: busy() };
};

if (phase === 'prepare') {
  const { gen } = prepare(at, Number(arg('--cases', '2000'))); declareInputs(at); await openGate(at); git('add', '-A'); git('commit', '-qm', 'base');
  doc.project = { cases: Number(arg('--cases', '2000')), testFiles: gen.files, modules: gen.modules };
  await verify('cold'); await verify('unchanged'); await verify('unchanged-again');
} else if (phase === 'leave') { change(); now.interrupted = await begin(); }
else if (phase === 'killed') {
  change(); now.interrupted = await begin(); const t = performance.now();
  process.kill(-now.interrupted.pid, 'SIGKILL'); now.killMs = +(performance.now() - t).toFixed(1);
  // workers have process groups of their own: whatever still works in this project is killed as well
  const left = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', timeout: 10_000 }).stdout.split('\n').map((l) => /^\s*(\d+) (.*)$/.exec(l)).filter((m) => m?.[2].includes(at) && !m[2].includes('uve-restart.mjs'));
  for (const [, pid] of left) try { process.kill(Number(pid), 'SIGKILL'); } catch { /* ended by itself */ }
  now.strayKilled = left.length;
  await verify('after-kill', [core]); await verify('unchanged');
} else {
  await verify('first-after-restart', last.phase === 'leave' ? [core] : []); await verify('unchanged'); change(); await verify('shared-core-change', [core]);
}
doc.phases.push(now); fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 1)}\n`); spawnSync('sync', { timeout: 120_000 });
process.exit(now.runs.every((r) => r.verdict === 'PASS') ? 0 : 1);
