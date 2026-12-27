import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { withAsyncLock } from './async-lock.mjs';
import { readTaskClaim, taskClaimsPath } from './resumable-run.mjs';

const exec = promisify(execFile);

// Run-owned owner authorization, not a host permission override. Agent isolation
// remains forbidden: only the orchestrator's explicit allocation uses this path.
const DIRTY_CAP = 200;
export function allocationPolicy(cursor, taskId) {
  if (!/^TASK-\d+$/.test(taskId)) throw new Error('invalid task id');
  if (!/^Worktree-Policy:[ \t]*existing-only[ \t]*$/m.test(cursor)) throw new Error('existing-only policy required');
  const cycles = [...cursor.matchAll(/^Cycle:[ \t]*(\d+)(?:[ \t]+#.*)?[ \t]*$/gm)];
  if (cycles.length !== 1) throw new Error('ambiguous cycle');
  const cycle = cycles[0][1];
  const entries = [...cursor.matchAll(/^Worktree-Allow:[ \t]*(\S+)[ \t]+(\S+)[ \t]+(\S+)[ \t]+(\S+)[ \t]*$/gm)].filter(m => m[1] === taskId);
  if (!entries.length) throw new Error('task allocation not authorized');
  if (entries.length !== 1) throw new Error('ambiguous allocation authorization');
  const [, , branch, relativePath, authorization] = entries[0];
  const slug = taskId.toLowerCase();
  if (branch !== `handoff/${slug}`) throw new Error('invalid task branch');
  if (relativePath !== `.worktrees/${slug}`) throw new Error('invalid task path');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/.test(authorization)) throw new Error('invalid authorization reference');
  // `Cycle: 1` and `cycle-01/…` name the same cycle, as everywhere else in the run cursor.
  const scope = new RegExp(`^TaskScope:[ \\t]*cycle-0*${Number(cycle)}/${taskId}[ \\t]*=[ \\t]*(?:plan|queue):[a-zA-Z0-9_-]+[ \\t]*$`, 'm');
  if (!scope.test(cursor)) throw new Error('task outside frozen scope');
  return { taskId, branch, relativePath, authorization, cycle };
}

async function absent(file) {
  try { await fs.lstat(file); return false; } catch (e) { if (e.code === 'ENOENT') return true; throw e; }
}

export async function allocateTaskWorktree(projectRoot, taskId, { git = null } = {}) {
  const root = await fs.realpath(projectRoot);
  const runGitRaw = async (args) => (await exec('git', ['-C', root, ...args], { timeout: 30_000, maxBuffer: 64 * 1024 * 1024 })).stdout;
  const runGit = git ?? (async (args) => (await runGitRaw(args)).trim());
  // NUL-separated listings are split untrimmed: a path that starts/ends with whitespace stays exact.
  const runGitZ = git ?? runGitRaw;
  const outcome = await withAsyncLock(taskClaimsPath(root), { deadlineMs: 3000 }, async () => {
    const cursor = await fs.readFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
    const policy = allocationPolicy(cursor, taskId);
    const claim = await readTaskClaim(root, taskId);
    if (claim.unreadable || claim.claimed) throw new Error('task claim present or unreadable; allocation refused');
    const parent = path.join(root, '.worktrees');
    if (!(await absent(parent))) {
      const stat = await fs.lstat(parent);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('unsafe worktree parent');
    }
    const destination = path.join(root, policy.relativePath);
    if (!(await absent(destination))) throw new Error('worktree path already exists');
    const intentDir = path.join(root, '.ukit/storage/runs/worktree-allocations');
    await fs.mkdir(intentDir, { recursive: true });
    if (await fs.realpath(intentDir) !== intentDir) throw new Error('unsafe allocation intent path');
    const intentPath = path.join(intentDir, `${policy.cycle}-${taskId}.json`);
    if (!(await absent(intentPath))) throw new Error('allocation intent already exists; inspect history, never allocate again');
    const base = await runGit(['rev-parse', '--verify', 'HEAD']);
    if (!/^[a-f0-9]{40,64}$/.test(base)) throw new Error('invalid base commit');
    let branchExists = false;
    try { await runGit(['show-ref', '--verify', '--quiet', `refs/heads/${policy.branch}`]); branchExists = true; }
    catch (e) { if (e.code !== 1) throw e; }
    if (branchExists) throw new Error('task branch already exists');
    // V5-04 #122/#124: the writer's base revision and the user-owned dirty paths present in the source checkout are recorded
    // in the exclusive intent BEFORE the worktree exists, as evidence for a reviewer or later tooling (nothing reads `dirty`
    // yet). Capped at DIRTY_CAP paths; `dirtyTruncated` says when the list is incomplete.
    const dirtyAll = [...new Set([
      ...(await runGitZ(['diff', '--name-only', '-z', 'HEAD'])).split('\0'),
      ...(await runGitZ(['ls-files', '--others', '--exclude-standard', '-z'])).split('\0'),
    ].filter(Boolean))].sort();
    const dirty = dirtyAll.slice(0, DIRTY_CAP);
    const dirtyTruncated = dirtyAll.length > DIRTY_CAP;
    const intent = { v: 1, ...policy, claim, base, dirty, ...(dirtyTruncated ? { dirtyTruncated: true } : {}), status: 'intent', ts: Date.now() };
    const handle = await fs.open(intentPath, 'wx');
    try { await handle.writeFile(`${JSON.stringify(intent, null, 2)}\n`); await handle.sync(); }
    finally { await handle.close(); }
    // Keep the exclusive intent even on failure/timeout. An ambiguous git result
    // is recovery debt, not permission to allocate another worktree.
    await runGit(['worktree', 'add', '-b', policy.branch, destination, base]);
    return { ...intent, path: destination, intentPath };
  });
  if (!outcome.ok) throw new Error('claims busy; no allocation');
  return outcome.value;
}
