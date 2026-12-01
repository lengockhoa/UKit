// lifecycle.js — run records, process identity, and reconciliation of abandoned runs.
// A pgid is killed ONLY after start-time + cmdline verification against the run record.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { signalProcessTree, GROUP_KILL_SUPPORTED } from '../../../template_project/.claude/ukit/runtime/hook-process.mjs';
import { ownerStopGovernsStart } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { techPaths } from './store.js';

export const RUN_STATES = Object.freeze(['running', 'completed', 'failed', 'timeout', 'cancelled', 'cancelled-by-stop', 'abandoned']);
const TERMINAL = new Set(RUN_STATES.filter((s) => s !== 'running'));

export const newRunId = () => `run_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/** {start, command} from ps, or null when the pid does not exist / ps is unavailable. */
export function processIdentity(pid, { spawn = spawnSync } = {}) {
  if (!GROUP_KILL_SUPPORTED || !Number.isInteger(pid) || pid <= 0) return null;
  try {
    const r = spawn('ps', ['-o', 'lstart=', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, env: { PATH: process.env.PATH, LC_ALL: 'C' } });
    if (r.status !== 0 || !r.stdout?.trim()) return null;
    const line = r.stdout.split('\n')[0];
    // lstart is fixed width 24 chars ("Mon Dec  1 02:01:05 2026"); command follows
    return { start: line.slice(0, 24).trim(), command: line.slice(24).trim() };
  } catch { return null; }
}

const runFile = (projectRoot, runId) => path.join(techPaths(projectRoot).runs, `${runId}.json`);

async function writeRun(projectRoot, rec) {
  const file = runFile(projectRoot, rec.runId);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(rec, null, 1), { mode: 0o600 });
  await fs.rename(tmp, file);
  return rec;
}

export async function createRun(projectRoot, fields) {
  const rec = { runId: newRunId(), sessionId: 'manual', taskId: 'manual', launcherPid: process.pid, state: 'running', startedAt: new Date().toISOString(), ...fields };
  return writeRun(projectRoot, rec);
}

export async function readRun(projectRoot, runId) {
  try { return JSON.parse(await fs.readFile(runFile(projectRoot, runId), 'utf8')); } catch { return null; }
}

/** Update a run; a terminal state is never overwritten (no resurrect, no double report). */
export async function updateRun(projectRoot, runId, patch) {
  const cur = await readRun(projectRoot, runId);
  if (!cur) return null;
  if (TERMINAL.has(cur.state)) return cur;
  const next = { ...cur, ...patch };
  if (TERMINAL.has(next.state)) next.endedAt = new Date().toISOString();
  return writeRun(projectRoot, next);
}

export async function listRuns(projectRoot, { taskId } = {}) {
  let names = [];
  try { names = await fs.readdir(techPaths(projectRoot).runs); } catch { return []; }
  const out = [];
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    const rec = await readRun(projectRoot, n.slice(0, -5));
    if (rec && (!taskId || rec.taskId === taskId)) out.push(rec);
  }
  return out.sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** TERM -> grace -> KILL for a process group. Resolves once signalled (best effort). */
export async function killGroup(pid, { graceMs = 500, child = null } = {}) {
  if (!signalProcessTree(pid, 'SIGTERM')) { try { child?.kill('SIGTERM'); } catch { /* gone */ } }
  await sleep(graceMs);
  if (!signalProcessTree(pid, 'SIGKILL')) { try { child?.kill('SIGKILL'); } catch { /* gone */ } }
}

/**
 * reconcileRuns(projectRoot): for every `running` record whose launcher is dead, kill the child
 * group only if start time AND cmdline (containing the provider root) match; then mark the
 * record abandoned (or cancelled-by-stop under an active owner STOP). Never throws.
 */
export async function reconcileRuns(projectRoot, { identity = processIdentity, graceMs = 300 } = {}) {
  const report = [];
  for (const rec of await listRuns(projectRoot)) {
    if (rec.state !== 'running') continue;
    if (pidAlive(rec.launcherPid) && rec.launcherPid !== process.pid) {
      const lid = identity(rec.launcherPid);
      if (!rec.launcherStart || !lid || lid.start === rec.launcherStart) continue; // genuinely alive
    } else if (rec.launcherPid === process.pid) continue;
    let killed = false;
    let skippedKill = null;
    if (Number.isInteger(rec.pgid) && pidAlive(rec.pgid)) {
      const id = identity(rec.pgid);
      if (id && rec.childStart && id.start === rec.childStart && rec.providerRoot && id.command.includes(rec.providerRoot)) {
        await killGroup(rec.pgid, { graceMs });
        killed = true;
      } else skippedKill = 'identity-mismatch';
    }
    let stop = false;
    try { stop = await ownerStopGovernsStart(projectRoot, [rec.sessionId]); } catch { /* ignore */ }
    const state = stop ? 'cancelled-by-stop' : 'abandoned';
    await updateRun(projectRoot, rec.runId, { state, reconciledAt: new Date().toISOString(), killedGroup: killed });
    report.push({ runId: rec.runId, state, killed, skippedKill });
  }
  return report;
}
