// V5-01 wave-5: canonical task and Goal identity through dispatch, review, jobs, recovery and integration; independent
// work while a dependency, reviewer, capability or grant is pending; distinct task outcomes; exact blockers and resume triggers.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { dispatchStart, dispatchEnd, jobStart, jobEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { taskRevision } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, updateMilestone, setPlanBlocker, clearPlanBlocker, readPlan, nextStep,
  publishDecision, guardCommand, recordRelease, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission, missionDir, readActive, writeJsonAtomicFile } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const alive = () => ({ exists: true, start: 'Mon Dec  9 10:00:00 2026' });
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); const rej = g.lastRejection; await persistGraph(g, c); return { ok, rej }; }
async function reqs(c, texts) {
  const g = await loadGraph(c);
  const out = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    out.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id, prompt: r.prompt });
  }
  await persistGraph(g, c);
  return out;
}
async function planned(c, milestones = [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'review' }], extra = {}) {
  await setPlan({ ...lib(c), objective: 'ship', milestones, ...extra });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
}

describe('canonical identity', () => {
  // V5-01 #8
  it('worker, reviewer, background job, failed-worker recovery and integration all carry one task id and one Goal id', async () => {
    const c = await setup();
    await planned(c, [{ id: 'I', title: 'implement' }, { id: 'R', title: 'review' }, { id: 'G', title: 'integrate' }]);
    const [a] = await reqs(c, ['Add the audit log viewer to the admin page.']);
    const w1 = await dispatchStart({ ...c, toolUseId: 'w1', description: 'worker', background: true, taskId: a.task, taskRevision: 1 });
    await dispatchEnd({ ...c, toolUseId: 'w1', status: 'failed', force: true });
    const rec = await dispatchStart({ ...c, toolUseId: 'w1b', description: 'worker recovery', background: true, taskId: a.task, taskRevision: 1 });
    await dispatchEnd({ ...c, toolUseId: 'w1b', status: 'completed', force: true });
    const rv = await dispatchStart({ ...c, toolUseId: 'rv', description: 'review', subagentType: 'code-reviewer', background: true, taskId: a.task, taskRevision: 1 });
    await dispatchEnd({ ...c, toolUseId: 'rv', status: 'completed', force: true });
    const bj = await jobStart({ ...c, engine: 'codex', taskId: 'suite', command: 'yarn test', pid: 7, probe: alive });
    await jobEnd({ ...c, taskId: 'suite', status: 'completed' });
    const integ = await dispatchStart({ ...c, toolUseId: 'merge', description: 'integrate worker branch', background: true, taskId: a.task, taskRevision: 1 });
    await dispatchEnd({ ...c, toolUseId: 'merge', status: 'completed', force: true });
    const goalId = w1.goalId;
    expect([rec.goalId, rv.goalId, bj.goalId, integ.goalId]).toEqual([goalId, goalId, goalId, goalId]);
    const gs = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(gs.dispatches.map((d) => [d.toolUseId, d.taskId, d.goalId])).toEqual([['w1', a.task, goalId], ['w1b', a.task, goalId], ['rv', a.task, goalId], ['merge', a.task, goalId]]);
    expect(plan(c).jobs.every((j) => j.owner === goalId)).toBe(true);
    expect((await record(c, a.ac, { kind: 'commit', ref: 'merge-abc', taskId: a.task, jobId: 'dispatch-merge' })).ok).toBe(true);
    expect((await loadGraph(c)).state.acs[a.ac].evidence[0]).toMatchObject({ taskId: a.task, jobId: 'dispatch-merge' });
    expect(Object.keys((await loadGraph(c)).state.tasks)).toEqual([a.task]); // no second task minted by recovery or integration
    expect((await check(c)).verdict).toBe('closable');
  });

  // V5-01 #143
  it('worker, test and review packets attach to the same main task at its effective revision; an older revision packet is stale', async () => {
    const c = await setup();
    await feed(c, 'Add a CSV export to the reports page.');
    await feed(c, 'Update the CSV export on the reports page to use semicolons.');
    const g0 = await loadGraph(c);
    const task = g0.state.tasks['T-1'];
    const rev = taskRevision(task);
    expect(rev).toBe(2);
    const acId = task.acIds[0];
    const old = await record(c, acId, { kind: 'test', ref: 'run-r1', taskId: 'T-1', taskRevision: 1 });
    expect(old.ok).toBe(true);
    expect((await check(c)).stale).toEqual([{ id: 'R-1', files: [], reason: 'revision-changed' }]);
    await dispatchStart({ ...c, toolUseId: 'w', description: 'worker', taskId: 'T-1', taskRevision: rev });
    await record(c, acId, { kind: 'test', ref: 'run-r2', taskId: 'T-1', taskRevision: rev });
    await record(c, acId, { kind: 'review', ref: 'APPROVED r2', taskId: 'T-1', taskRevision: rev });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0]).toMatchObject({ taskId: 'T-1', taskRevision: 2 });
    const evs = (await loadGraph(c)).state.acs[acId].evidence;
    expect(evs.map((e) => [e.kind, e.taskId, e.taskRevision])).toEqual([['test', 'T-1', 1], ['test', 'T-1', 2], ['review', 'T-1', 2]]);
    expect(await record(c, acId, { kind: 'review', ref: 'APPROVED other', taskId: 'T-9' })).toEqual({ ok: false, rej: 'foreign-task' });
    expect((await check(c)).items).toEqual(['R-2: no verified AC evidence']); // R-1 is current again; only the steering requirement remains
  });

  // V5-01 #187
  it('a recovery retry stays in the same mission, Goal and job identity while a new independently delegated master gets its own', async () => {
    const c = await setup('sA');
    await planned(c);
    const d = await dispatchStart({ ...c, toolUseId: 'w1', description: 'worker' });
    await startJob({ ...lib(c), jobId: 'v1', kind: 'verify', key: 'suite' });
    await endJob({ ...lib(c), jobId: 'v1', outcome: 'failure', ref: 'exit 1' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    const retry = await startJob({ ...lib(c), jobId: 'v2', kind: 'verify', key: 'suite' });
    expect(retry).toMatchObject({ ok: true, attempt: 2 });
    const again = await dispatchStart({ ...c, toolUseId: 'w2', description: 'worker recovery' });
    expect(again.goalId).toBe(d.goalId);
    expect(again.activated).toBe(false);
    // new independently delegated master: another session on a fresh mission
    const a = readActive(c.projectRoot); a.activeMissionId = null;
    writeJsonAtomicFile(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), a);
    const b = { projectRoot: c.projectRoot, missionId: ensureMission({ projectRoot: c.projectRoot, sessionKey: 'sB' }).missionId, sessionKey: 'sB' };
    expect(b.missionId).not.toBe(c.missionId);
    const nb = await dispatchStart({ ...b, toolUseId: 'w1', description: 'worker' });
    expect(nb).toMatchObject({ activated: true });
    expect(nb.goalId).not.toBe(d.goalId);
    expect(readPlan(b.projectRoot, b.missionId)?.jobs || []).toEqual([]); // the recovery history stays on the original mission
    expect(plan(c).jobs.map((j) => [j.jobId, j.attempt])).toEqual([['v1', 1], ['v2', 2]]);
    expect(fs.existsSync(missionDir(c.projectRoot, c.missionId))).toBe(true);
  });
});

