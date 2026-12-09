// V5-08: verifiable host identity of a background job's OS process (Codex has no host task ids).
//   processIdentity(pid, {probe?}) -> {pid, start, status:'verified'} | {pid, start:null, status:'unknown'}
//       start = the `ps -o lstart=` text of the process (POSIX ps, macOS + Linux). win32 and failed probes are UNKNOWN, never guessed.
//   processLiveness(proc, {probe?}) -> 'alive' | 'dead' | 'reused' | 'unknown'
//       dead = no such pid; reused = pid alive but its start time differs from the recorded one (a different process);
//       unknown = no verified identity recorded, or the probe cannot tell. UNKNOWN is never reported as alive or dead.
import { spawnSync } from 'node:child_process';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// probe(pid) -> {exists:boolean, start:string|null}; exists:null = cannot tell.
export function psProbe(pid) {
  if (process.platform === 'win32' || !Number.isInteger(pid) || pid <= 0) return { exists: null, start: null };
  try {
    const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 });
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
