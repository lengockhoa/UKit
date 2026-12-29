import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evaluateStopWatchdog } from '../../template_project/.claude/ukit/runtime/task-watchdog.mjs';

describe('watchdog clock of a task that left in_progress', () => {
  let root;
  const start = 1_700_000_000_000;
  const at = async (minutes, status) => {
    await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/tasks/TASK-001.md'), `# TASK-001 x\n- Status: \`${status}\`\n- Size: \`S\`\n`);
    return evaluateStopWatchdog({ projectRoot: root, now: start + minutes * 60_000 });
  };

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-watchdog-'));
    await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

  it('starts a new clock when the task comes back from review', async () => {
    await at(0, 'in_progress');
    await at(5, 'pending_review');
    expect((await at(61, 'in_progress')).kind).toBe('none');
    expect((await at(80, 'in_progress')).kind).toBe('block');
  });

  it('keeps the clock while the task stays in_progress', async () => {
    await at(0, 'in_progress');
    await at(5, 'in_progress');
    expect((await at(20, 'in_progress')).kind).toBe('block');
  });

  it('keeps the clock while the task file is briefly missing', async () => {
    await at(0, 'in_progress');
    await fs.rm(path.join(root, 'docs/AI_HANDOFF/tasks/TASK-001.md'));
    await evaluateStopWatchdog({ projectRoot: root, now: start + 14 * 60_000 });
    expect((await at(20, 'in_progress')).kind).toBe('block');
  });
});