describe('independent work while something is pending', () => {
  // V5-01 #13
  it('with a dependency, a reviewer and an authorization pending, approved independent work is still ready and allowed', async () => {
    const c = await setup();
    await planned(c, [{ id: 'A', title: 'independent docs' }, { id: 'R', title: 'review' }], { releaseGates: ['release-verify', 'review', 'release-grant'] });
    const [x, y, z] = await reqs(c, ['Add the base report API.', 'Add the report chart on top of the API.', 'Add the unrelated settings toggle.']);
    const g = await loadGraph(c);
    g.addEdge({ from: y.task, to: x.task, type: 'DEPENDS_ON' }); // dependency pending
    await persistGraph(g, c);
    await startJob({ ...lib(c), jobId: 'rev', kind: 'review', blocks: 'R' }); // reviewer pending
    expect((await loadGraph(c)).readySet().map((t) => t.id)).toEqual([x.task, z.task]);
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', ready: { milestone: 'A' } });
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, missing: expect.arrayContaining(['release-grant']) }); // authorization pending
    expect(guardCommand('git commit -m docs', { st: plan(c) }).allowed).toBe(true);
    expect((await record(c, z.ac, { kind: 'test', ref: 'toggle ok', taskId: z.task })).ok).toBe(true);
    expect((await check(c)).unverified.map((u) => u.id)).toEqual([x.rq, y.rq]);
  });

  // V5-01 #454
  it('verification of an independent milestone proceeds while a capability, a job, a reviewer and a grant are pending', async () => {
    const c = await setup();
    await planned(c, [{ id: 'V', title: 'verify core' }, { id: 'J', title: 'bench' }, { id: 'R', title: 'review' }, { id: 'C', title: 'deploy' }], { releaseGates: ['release-verify', 'review', 'release-grant'] });
    await setPlanBlocker({ ...lib(c), id: 'cap', cause: 'GPU runner unavailable', prerequisite: 'runner online', milestone: 'C' });
    await startJob({ ...lib(c), jobId: 'bench', kind: 'bench', blocks: 'J' });
    await startJob({ ...lib(c), jobId: 'rev', kind: 'review', blocks: 'R' });
    const step = nextStep(plan(c));
    expect(step.kind).toBe('await-job');
    expect(step.jobs.map((j) => j.jobId)).toEqual(['bench', 'rev']);
    expect(step.ready).toEqual({ milestone: 'V', action: 'Start V: verify core' });
    expect((await startJob({ ...lib(c), jobId: 'core', kind: 'verify', blocks: 'V' })).ok).toBe(true);
    await endJob({ ...lib(c), jobId: 'core', outcome: 'success', ref: 'vitest core PASS' });
    expect(plan(c).jobs.find((j) => j.jobId === 'core').status).toBe('success');
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toContain('release-grant');
  });

  // V5-01 #225
  it('while a required closure condition stays open, eligible independent tasks stay ready and their proof is credited', async () => {
    const c = await setup();
    const [a, b] = await reqs(c, ['Add the login rate limit.', 'Add the footer copyright year.']);
    await setPlan({ ...lib(c), objective: 'x', milestones: [{ id: 'M', title: 'm' }] });
    await setPlanBlocker({ ...lib(c), id: 'sec', cause: 'security sign-off pending', prerequisite: 'security team approves the limit' });
    const g = await loadGraph(c);
    g.setBlocker(a.task, { code: 'needs-signoff', reason: 'security sign-off pending' });
    await persistGraph(g, c);
    expect((await loadGraph(c)).readySet().map((t) => t.id)).toEqual([b.task]);
    expect((await record(c, b.ac, { kind: 'test', ref: 'footer ok', taskId: b.task })).ok).toBe(true);
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.items).toEqual([`${a.rq}: no verified AC evidence`, 'plan blocker sec: security sign-off pending; resume when: security team approves the limit']);
  });

  // V5-01 #105
  it('an obligation whose source is incomplete stays pending while independently supported work is counted satisfied', async () => {
    const c = await setup();
    const [big, small] = await reqs(c, [`Implement the importer. ${'filler words '.repeat(4000)}`, 'Add the export button.']);
    fs.unlinkSync(path.join(missionDir(c.projectRoot, c.missionId), big.prompt.fullRef));
    await record(c, big.ac, { kind: 'test', ref: 'importer ok', taskId: big.task });
    let r = await check(c);
    expect(r.unverified.map((u) => u.id)).toEqual([small.rq]);
    expect(r.refused).toEqual([{ id: big.rq, promptId: big.prompt.promptId, reason: 'source-prompt-incomplete' }]);
    await record(c, small.ac, { kind: 'test', ref: 'export ok', taskId: small.task });
    r = await check(c);
    expect(r.requirements.satisfied).toBe(1);
    expect(r.unverified).toEqual([]);
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'refused' });
  });
});

