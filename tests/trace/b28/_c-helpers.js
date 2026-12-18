// Shared helpers for the b28 lane C tests (no test cases here): temp dirs, a barrier-released
// child fleet for REAL cross-process concurrency, and small process shims.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const ROUTE_TASK_CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
export const GUARD_CLI = path.join(REPO, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');

const dirs = [];
export const mkTmp = (prefix = 'ukit-b28c-') => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
};
export const cleanTmp = () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); };

const poll = async (cond, ms = 20000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('barrier timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
};

/**
 * One OS process per job; every child blocks on the barrier file until all children have
 * loaded their module, then all are released together (real overlap, never in-process).
 * `childScript` receives <barrier> <index> and does the work itself.
 */
export async function raceChildren(childScript, jobs, { timeoutMs = 60000 } = {}) {
  const barrier = mkTmp('ukit-b28-barrier-');
  const procs = [];
  const kids = jobs.map((job, i) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [childScript, barrier, String(i), JSON.stringify(job)], {
      cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'],
    });
    procs.push(p);
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err, index: i }));
  }));
  try {
    await poll(() => jobs.every((_, i) => fs.existsSync(path.join(barrier, `ready-${i}`))));
    fs.writeFileSync(path.join(barrier, 'go'), '1');
  } catch (e) {
    for (const p of procs) p.kill();
    await Promise.allSettled(kids);
    throw e;
  }
  const results = await Promise.race([
    Promise.all(kids),
    new Promise((resolve) => setTimeout(() => {
      for (const p of procs) p.kill();
      resolve(kids.map((k, i) => ({ code: 'timeout', out: '', err: `child ${i} timed out`, index: i })));
    }, timeoutMs)),
  ]);
  return results.map((r) => {
    if (typeof r.out !== 'string' || !r.out.trim()) return { ...r, job: jobs[r.index] };
    try { return { ...r, job: jobs[r.index], body: JSON.parse(r.out) }; } catch { return { ...r, job: jobs[r.index] }; }
  });
}

/** execFile wrapper for short finite child runs. */
export const runNode = (script, args, cwd = REPO, env = {}) => new Promise((resolve) => {
  execFile(process.execPath, [script, ...args], { cwd, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0), stdout, stderr }));
});
