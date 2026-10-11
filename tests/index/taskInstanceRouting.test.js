import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { execFileSync } from 'node:child_process';

const helper = path.resolve('template_project/.claude/ukit/index/route-task.mjs');

describe('standalone task identity independent of route caches', () => {
  it('CLI continuation retains the original operational contract', async () => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-task-cli-'));
    try {
      const directory = path.join(rootDir, '.claude/ukit');
      await fs.mkdir(directory, { recursive: true });
      await fs.writeFile(path.join(directory, 'skill-router-state.json'), JSON.stringify({
        sessionId: 'helper-session', taskInstanceId: 'task-original', source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: 'Delete cron abcd1234' },
      }));
      execFileSync(process.execPath, [helper, '--root', rootDir, '--session-id', 'helper-session', 'Continue'], { encoding: 'utf8' });
      const continued = JSON.parse(await fs.readFile(path.join(directory, 'skill-router-state.json'), 'utf8'));
      expect(continued.taskInstanceId).toBe('task-original');
      expect(continued.routeSummary.executionContract.taskKind).toBe('OPERATIONAL');
      expect(continued.routingContext.lastExplicitUserPromptText).toBe('Delete cron abcd1234');
      execFileSync(process.execPath, [helper, '--root', rootDir, '--session-id', 'helper-session', 'Delete cron abcd1234'], { encoding: 'utf8' });
      const repeated = JSON.parse(await fs.readFile(path.join(directory, 'skill-router-state.json'), 'utf8'));
      expect(repeated.taskInstanceId).not.toBe(continued.taskInstanceId);
    } finally {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });
  it('repeated requests mint new identities while explicit reroutes preserve identity', async () => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-task-identity-'));
    try {
      const input = { rootDir, promptText: 'Delete cron abcd1234', sessionId: 'helper-session' };
      const first = await routeTask(input);
      const second = await routeTask(input);
      expect(first.taskInstanceId).toMatch(/^task-/);
      expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
      const reroute = await routeTask({ ...input, taskInstanceId: first.taskInstanceId });
      expect(reroute.taskInstanceId).toBe(first.taskInstanceId);
    } finally {
      await fs.rm(rootDir, { recursive: true, force: true });
    }
  });
});
