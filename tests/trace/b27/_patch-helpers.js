// Shared helpers for the b27 lane C safe-patch tests (no test cases): temp project, barrier-released multi-process race
// over the real safe-patch module, and a spawn of the real safe-patch CLI.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const SAFE_PATCH = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'safe-patch.mjs');
const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), '_patch-child.mjs');

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const makeTmp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const poll = async (cond, ms = 20000) => { const end = Date.now() + ms; while (!cond()) { if (Date.now() > end) throw new Error('timeout'); await sleep(10); } };

/** Start one child per spec (all blocked on a barrier file). Returns { release(), results() }. */
export async function startRace(root, specs, env = {}) {
  const barrier = makeTmp('ukit-b27-barrier-');
  const procs = [];
  const done = specs.map((spec, idx) => new Promise((resolve, reject) => {
    const payload = JSON.stringify({ root, barrier, idx, ...spec });
    const p = spawn(process.execPath, [CHILD, payload], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
    procs.push(p);
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => {
      try { resolve(JSON.parse(out.trim().split('\n').pop())); } catch { reject(new Error(`child ${idx} exit ${code}: ${err || out}`)); }
    });
  }));
  try { await poll(() => specs.every((_, i) => fs.existsSync(path.join(barrier, `ready-${i}`)))); } catch (e) { for (const p of procs) p.kill(); await Promise.allSettled(done); throw e; }
  return {
    release: () => fs.writeFileSync(path.join(barrier, 'go'), '1'),
    results: () => Promise.all(done),
    cleanup: () => fs.rmSync(barrier, { recursive: true, force: true }),
  };
}

export async function race(root, specs, env) {
  const r = await startRace(root, specs, env);
  r.release();
  try { return await r.results(); } finally { r.cleanup(); }
}

/** Run the real safe-patch CLI (the same entry a user/agent runs). */
export function cli(root, args, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [SAFE_PATCH, ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, ...env } });
    let stdout = ''; let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
}
