// Shared fixture for the V5-04 landing/cleanup proofs: a real git common repo with linked source and destination worktrees.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const UKIT = path.join(ROOT, 'template_project/.claude/ukit/index');
export const LAND = path.join(UKIT, 'land-worktree.mjs');
export const CLEANUP = path.join(UKIT, 'cleanup-task-worktree.mjs');

export const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 20000 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
export const gitOk = (dir, ...args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 20000 }).status === 0;
export const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

export function makeFixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w103-land-')));
  const common = path.join(base, 'common');
  fs.mkdirSync(common);
  git(common, 'init', '-q', '-b', 'main');
  git(common, 'config', 'user.email', 't@example.invalid');
  git(common, 'config', 'user.name', 'T');
  fs.writeFileSync(path.join(common, 'seed.txt'), 'seed\n');
  git(common, 'add', '-A');
  git(common, 'commit', '-qm', 'seed');
  const baseCommit = git(common, 'rev-parse', 'HEAD');
  const src = path.join(base, 'src');
  const dst = path.join(base, 'dst');
  git(common, 'worktree', 'add', '-q', '-b', 'handoff/task-x', src, baseCommit);
  git(common, 'worktree', 'add', '-q', '-b', 'dest/x', dst, baseCommit);
  fs.mkdirSync(path.join(base, 'receipts'));
  return { base, common, src, dst, baseCommit, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

export function commitInSource(fx, files) {
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(fx.src, name), text);
  git(fx.src, 'add', '-A');
  git(fx.src, 'commit', '-qm', 'milestone');
}

export function land(fx, targets, scopeOverrides = {}) {
  const scopePath = path.join(fx.base, 'receipts/scope.json');
  fs.writeFileSync(scopePath, JSON.stringify({ schemaVersion: 1, taskId: 'TASK-001', baseCommit: fx.baseCommit, sourceRoot: fx.src, destinationRoot: fx.dst, sourceHead: git(fx.src, 'rev-parse', 'HEAD'), destinationHead: git(fx.dst, 'rev-parse', 'HEAD'), targetPaths: targets, ...scopeOverrides }));
  const receiptPath = path.join(fx.base, 'receipts/landing.json');
  const res = spawnSync(process.execPath, [LAND, '--scope', scopePath, '--receipt', receiptPath], { encoding: 'utf8', timeout: 30000 });
  return { res, out: res.stdout ? JSON.parse(res.stdout) : null, receiptPath };
}

export function checkpoint(fx) { git(fx.dst, 'add', '-A'); git(fx.dst, 'commit', '-qm', 'checkpoint'); }

export function approve(fx, receiptPath) {
  const r = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  const p = path.join(fx.base, 'receipts/approval.json');
  fs.writeFileSync(p, JSON.stringify({ schemaVersion: 1, taskId: r.taskId, receiptSha256: sha(receiptPath), verdict: 'Approved', executorModel: 'unic-sonnet', reviewerModel: 'unic-smart', reviewedResultTree: r.resultTree }));
  return p;
}

export function cleanup(args, opts = {}) {
  const res = spawnSync(process.execPath, [CLEANUP, ...args], { encoding: 'utf8', timeout: 30000, ...opts });
  let json = null; try { json = JSON.parse(res.stdout); } catch { /* none */ }
  return { res, json };
}
