// @test-size medium
// V5-02 wave-5: canonical task/Goal identity, result provenance and reconciliation of worker, background test and review results.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { goalStatus, recordGoalWork } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, jobRecovery, publishDecision, updateMilestone, setPlanBlocker,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const agent = (c, id, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...extra } });
const bg = (c, id, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const evs = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const firstAc = async (c) => Object.values((await loadGraph(c)).state.acs)[0];
const record = (c, acId, ev) => mutateGraph(lib(c), (g) => ({ ok: g.recordEvidence(acId, { missionId: c.missionId, ...ev }), why: g.lastRejection }));

async function planned(cand = 'cand-1') {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship export', milestones: [{ id: 'A', title: 'implement' }, { id: 'B', title: 'verify' }] });
  await setCandidate({ ...lib(c), id: cand, version: '1.0.0' });
  return c;
}

describe('one canonical task and Goal identity across assignments', () => {
  // V5-02 #8
  it('dispatch, background job and review work all carry the same Goal id', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    await agent(c, 'tw1');
    await bg(c, 'tb1', 'bq1');
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'review', outcome: 'APPROVED', ref: 'rv1' } });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toMatch(/^G-/);
    expect(evs(c, 'dispatch')[0].data.goalId).toBe(g.goalId);
    expect(evs(c, 'goal.job')[0].data.goalId).toBe(g.goalId);
    expect(evs(c, 'goal.work')[0].data.goalId).toBe(g.goalId);
    expect(evs(c, 'goal.activate')).toHaveLength(1);
  });
  // V5-02 #8
  it('the plan job for background work is owned by the Goal that launched it', async () => {
    const c = await planned();
    await prompt(c, 'Add a CSV export to the reports page.');
    await agent(c, 'tw1');
    await bg(c, 'tb1', 'bq2');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-bq2');
    expect(job).toMatchObject({ owner: g.goalId, candidate: 'cand-1', status: 'running' });
  });
  // V5-02 #122
  it('each assignment carries the root task id and its current revision', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const t = Object.values((await loadGraph(c)).state.tasks)[0];
    await agent(c, 'tw1', { task_id: t.id });
    expect(evs(c, 'dispatch')[0].data).toMatchObject({ taskId: t.id, taskRevision: 1 });
    await prompt(c, 'Update the CSV export on the reports page to use semicolons.');
    await agent(c, 'tw2', { task_id: t.id });
    expect(evs(c, 'dispatch')[1].data).toMatchObject({ taskId: t.id, taskRevision: 2 });
  });
  // V5-02 #122
  it('the requirement scope reaches the assignment through the bound task', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const g = await loadGraph(c);
    const t = Object.values(g.state.tasks)[0];
    await agent(c, 'tw1', { task_id: t.id });
    const d = evs(c, 'dispatch')[0].data;
    expect(g.state.tasks[d.taskId].reqIds.length).toBeGreaterThan(0);
    expect(g.state.reqs[g.state.tasks[d.taskId].reqIds[0]].text).toMatch(/CSV export/);
  });
});

