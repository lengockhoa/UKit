// @test-size medium
// V5-08 batch-8 (#2): original task identity, state, pending operations and sound evidence survive supported session changes
// (compaction, clear/new session, resume) through the real CLI + hook entry points, without duplicate effects.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, tmpProject, cli, MASTER } from './w172RecoveryHarness.js';
import { preCompactStep, sessionRestoreStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';

afterEach(cleanRoots);

// Original session s1: master captured, AC-1 verified, a publish intent without receipt, a running build job.
async function interruptedWork() {
  const root = tmpProject();
  await cli(root, 's1', 'capture', MASTER);
  await cli(root, 's1', 'verify', 'AC-1', 'test', 'true # vitest billing portal PASS', '--run');
  fs.writeFileSync(path.join(root, 'p.json'), JSON.stringify({ objective: 'Ship billing', scope: 'src/billing', milestones: [{ id: 'M1', title: 'impl' }] }));
  await cli(root, 's1', 'plan', 'set', 'p.json');
  expect((await cli(root, 's1', 'plan', 'intent', 'pub1', 'publish', 'pkg@1')).code).toBe(0);
  await cli(root, 's1', 'plan', 'job', 'start', 'j1', 'build', 'cand1');
  await preCompactStep({ projectRoot: root, payload: { session_id: 's1' } }); // compaction
  const missionId = readActive(root).sessions.s1.missionId;
  return { root, missionId };
}
const restoreAs = (root, key) => sessionRestoreStep({ projectRoot: root, payload: { session_id: key } });

describe('recovery through a compaction followed by a new session', () => {
  // V5-08 #2
  it('identity: the new session restores the same mission, objective and requirement ids, and the raw master verbatim', async () => {
    const { root, missionId } = await interruptedWork();
    const text = await restoreAs(root, 's2');
    expect(text).toContain(`[mission ${missionId}] objective P-1: Build the billing portal.`);
    for (const r of ['R-1 (P-1)', 'R-2 (P-1)', 'R-3 (P-1)']) expect(text).toContain(r);
    expect(raw('P-1', { projectRoot: root, missionId })).toBe(MASTER);
  });
  // V5-08 #2
  it('state: the active task, the pending task and the verified requirement are recovered in the new session', async () => {
    const { root } = await interruptedWork();
    const text = await restoreAs(root, 's2');
    expect(text).toContain('ACTIVE TASK T-2 [pending]: Add an invoice list screen to the portal');
    expect(text).toContain('- T-3 pending: Add a CSV export for invoices');
    expect(text).toContain('PLAN r1: Ship billing — milestones 0/1 done');
    expect(text).toContain('- job j1 build running');
  });
  // V5-08 #2
  it('pending operations: the unreceipted publish is surfaced for reconcile and the running job is not relaunched', async () => {
    const { root, missionId } = await interruptedWork();
    const text = await restoreAs(root, 's2');
    expect(text).toContain('next (reconcile-mutation): reconcile pub1 (publish) against the real target; never replay');
    const rec = await cli(root, 's2', 'plan', 'reconcile');
    expect(rec.out).toContain('mutation pub1 (publish) has an intent but no receipt');
    expect(rec.out).toContain('never replay blindly');
    const jobs = readPlan(root, missionId).jobs.filter((j) => j.jobId === 'j1');
    expect(jobs.map((j) => j.status)).toEqual(['running']);
    const relaunch = await cli(root, 's2', 'plan', 'job', 'start', 'j1', 'build', 'cand1');
    expect(relaunch.code).toBe(1);
    expect(relaunch.out).toContain('(duplicate-job-id)');
    expect(readPlan(root, missionId).jobs.filter((j) => j.jobId === 'j1').map((j) => [j.status, j.attempt])).toEqual(jobs.map((j) => [j.status, j.attempt]));
  });
  // V5-08 #2
  it('no duplicate effects: the second session cannot replay the publish intent, and a confirmed receipt then blocks any new intent', async () => {
    const { root, missionId } = await interruptedWork();
    const replay = await cli(root, 's2', 'plan', 'intent', 'pub1', 'publish', 'pkg@1');
    expect(replay.code).toBe(1);
    expect(replay.out).toContain('unreconciled-intent');
    expect((await cli(root, 's2', 'plan', 'receipt', 'pub1', 'success', 'npm view shows 1')).code).toBe(0);
    const again = await cli(root, 's2', 'plan', 'intent', 'pub1', 'publish', 'pkg@1');
    expect(again.code).toBe(1);
    expect(readPlan(root, missionId).mutations.filter((m) => m.id === 'pub1').map((m) => m.status)).toEqual(['success']);
  });
  // V5-08 #2
  it('sound evidence: the verified AC stays satisfied after the session change while unproven requirements stay open', async () => {
    const { root } = await interruptedWork();
    await restoreAs(root, 's2');
    const cc = await cli(root, 's2', 'close-check');
    expect(cc.out).toContain('not-closable (1/3 requirement(s) satisfied)');
    expect(cc.out).toContain('R-2: no verified AC evidence');
    expect(cc.out).toContain('R-3: no verified AC evidence');
    expect(cc.out).not.toContain('R-1:');
  });
  // V5-08 #2
  it('sound evidence: a result recorded as unknown is not accepted as proof in the resumed session', async () => {
    const { root } = await interruptedWork();
    await restoreAs(root, 's2');
    await cli(root, 's2', 'verify', 'AC-2', 'test', 'unknown');
    const cc = await cli(root, 's2', 'close-check');
    expect(cc.out).toContain('R-2: no verified AC evidence');
  });
});

describe('recovery through resume and clear on the same session', () => {
  // V5-08 #2
  it('resume: restoring the same session twice states the mission once and then deduplicates to a pointer', async () => {
    const { root, missionId } = await interruptedWork();
    const first = await restoreAs(root, 's1');
    expect(first).toContain(`[mission ${missionId}]`);
    const second = await restoreAs(root, 's1');
    expect(second).not.toContain('ACTIVE REQUIREMENTS');
    expect(second).toContain(missionId);
  });
  // V5-08 #2
  it('clear: a cleared session that is rebound by the CLI reaches the same mission, state and pending operation', async () => {
    const { root, missionId } = await interruptedWork();
    const out = await cli(root, 's-cleared', 'restore');
    expect(out.out).toContain(`[mission ${missionId}]`);
    expect(out.out).toContain('ACTIVE TASK T-2 [pending]');
    expect(out.out).toContain('reconcile pub1 (publish)');
  });
});
