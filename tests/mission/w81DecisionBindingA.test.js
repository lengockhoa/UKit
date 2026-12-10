// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: decisions bound to task, requirement and candidate (stale after a candidate change),
// in-flight work attributable to its original controller generation, clear UNKNOWN status for what an adapter cannot
// observe, and an exact recovery ladder (retry -> reassign -> escalate) for a material job failure.
import { afterEach, describe, expect, it } from 'vitest';
import { fs, os, path, cleanRoots, readPlan, readActive, runMission, tmp, plan, decisionBound, attributable } from './w81DecisionBindingHarness.js';

afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });

describe('decisions are bound to task, requirement and candidate', () => {
  // V5-12 #93
  it('concurrency 1/4/8 decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('conc', 'use concurrency 4 for the default schedule');
  });
  // V5-12 #154
  it('native path performance decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('native', 'keep the deterministic native path for routing');
  });
  // V5-12 #215
  it('proof parity decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('parity', 'final delivery time measured on the same proof set');
  });
  // V5-13 #93
  it('canonical reuse decision keeps task, requirement and candidate and is stale on a new candidate', async () => {
    await decisionBound('reuse', 'reuse the canonical helper instead of a new copy');
  });
  // V5-04 #154
  it('shared contract decision keeps task, requirement and candidate, also when recorded through the CLI', async () => {
    await decisionBound('contract', 'integrate the api contract before the ui lane');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w81-dec-')); tmp.push(root);
    const lines = []; const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
    await run('capture', 'Integrate the shared api contract.');
    const pf = path.join(root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'integrate', milestones: [{ id: 'A', title: 'contract' }] }));
    await run('plan', 'set', pf);
    await run('plan', 'candidate', 'cand-9', '2.0.0');
    await run('plan', 'decision', 'order', 'contract', 'first', '--task', 'T7', '--req', 'R3');
    expect(lines.join('\n')).toContain('decision order recorded');
    const st = readPlan(root, readActive(root).activeMissionId);
    expect(st.decisions.find((d) => d.id === 'order')).toMatchObject({ decision: 'contract first', taskId: 'T7', reqId: 'R3', candidate: 'cand-9', stale: false });
  });
});


describe('in-flight work stays attributable to its original controller and operation', () => {
  // V5-12 #60
  it('baseline identity run keeps the admitting controller generation after a takeover', async () => { await attributable('baseline'); });
  // V5-12 #151
  it('native path benchmark keeps the admitting controller generation after a takeover', async () => { await attributable('native-bench'); });
  // V5-12 #212
  it('proof parity run keeps the admitting controller generation after a takeover', async () => { await attributable('parity'); });
  // V5-13 #90
  it('canonical reuse change keeps the admitting controller generation after a takeover', async () => { await attributable('reuse'); });
  // V5-04 #90
  it('readiness decomposition keeps the admitting controller generation after a takeover', async () => { await attributable('decompose'); });
  // V5-04 #151
  it('shared contract integration keeps the admitting controller generation after a takeover', async () => { await attributable('contract'); });
});