describe('distinct outcomes and exact remaining conditions', () => {
  // V5-01 #453
  it('active, failed, waiting, blocked and verified outcomes are kept distinct', async () => {
    const c = await setup();
    await planned(c);
    const [act, fail, wait, blk, ver] = await reqs(c, ['Add A.', 'Add B.', 'Add C.', 'Add D.', 'Add E.']);
    const g = await loadGraph(c);
    g.setTaskStatus(act.task, 'in_progress');
    g.addEdge({ from: wait.task, to: act.task, type: 'DEPENDS_ON' });
    g.setBlocker(blk.task, { code: 'cap', reason: 'no creds' });
    g.recordEvidence(ver.ac, { kind: 'test', ref: 'E ok', taskId: ver.task });
    await persistGraph(g, c);
    await startJob({ ...lib(c), jobId: `job-${fail.task}`, kind: 'worker', key: fail.task });
    await endJob({ ...lib(c), jobId: `job-${fail.task}`, outcome: 'failure', ref: 'exit 2' });
    const s = (await loadGraph(c)).state;
    expect([s.tasks[act.task].status, s.tasks[wait.task].status, s.tasks[ver.task].status]).toEqual(['in_progress', 'pending', 'verified']);
    expect(s.blockers[blk.task]).toMatchObject({ code: 'cap', reason: 'no creds' });
    expect((await loadGraph(c)).readySet().map((t) => t.id)).toEqual([fail.task]); // waiting and blocked are not ready
    expect(plan(c).jobs[0]).toMatchObject({ status: 'failure', ref: 'exit 2' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', job: { jobId: `job-${fail.task}` } });
    expect(g.setTaskStatus(act.task, 'verified')).toBe(false); // verified is never set by status alone
  });

  // V5-01 #459
  it('a genuine outstanding prerequisite yields the exact next safe condition in the plan, closure and restore views', async () => {
    const c = await setup();
    await planned(c, [{ id: 'F', title: 'final verify' }]);
    await reqs(c, ['Add the CSV import.']);
    await setPlanBlocker({ ...lib(c), id: 'fixture', cause: 'production fixture missing', prerequisite: 'owner uploads fixtures/prod.csv' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'fixture', prerequisite: 'owner uploads fixtures/prod.csv' }] });
    expect((await check(c)).items).toContain('plan blocker fixture: production fixture missing; resume when: owner uploads fixtures/prod.csv');
    await clearPlanBlocker({ ...lib(c), id: 'fixture' });
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'F', action: 'Start F: final verify' });
  });

  // V5-01 #497
  it('each remaining required condition is named by its actual blocker and next safe resume trigger', async () => {
    const c = await setup();
    await planned(c);
    const [a] = await reqs(c, ['Add the billing export.']);
    await dispatchStart({ ...c, toolUseId: 'bg1', description: 'worker', background: true });
    await setPlanBlocker({ ...lib(c), id: 'creds', cause: 'billing sandbox key missing', prerequisite: 'owner sets BILLING_KEY' });
    await setPlanBlocker({ ...lib(c), id: 'legal', cause: 'export wording not approved' });
    const r = await check(c);
    expect(r.items).toEqual([
      `${a.rq}: no verified AC evidence`,
      'open job bg1',
      'plan blocker creds: billing sandbox key missing; resume when: owner sets BILLING_KEY',
      'plan blocker legal: export wording not approved; resume trigger not recorded',
    ]);
    expect(r.blockers).toEqual([{ id: 'creds', cause: 'billing sandbox key missing' }, { id: 'legal', cause: 'export wording not approved' }]);
  });

  // V5-01 #226
  it('plan progress, implementation status, local test and release proof stay separate kinds of proof', async () => {
    const c = await setup();
    await planned(c, [{ id: 'S', title: 'ship' }]);
    const [a] = await reqs(c, ['Add the export and publish it to npm.']);
    await updateMilestone({ ...lib(c), id: 'S', status: 'done', evidenceRefs: ['plan says done'] }); // plan
    const g = await loadGraph(c);
    g.setTaskStatus(a.task, 'done_unverified'); // implementation
    await persistGraph(g, c);
    expect((await check(c)).unverified).toEqual([{ id: a.rq, reason: 'unverified-ac' }]);
    await record(c, a.ac, { kind: 'test', ref: 'local vitest PASS', taskId: a.task }); // local test
    let r = await check(c);
    expect(r.unverified).toEqual([]);
    expect(r.release).toMatchObject({ code: 'release-receipt-missing' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toEqual(['release-verify', 'review']); // local test is not release proof
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'post-publish PASS' }); // release proof
    r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
});