describe('results are bound to their real worktree, job and candidate', () => {
  // V5-02 #123
  it('worker evidence keeps the worktree, job and candidate it ran on', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const ac = await firstAc(c);
    const r = await record(c, ac.id, { kind: 'test', ref: 'vitest export ok', taskId: ac.taskId, jobId: 'dispatch-tw1', worktree: '/wt/a', candidate: 'cand-7' });
    expect(r.value.ok).toBe(true);
    const e = (await loadGraph(c)).state.acs[ac.id].evidence[0];
    expect(e).toMatchObject({ jobId: 'dispatch-tw1', worktree: '/wt/a', candidate: 'cand-7', taskId: ac.taskId });
  });
  // V5-02 #130
  it('worker, background test and reviewer evidence stay distinct with their own source', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const ac = await firstAc(c);
    await record(c, ac.id, { kind: 'commit', ref: 'abc123', jobId: 'dispatch-w', worktree: '/wt/w' });
    await record(c, ac.id, { kind: 'test', ref: 'suite pass', jobId: 'bash-bq1' });
    await record(c, ac.id, { kind: 'review', ref: 'APPROVED r1', jobId: 'dispatch-rv' });
    const list = (await loadGraph(c)).state.acs[ac.id].evidence;
    expect(list.map((e) => [e.kind, e.jobId])).toEqual([['commit', 'dispatch-w'], ['test', 'bash-bq1'], ['review', 'dispatch-rv']]);
    expect(list[0].worktree).toBe('/wt/w');
    expect(list[1].worktree).toBeUndefined();
  });
  // V5-02 #130
  it('plan evidence keeps the producing session as provenance', async () => {
    const c = await planned();
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED', sessionKey: 'rev-session' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev[0].by).toEqual({ session: 'rev-session' });
    expect(ev[1].by).toBeUndefined();
  });
});

describe('mismatched identity is reconciled before the result is used', () => {
  // V5-02 #138 #346
  it('a result issued for another task is refused and the AC stays unverified', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const ac = await firstAc(c);
    const r = await record(c, ac.id, { kind: 'test', ref: 'other task pass', taskId: 'T-999' });
    expect(r.value).toEqual({ ok: false, why: 'foreign-task' });
    const g = await loadGraph(c);
    expect(g.state.acs[ac.id].status).not.toBe('verified');
    expect(evs(c, 'ac.reject')[0].data.rejection.reason).toBe('foreign-task');
  });
  // V5-02 #138 #346
  it('a result from another mission is refused', async () => {
    const c = await setup();
    await prompt(c, 'Add a CSV export to the reports page.');
    const ac = await firstAc(c);
    const r = await record(c, ac.id, { kind: 'test', ref: 'x', missionId: 'M-other' });
    expect(r.value.why).toBe('foreign-mission');
  });
  // V5-02 #145 #346
  it('a success that ran on another candidate is recorded as failure with both ids', async () => {
    const c = await planned('cand-1');
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test' });
    const r = await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', ref: 'pass', candidate: 'cand-0' });
    expect(r).toMatchObject({ ok: true, outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0' } });
    const j = readPlan(c.projectRoot, c.missionId).jobs[0];
    expect(j.status).toBe('failure');
    expect(j.candidateMismatch).toEqual({ requested: 'cand-1', executed: 'cand-0' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', job: { jobId: 'suite' }, strategy: 'retry' });
  });
  // V5-02 #145
  it('a success on the matching candidate is accepted', async () => {
    const c = await planned('cand-1');
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test' });
    const r = await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', ref: 'pass', candidate: 'cand-1' });
    expect(r.candidateMismatch).toBeUndefined();
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('success');
  });
  // V5-02 #145 #353
  it('a success whose executed scope differs from the requested scope is a failure', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', scope: 'tests/export' });
    const r = await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', scope: 'tests/other' });
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/export', executed: 'tests/other' } });
  });
  // V5-02 #353
  it('a success that reports no executed scope is kept but its scope is marked unknown', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', scope: 'tests/export' });
    await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', ref: 'exit 0' });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'success', executedScope: 'unknown' });
  });
  // V5-02 #346
  it('the Codex CLI path records a wrong-candidate result as failure too', async () => {
    const c = await planned('cand-1');
    const lines = [];
    const cli = (...argv) => runMission({ projectRoot: c.projectRoot, argv: ['plan', ...argv, '--session', c.sessionKey], log: (l) => lines.push(l), sessionKey: c.sessionKey });
    await cli('job', 'start', 'suite', 'test');
    await cli('job', 'end', 'suite', 'success', 'pass', '--candidate', 'cand-0');
    expect(lines.join('\n')).toMatch(/recorded as failure: result ran on candidate "cand-0"/);
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('failure');
  });
});
