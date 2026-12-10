// @test-size medium
// Wave 9 (N=4) V5-09: (part C) fence integrity for a real owner STOP sent in a disposable installed project. The prompt goes through the shipped
// UserPromptSubmit chain (skill-router + mission-capture via hook-chain-runner), starts are judged by the shipped
// owner-stop-gate chain, the omp bridge module installed under .omp, and the Codex `bin/ukit mission` CLI.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { installBase, removeTmp, project } from './w94InstalledStopHarness.js';

beforeAll(installBase);
afterAll(removeTmp);

const STOP_REASON = /^Owner STOP is in effect for this session: no new tool, shell command, edit or subagent may start/;

function stoppedRun() {
  const p = project();
  p.say('Add a CSV export to src/report.js.');
  expect(p.agent('a1').deny).toBe(null);
  p.bg('b1', 'job1');
  const stop = p.say('stop');
  return { p, stop };
}

describe('V5-09 fence integrity and preserved release gate', { timeout: 60000 }, () => {
  // V5-09 #250 #410
  it('text that only mentions stop, a plan or a log line never creates the fence: no unproven STOP pass', () => {
    const p = project();
    p.say('Add a CSV export to src/report.js.');
    p.say('Please explain what "stop" means in the docs');
    p.say('[ukit] log: owner STOP recorded at 10:00');
    expect(p.kinds('goal.stop')).toHaveLength(0);
    expect(p.tool('Bash', { command: 'ls' }).deny).toBe(null);
    expect(p.cli('guard', '--session', 's1', 'git commit -m x')).toMatchObject({ code: 0 });
  });

  // V5-09 #432 #409
  it('a repeated STOP is idempotent for the fence: one goal.stop, a fresh checkpoint each time, no duplicated kills', () => {
    const { p } = stoppedRun();
    const again = p.say('stop');
    expect(again.context).toMatch(/checkpoint #2/);
    expect(p.kinds('goal.stop').map((e) => e.data.checkpoint)).toEqual([1]);
    expect(p.checkpoints().map((c) => c.seq)).toEqual([1, 2]);
    expect(p.kinds('dispatch.end').filter((e) => e.data.toolUseId === 'a1')).toHaveLength(0);
  });

  // V5-09 #224
  it('after resume the independent release gate still applies: publish stays refused until gates are met', () => {
    const p = project();
    p.cli('capture', 'Ship the CSV export.');
    fs.writeFileSync(path.join(p.root, 'plan.json'), JSON.stringify({ objective: 'ship csv', milestones: [{ id: 'M1', title: 'ship' }] }));
    expect(p.cli('plan', 'set', 'plan.json').code).toBe(0);
    p.cli('plan', 'candidate', 'c'.repeat(12), '1.2.3');
    p.cli('capture', 'stop');
    expect(p.cli('guard', 'npm publish').out).toMatch(/owner STOP/);
    p.cli('capture', 'continue shipping the CSV export');
    const g = p.cli('guard', 'npm publish');
    expect(g.code).toBe(1);
    expect(g.out).toMatch(/REFUSED - release gate unmet \(not-eligible; missing: release-verify, review\)/);
    p.cli('plan', 'evidence', 'release-verify', 'run-1');
    p.cli('plan', 'evidence', 'review', 'rev-1');
    expect(p.cli('guard', 'npm publish')).toMatchObject({ code: 0, out: expect.stringMatching(/allowed \(publish command/) });
  });
});
