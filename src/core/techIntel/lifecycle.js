// lifecycle.js — run records, process identity, and reconciliation of abandoned runs.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { GROUP_KILL_SUPPORTED } from '../../../template_project/.claude/ukit/runtime/hook-process.mjs';
import { procProbe } from '../../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';
import { ownerStopGovernsStart } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { techPaths } from './store.js';

export const RUN_STATES = Object.freeze(['running', 'completed', 'failed', 'timeout', 'cancelled', 'cancelled-by-stop', 'abandoned']);
const TERMINAL = new Set(RUN_STATES.filter((s) => s !== 'running'));

export const newRunId = () => `run_${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

/**
 * {start, command}, or null when the pid does not exist / ps is unavailable. On Linux start comes from /proc: ps derives it
 * from the wall clock there, so setting the clock would make a live launcher look like another process.
 */
export function processIdentity(pid, { spawn = spawnSync, proc = process.platform === 'linux' && spawn === spawnSync ? procProbe : null } = {}) {
  if (!GROUP_KILL_SUPPORTED || !Number.isInteger(pid) || pid <= 0) return null;
  const viaProc = proc?.(pid);
  if (viaProc?.exists === false) return null;
  try {
    const r = spawn('ps', ['-o', 'lstart=', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, env: { PATH: process.env.PATH, LC_ALL: 'C' } });
    if (r.status !== 0 || !r.stdout?.trim()) return viaProc?.start ? { start: viaProc.start, command: '' } : null; // the ps of Alpine has no -p
    const line = r.stdout.split('\n')[0];
    // lstart is fixed width 24 chars ("Mon Dec  1 02:01:05 2026"); command follows
    return { start: viaProc?.start || line.slice(0, 24).trim(), command: line.slice(24).trim() };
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

/**
 * reconcileRuns(projectRoot): mark every `running` record whose launcher process is gone as
 * abandoned (or cancelled-by-stop under an active owner STOP). Recon runs in-process, so there is
 * no child group to kill. Never throws.
 */
export async function reconcileRuns(projectRoot, { identity = processIdentity } = {}) {
  const report = [];
  for (const rec of await listRuns(projectRoot)) {
    if (rec.state !== 'running') continue;
    if (rec.launcherPid === process.pid) continue;
    if (pidAlive(rec.launcherPid)) {
      const lid = identity(rec.launcherPid);
      // genuinely alive, or recorded in the other notation (an older version): the two cannot be compared, so never call it gone
      if (!rec.launcherStart || !lid || lid.start === rec.launcherStart || lid.start.startsWith('proc:') !== rec.launcherStart.startsWith('proc:')) continue;
    }
    let stop = false;
    try { stop = await ownerStopGovernsStart(projectRoot, [rec.sessionId]); } catch { /* ignore */ }
    const state = stop ? 'cancelled-by-stop' : 'abandoned';
    await updateRun(projectRoot, rec.runId, { state, reconciledAt: new Date().toISOString() });
    report.push({ runId: rec.runId, state });
  }
  return report;
}
