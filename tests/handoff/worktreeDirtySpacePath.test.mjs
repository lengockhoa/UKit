// @test-size small
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const moduleUrl = new URL('../../template_project/.claude/ukit/runtime/worktree-allocation.mjs', import.meta.url);
const cursor = 'Worktree-Policy: existing-only\nCycle: 01\nTaskScope: cycle-01/TASK-003 = plan:canonical\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-20261025\n';

test('dirty paths with leading or trailing spaces are recorded exactly', async () => {
  const { allocateTaskWorktree } = await import(moduleUrl);
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-allocation-space-'));
  try {
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), cursor);
    const git = async (args) => {
      if (args[0] === 'rev-parse') return 'a'.repeat(40);
      if (args[0] === 'diff') return ' lead.txt\0trail.txt \0';
      if (args[0] === 'ls-files') return ' both .txt \0';
      if (args[0] === 'show-ref') { const e = new Error('absent'); e.code = 1; throw e; }
      throw new Error('stop at allocation boundary');
    };
    await assert.rejects(allocateTaskWorktree(root, 'TASK-003', { git }), /stop at allocation boundary/);
    const intent = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/runs/worktree-allocations/01-TASK-003.json'), 'utf8'));
    assert.deepEqual(intent.dirty, [' both .txt ', ' lead.txt', 'trail.txt ']);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
