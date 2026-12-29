import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-plan-cli-'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
});
afterEach(() => {
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

const run = async (...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(String(l)), sessionKey: 'bh24-thread' });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { code, out: lines.join('\n') };
};

describe('plan writes before a plan is set', () => {
  it('are accepted and journalled, and the reply says the plan view will not list them', async () => {
    await run('capture', 'Add CSV export to the report page.');
    for (const argv of [
      ['candidate', 'abc123'], ['evidence', 'test', 'run-1'], ['next', 'publish'], ['blocker', 'set', 'b1', 'missing token'],
      ['release', '1.0.0'], ['decision', 'D1', 'use-x'], ['suspend', 'waiting'],
    ]) {
      const r = await run('plan', ...argv);
      expect([argv[0], r.code, r.out.includes('will not list this')]).toEqual([argv[0], 0, true]);
    }
    for (const argv of [['job', 'start', 'j1', 'verify'], ['intent', 'm1', 'git push', 'origin']]) {
      const r = await run('plan', ...argv);
      expect([r.code, r.out.includes('will not list this')]).toEqual([0, false]);
    }
  });
});
