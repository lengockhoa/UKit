// @test-size medium
// Wave 9 (N=4) V5-09: adapter parity and resume for a real owner STOP in a disposable installed project. The prompt goes through the shipped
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

describe('V5-09 adapter parity on the installed artifacts', { timeout: 60000 }, () => {
  // V5-09 #402 #403
  it('Claude chain, omp bridge and Codex CLI see the same STOP scope; another session is untouched on every adapter', async () => {
    const { p } = stoppedRun();
    const bridge = await p.omp();
    expect(p.tool('Bash', {}).deny).toMatch(STOP_REASON);
    expect(await bridge.ownerStopBlocksStart(p.root, { session_id: 's1' }, {})).toBe(true);
    const tc = await bridge.runToolCall({}, { toolName: 'bash', input: { command: 'ls' }, session_id: 's1' }, { projectRoot: p.root });
    expect(tc).toMatchObject({ block: true, invoked: [] });
    expect(tc.reason).toMatch(STOP_REASON);
    expect(p.cli('guard', '--session', 's1', 'git commit -m x').code).toBe(1);
    // scope: session s2 / the default codex session are independent everywhere
    expect(p.tool('Bash', {}, { session_id: 's2' }).deny).toBe(null);
    expect(await bridge.ownerStopBlocksStart(p.root, { session_id: 's2' }, {})).toBe(false);
    expect(p.cli('guard', 'git commit -m x').code).toBe(0);
  });

  // V5-09 #401 #214
  it('Codex STOP through the CLI: capture stop refuses new dispatches and guarded side effects, and names owned running work', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    expect(p.cli('dispatch', 'start', 'w1', 'edit report').code).toBe(0);
    const s = p.cli('capture', 'stop');
    expect(s.out).toMatch(/\[owner STOP\] state saved \(checkpoint #1\)/);
    expect(s.out).toMatch(/Still running and owned by this task, stop them now with the host.s stop tool \(Claude: TaskStop by id\): w1 \(edit report\)/);
    const d = p.cli('dispatch', 'start', 'w2', 'more');
    expect(d.code).toBe(1);
    expect(d.out).toMatch(/dispatch w2 REFUSED - Owner STOP is in effect/);
    expect(p.kinds('dispatch.end').find((e) => e.data.toolUseId === 'w2').data).toMatchObject({ status: 'killed', reason: 'owner-stop' });
    expect(p.cli('guard', 'npm publish').code).toBe(1);
    // a read-only command is not a side effect and stays allowed
    expect(p.cli('guard', 'cat README.md')).toMatchObject({ code: 0, out: expect.stringMatching(/mission guard: allowed\./) });
  });

  // V5-09 #406 #413
  it('records the honest limits: the Stop event and Codex hooks are outside the gate, cancellation is the host job', () => {
    const { p } = stoppedRun();
    // a Stop-family event is never refused by the start gate (no false continuation loop)
    const ev = p.chain(['owner-stop-gate.mjs:5'], { hook_event_name: 'Stop' });
    expect(ev.out).toBe(null);
    // the gate prevents new starts only; the already running dispatch is still recorded running, not claimed cancelled
    expect(p.kinds('dispatch.end').some((e) => e.data.toolUseId === 'a1')).toBe(false);
    expect(p.cli('status', '--session', 's1').out).toMatch(/1 running/);
  });
});

describe('V5-09 resume and preserved controls', { timeout: 60000 }, () => {
  // V5-09 #274
  it('an explicit owner request lifts the fence on every adapter; unaffected requirements stay usable', async () => {
    const { p } = stoppedRun();
    const r = p.say('continue with the CSV export');
    expect(r.code).toBe(0);
    expect(p.kinds('goal.resume')).toHaveLength(1);
    expect(p.tool('Bash', {}).deny).toBe(null);
    expect(await (await p.omp()).ownerStopBlocksStart(p.root, { session_id: 's1' }, {})).toBe(false);
    expect(p.cli('guard', '--session', 's1', 'git commit -m x').code).toBe(0);
    // the work that was running at STOP is closed, not silently resumed
    expect(p.kinds('dispatch.end').find((e) => e.data.toolUseId === 'a1').data.status).toBe('killed');
    // the original requirement survives the stop/resume cycle
    expect(p.cli('status', '--session', 's1').out).toMatch(/T-1 Add a CSV export to src\/report\.js/);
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
