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
  it('are not reported as recorded', async () => {
    await run('capture', 'Add CSV export to the report page.');
    for (const argv of [
      ['candidate', 'abc123'], ['evidence', 'test', 'run-1'], ['next', 'publish'], ['blocker', 'set', 'b1', 'missing token'],
      ['release', '1.0.0'], ['decision', 'D1', 'use-x'], ['suspend', 'waiting'],
    ]) {
      const r = await run('plan', ...argv);
      expect([argv[0], r.code, r.out.includes('no-plan')]).toEqual([argv[0], 1, true]);
    }
    expect((await run('plan', 'job', 'start', 'j1', 'verify')).code).toBe(0);
    expect((await run('plan', 'intent', 'm1', 'git push', 'origin')).code).toBe(0);
  });
});

describe('plan job --deadline-min', () => {
  it('keeps a given value and ignores a bare flag', async () => {
    await run('capture', 'Add CSV export to the report page.');
    fs.writeFileSync(path.join(root, 'p.json'), JSON.stringify({ objective: 'o', milestones: [{ id: 'M1' }] }));
    await run('plan', 'set', 'p.json');
    await run('plan', 'job', 'start', 'j1', 'verify', '--deadline-min');
    await run('plan', 'job', 'start', 'j2', 'build', '--deadline-min', '5');
    const { jobs } = JSON.parse((await run('plan', 'json')).out);
    const minutes = Object.fromEntries(jobs.map((j) => [j.jobId, (j.deadlineAt - j.startedAt) / 60000]));
    expect(minutes).toEqual({ j1: 30, j2: 5 });
  });
});
