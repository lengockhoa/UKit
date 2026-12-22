// Lane 1 helpers (no test cases): the b27 fixture repo plus a private snapshot directory, driving the shipped CLI.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CLI, repo } from '../b27/_uve-fixture.js';

export async function project(files, opts) {
  const p = await repo(files, opts);
  p.snaps = path.join(p.home, 'snaps');
  p.env.UKIT_UVE_SNAPSHOTS_DIR = p.snaps;
  p.storage = path.join(p.root, '.ukit', 'storage', 'test-batches');
  p.config = (o) => { fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit', 'storage', 'test-batches.json'), JSON.stringify(o)); };
  p.runDir = (body) => path.join(p.root, body.runDir);
  p.candidate = (body) => JSON.parse(fs.readFileSync(path.join(p.runDir(body), 'candidate.json'), 'utf8'));
  p.snapshots = () => (fs.existsSync(p.snaps) ? fs.readdirSync(p.snaps) : []);
  p.worktrees = () => p.git('worktree', 'list', '--porcelain').stdout.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9));
  /** Background CLI run: { child, done: Promise<{status, signal, body}> }. */
  p.start = (args, env = {}) => {
    const child = spawn(process.execPath, [CLI, ...args, '--json', '--root', p.root], { cwd: p.root, env: { ...process.env, ...p.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.resume();
    const done = new Promise((r) => child.on('close', (status, signal) => { let body = null; try { body = JSON.parse(out); } catch { /* killed */ } r({ status, signal, body, out }); }));
    return { child, done };
  };
  return p;
}

export async function until(fn, ms = 60_000) {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error('condition not met in time'); await new Promise((r) => setTimeout(r, 25)); }
}

/** Every regular file below dir, as [path, text]. */
export function texts(dir) {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const f = path.join(e.parentPath ?? e.path, e.name); return [f, fs.readFileSync(f, 'utf8')]; });
}
