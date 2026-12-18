// @test-size medium
// V5-04 writer boundary: real git repo, real allocation of a task worktree, real dirty user content.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { allocateTaskWorktree } from '../../template_project/.claude/ukit/runtime/worktree-allocation.mjs';

const cursor = 'Worktree-Policy: existing-only\nCycle: 01\nTaskScope: cycle-01/TASK-003 = plan:canonical\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025\n';
const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });
const g = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();

function repo({ dirty = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w103-writer-')));
  roots.push(root);
  g(root, 'init', '-q', '-b', 'main');
  g(root, 'config', 'user.email', 't@example.invalid');
  g(root, 'config', 'user.name', 'T');
  fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursor);
  fs.writeFileSync(path.join(root, 'a.txt'), 'committed\n');
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.worktrees/\n');
  g(root, 'add', '-A');
  g(root, 'commit', '-qm', 'seed');
  if (dirty) {
    fs.writeFileSync(path.join(root, 'a.txt'), 'USER EDIT\n');
    fs.writeFileSync(path.join(root, 'notes.md'), 'user untracked\n');
  }
  return root;
}
const intentOf = (root) => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'), 'utf8'));

describe('writer base revision and dirty content', () => {
  // V5-04 #122
  it('records the base revision and the authorized dirty content of the source checkout in the allocation intent', async () => {
    const root = repo();
    const head = g(root, 'rev-parse', 'HEAD');
    const out = await allocateTaskWorktree(root, 'TASK-003');
    expect(out.base).toBe(head);
    expect(intentOf(root).base).toBe(head);
    expect(intentOf(root).dirty).toEqual(['a.txt', 'notes.md']);
  });

  // V5-04 #122
  it('records an empty dirty list when the source checkout is clean', async () => {
    const root = repo({ dirty: false });
    await allocateTaskWorktree(root, 'TASK-003');
    expect(intentOf(root).dirty).toEqual([]);
  });

  // V5-04 #124
  it('inspects user-owned modifications before the write-capable worktree exists', async () => {
    const root = repo();
    const seen = [];
    const git = async (args) => {
      if (args[0] === 'worktree') {
        seen.push({ dirtyAtAdd: intentOf(root).dirty, existsAtAdd: fs.existsSync(path.join(root, '.worktrees/task-003')) });
      }
      try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
      catch (e) { e.code = e.status; throw e; }
    };
    await allocateTaskWorktree(root, 'TASK-003', { git });
    expect(seen).toEqual([{ dirtyAtAdd: ['a.txt', 'notes.md'], existsAtAdd: false }]);
  });
});

describe('actual worktree write boundary', () => {
  // V5-04 #123
  it('assigns a real linked git worktree on the task branch, at the recorded base', async () => {
    const root = repo();
    const out = await allocateTaskWorktree(root, 'TASK-003');
    expect(out.path).toBe(path.join(root, '.worktrees/task-003'));
    const listed = g(root, 'worktree', 'list', '--porcelain');
    expect(listed).toContain(`worktree ${out.path}`);
    expect(g(out.path, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('handoff/task-003');
    expect(g(out.path, 'rev-parse', 'HEAD')).toBe(out.base);
  });

  // V5-04 #123
  it('the assigned worktree holds committed bytes only, so the writer boundary excludes user edits', async () => {
    const root = repo();
    const out = await allocateTaskWorktree(root, 'TASK-003');
    expect(fs.readFileSync(path.join(out.path, 'a.txt'), 'utf8')).toBe('committed\n');
    expect(fs.existsSync(path.join(out.path, 'notes.md'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('USER EDIT\n');
  });

  // V5-04 #123
  it('a second allocation for the same task is refused and creates no second worktree', async () => {
    const root = repo();
    await allocateTaskWorktree(root, 'TASK-003');
    await expect(allocateTaskWorktree(root, 'TASK-003')).rejects.toThrow(/worktree path already exists/);
    expect(g(root, 'worktree', 'list').split('\n')).toHaveLength(2);
  });

  // V5-04 #124
  it('refuses a write-capable allocation when the task path was already taken by someone else', async () => {
    const root = repo();
    fs.mkdirSync(path.join(root, '.worktrees/task-003'), { recursive: true });
    fs.writeFileSync(path.join(root, '.worktrees/task-003/mine.txt'), 'user data\n');
    await expect(allocateTaskWorktree(root, 'TASK-003')).rejects.toThrow(/already exists/);
    expect(fs.readFileSync(path.join(root, '.worktrees/task-003/mine.txt'), 'utf8')).toBe('user data\n');
    expect(g(root, 'worktree', 'list').split('\n')).toHaveLength(1);
  });
});
