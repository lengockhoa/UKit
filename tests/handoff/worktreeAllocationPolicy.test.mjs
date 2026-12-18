import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const moduleUrl = new URL('../../template_project/.claude/ukit/runtime/worktree-allocation.mjs', import.meta.url);
const cursor = 'Worktree-Policy: existing-only\nCycle: 01\nTaskScope: cycle-01/TASK-003 = plan:canonical\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025\n';

test('task allocation validates exact frozen task, branch and path without granting Agent isolation', async () => {
  const { allocationPolicy } = await import(moduleUrl);
  assert.deepEqual(allocationPolicy(cursor, 'TASK-003'), { taskId: 'TASK-003', branch: 'handoff/task-003', relativePath: '.worktrees/task-003', authorization: 'owner-20261025', cycle: '01' });
  assert.throws(() => allocationPolicy(cursor, 'TASK-004'), /not authorized/);
  assert.throws(() => allocationPolicy(cursor.replace('TaskScope:', 'HistoricalScope:'), 'TASK-003'), /frozen scope/);
  assert.throws(() => allocationPolicy(cursor.replace('.worktrees/task-003', '../outside'), 'TASK-003'), /path/);
  assert.throws(() => allocationPolicy(cursor + 'Worktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025\n', 'TASK-003'), /ambiguous/);
  assert.throws(() => allocationPolicy(cursor.replace('handoff/task-003', 'handoff/task-001'), 'TASK-003'), /branch/);
});

test('exclusive allocation intent precedes git boundary and a failed allocation cannot allocate again', async () => {
  const { allocateTaskWorktree } = await import(moduleUrl);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-allocation-policy-'));
  try {
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursor);
    let calls = 0;
    const git = async (args) => {
      if (args[0] === 'rev-parse') return 'a'.repeat(40);
      if (args[0] === 'diff' || args[0] === 'ls-files') return '';
      if (args[0] === 'show-ref') throw Object.assign(new Error('absent branch'), { code: 1 });
      calls += 1;
      const intent = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'), 'utf8'));
      assert.equal(intent.status, 'intent');
      assert.deepEqual(intent.claim, { claimed: false });
      assert.equal(intent.taskId, 'TASK-003');
      assert.equal(intent.branch, 'handoff/task-003');
      assert.equal(intent.relativePath, '.worktrees/task-003');
      throw new Error('simulated git failure');
    };
    await assert.rejects(allocateTaskWorktree(root, 'TASK-003', { git }), /simulated git failure/);
    assert.equal(calls, 1);
    await assert.rejects(allocateTaskWorktree(root, 'TASK-003', { git }), /intent already exists/);
    assert.equal(calls, 1);
    await assert.rejects(allocateTaskWorktree(root, 'TASK-004', { git }), /not authorized/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('real git absent-branch probe reaches allocation intent without creating a worktree', async () => {
  const { allocateTaskWorktree } = await import(moduleUrl);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-allocation-git-probe-'));
  try {
    execFileSync('git', ['init', '-q', root]);
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursor);
    let allocationBoundary = false;
    const git = async (args) => {
      if (args[0] === 'rev-parse') return 'a'.repeat(40);
      if (args[0] === 'diff' || args[0] === 'ls-files') return '';
      if (args[0] === 'show-ref') {
        try { return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
        catch (error) { error.code = error.status; throw error; }
      }
      allocationBoundary = true;
      throw new Error('allocation boundary intentionally intercepted');
    };
    await assert.rejects(allocateTaskWorktree(root, 'TASK-003', { git }), /allocation boundary intentionally intercepted/);
    assert.equal(allocationBoundary, true);
    const intent = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'), 'utf8'));
    assert.equal(intent.taskId, 'TASK-003');
    assert.equal(await fs.stat(path.join(root, '.worktrees/task-003')).then(() => true, () => false), false);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('existing paths, symlink parents and delegated claims refuse before git allocation', async () => {
  const { allocateTaskWorktree } = await import(moduleUrl);
  for (const kind of ['path', 'symlink', 'claim']) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-allocation-refuse-'));
    try {
      await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
      await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursor);
      if (kind === 'path') await fs.mkdir(path.join(root, '.worktrees/task-003'), { recursive: true });
      if (kind === 'symlink') await fs.symlink(os.tmpdir(), path.join(root, '.worktrees'));
      if (kind === 'claim') {
        await fs.mkdir(path.join(root, '.ukit/storage/runs'), { recursive: true });
        await fs.writeFile(path.join(root, '.ukit/storage/runs/claims.json'), JSON.stringify({ claims: { 'TASK-003': { owner: 'deleg:old', generation: 1, heartbeat: 0, ttlMs: 1 } }, delegations: {} }));
      }
      let allocated = false;
      const git = async (args) => { if (args[0] === 'worktree') allocated = true; return args[0] === 'diff' || args[0] === 'ls-files' ? '' : 'a'.repeat(40); };
      await assert.rejects(allocateTaskWorktree(root, 'TASK-003', { git }));
      assert.equal(allocated, false);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  }
});
