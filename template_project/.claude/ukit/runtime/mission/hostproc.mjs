// V5-08: verifiable host identity of a background job's OS process (Codex has no host task ids).
//   processIdentity(pid, {probe?}) -> {pid, start, status:'verified'} | {pid, start:null, status:'unknown'}
//       start = the `ps -o lstart=` text of the process (POSIX ps, macOS + Linux). win32 and failed probes are UNKNOWN, never guessed.
//   processLiveness(proc, {probe?}) -> 'alive' | 'dead' | 'reused' | 'unknown'
//       dead = no such pid; reused = pid alive but its start time differs from the recorded one (a different process);
//       unknown = no verified identity recorded, or the probe cannot tell. UNKNOWN is never reported as alive or dead.
import { spawnSync } from 'node:child_process';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// probe(pid) -> {exists:boolean, start:string|null}; exists:null = cannot tell.
export function psProbe(pid, env = null) {
  if (process.platform === 'win32' || !Number.isInteger(pid) || pid <= 0) return { exists: null, start: null };
  try {
    const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000, ...(env ? { env: { ...process.env, ...env } } : {}) });
    if (r.error || r.status === null) return { exists: null, start: null };
    const start = clean(r.stdout);
    if (r.status === 0 && start) return { exists: true, start };
    return { exists: r.status === 1 ? false : null, start: null }; // ps exits 1 when no process matches
  } catch { return { exists: null, start: null }; }
}

export function processIdentity(pid, { probe = psProbe } = {}) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return null;
  const p = probe(n);
  return p.exists && p.start ? { pid: n, start: p.start, status: 'verified' } : { pid: n, start: null, status: 'unknown' };
}

export function processLiveness(proc, { probe = psProbe } = {}) {
  if (!proc || proc.status !== 'verified' || !proc.start || !Number.isInteger(proc.pid)) return 'unknown';
  const p = probe(proc.pid);
  if (p.exists === null) return 'unknown';
  if (!p.exists) return 'dead';
  if (!p.start) return 'unknown';
  return p.start === proc.start ? 'alive' : 'reused';
}

// V5-04 #202: the agent host (Claude Code or omp) a hook runs under: the nearest ancestor process that is one, found by its command.
// Its workers live inside it, so a host proven gone ends them. Only pid + start time are returned, never the command text.
// null = no recognised host in the chain, win32, or a failed probe: the caller must then assume the worker may still be alive.
const AGENT_HOST = /^(?:\S*\/)?(?:claude|omp)(?:\s|$)|^(?:\S*\/)?(?:node|bun)\s+(?:\S+\s+)*?\S*\/(?:claude|omp)(?:\.m?js)?(?:\s|$)|^\S*\/claude\/versions\/[\d.]+(?:\s|$)/;
// The start time is text in the reader's locale and time zone; a resumed terminal may have another one, so both are fixed here.
const FIXED = { LC_ALL: 'C', TZ: 'UTC' };
export const hostProbe = (pid) => psProbe(pid, FIXED);
export function agentHostProcess(from = process.ppid) {
  if (process.platform === 'win32') return null;
  try {
    for (let pid = from, n = 0; pid > 1 && n < 8; n += 1) {
      const r = spawnSync('ps', ['-ww', '-o', 'ppid=,args=', '-p', String(pid)], { encoding: 'utf8', timeout: 1000 });
      const m = r.status === 0 && r.stdout.trim().match(/^(\d+)\s+([\s\S]*)$/);
      if (!m) return null;
      if (AGENT_HOST.test(m[2])) { const id = processIdentity(pid, { probe: hostProbe }); return id?.status === 'verified' ? id : null; }
      pid = Number(m[1]);
    }
  } catch { /* unknown */ }
  return null;
}
