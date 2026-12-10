// @test-size medium
// Wave 9 (N=4) V5-09: (part A) a real owner STOP sent in a disposable installed project. The prompt goes through the shipped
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

describe('V5-09 authentic STOP in an installed run', { timeout: 60000 }, () => {
  // V5-09 #242 #247
  it('a real STOP through the installed prompt chain is recorded where it applies: route state, journal and checkpoint', () => {
    const { p, stop } = stoppedRun();
    expect(stop.code).toBe(0);
    expect(stop.context).toMatch(/\[owner STOP\] state saved \(checkpoint #1\); no new work starts until the owner explicitly resumes/);
    // where the stop applies: the per-session route state read by the PreToolUse gate ...
    expect(p.routeState('s1').ownerControl).toMatchObject({ kind: 'stop', sessionId: 's1' });
    // ... the mission journal fold read by the Codex guard and omp bridge ...
    const gs = p.kinds('goal.stop');
    expect(gs).toHaveLength(1);
    expect(gs[0].data.running).toEqual(['a1']);
    // ... and the durable checkpoint used by restore
    expect(p.checkpoints().at(-1)).toMatchObject({ trigger: 'owner-stop', stop: { ownerStop: true } });
  });

  // V5-09 #243
  it('the recorded root goal, the controlling session and the host observation agree', () => {
    const { p } = stoppedRun();
    const activate = p.kinds('goal.activate')[0];
    const stopEv = p.kinds('goal.stop')[0];
    const dispatch = p.kinds('dispatch')[0];
    expect(stopEv.data.goalId).toBe(activate.data.goalId);
    expect(dispatch.data.goalId).toBe(activate.data.goalId);
    expect(activate.data).toMatchObject({ sessionKey: 's1', engine: 'claude' });
    expect(stopEv.sessionKey).toBe('s1');
    expect(dispatch.data.host).toBe('claude');
    expect(p.routeState('s1').ownerControl.sessionId).toBe(stopEv.sessionKey);
  });

  // V5-09 #256 #408
  it('every start surface is refused after STOP; a partial fence on any one of them fails this check', () => {
    const { p } = stoppedRun();
    for (const name of ['Bash', 'Edit', 'Write', 'Read', 'Agent', 'Task', 'mcp__srv__op', 'BrandNewTool']) {
      expect(p.tool(name, { command: 'ls' }).deny, name).toMatch(STOP_REASON);
    }
    // a delegated child of the stopped session is fenced through its parent id
    expect(p.tool('Read', {}, { session_id: 'child-1', ukit_parent_session_id: 's1' }).deny).toMatch(STOP_REASON);
    // the Codex path refuses the side effects
    for (const cmd of ['git commit -m x', 'git push origin main', 'git tag v1', 'npm publish']) {
      const g = p.cli('guard', '--session', 's1', cmd);
      expect(g.code, cmd).toBe(1);
      expect(g.out).toMatch(/REFUSED - owner STOP is in effect/);
    }
  });

  // V5-09 #488
  it('no new descendant launches after the fence: the agent is denied before capture and no dispatch is recorded for it', () => {
    const { p } = stoppedRun();
    const before = p.kinds('dispatch').length;
    const r = p.agent('a2');
    expect(r.deny).toMatch(STOP_REASON);
    // intended vs observed operation count: the gate runs first in the chain, so a2 never reaches a dispatch record
    expect(p.kinds('dispatch')).toHaveLength(before);
    expect(p.kinds('dispatch').map((e) => e.data.toolUseId)).toEqual(['a1']);
    expect(p.cli('status', '--session', 's1').out).toMatch(/1 dispatch\(es\), 1 running/);
  });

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
});
