// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import * as plan from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const TTL = 60_000;
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const start = async () => {
  const c = await setup('A');
  await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' } });
  await plan.setPlan({ ...base(c, 'A'), objective: 'o', milestones: [{ id: 'm1' }] });
  await plan.setCandidate({ ...base(c, 'A'), id: 'cand-1', version: '1.0.0' });
  return c;
};
const read = (c) => plan.readPlan(c.projectRoot, c.missionId);
const dec = (c, id) => read(c).decisions.find((d) => d.id === id);

describe('V5-15 in-flight work stays attributable to its original controller and operation', () => {
  // V5-15 #90 #151 #212
  it('a job keeps the session, generation, operation and candidate that started it after a controller takeover', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    expect((await plan.startJob({ ...base(c, 'A'), jobId: 'j-A', kind: 'verify', key: 'scoped-op' })).ok).toBe(true);
    await acquireController({ ...base(c, 'B'), ttlMs: 10 * 60_000, now: T0 + TTL + 1 });
    await plan.setCandidate({ ...base(c, 'B'), id: 'cand-2', version: '1.0.1' });
    expect((await plan.startJob({ ...base(c, 'B'), jobId: 'j-B', kind: 'verify', key: 'scoped-op' })).ok).toBe(true);
    const jobs = read(c).jobs;
    const a = jobs.find((j) => j.jobId === 'j-A');
    const b = jobs.find((j) => j.jobId === 'j-B');
    expect(a).toMatchObject({ kind: 'verify', key: 'scoped-op', candidate: 'cand-1', by: { session: 'A', generation: 1 } });
    expect(b).toMatchObject({ candidate: 'cand-2', by: { session: 'B', generation: 2 } });
  });

  // V5-15 #90 #151 #212
  it('accepted evidence keeps its producing session and generation after the controller changes', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await plan.addEvidence({ ...base(c, 'A'), kind: 'test', ref: 'run-1', summary: 'scoped run' });
    await acquireController({ ...base(c, 'B'), ttlMs: 10 * 60_000, now: T0 + TTL + 1 });
    await plan.addEvidence({ ...base(c, 'B'), kind: 'test', ref: 'run-2' });
    const ev = read(c).evidence;
    expect(ev.find((e) => e.ref === 'run-1').by).toEqual({ session: 'A', generation: 1 });
    expect(ev.find((e) => e.ref === 'run-2').by).toEqual({ session: 'B', generation: 2 });
  });
});

describe('V5-15 decisions are bound to task, requirement and candidate', () => {
  // V5-15 #93 #215
  it('a decision records task, requirement and the candidate current at decision time, and is marked stale when the candidate moves on', async () => {
    const c = await start();
    await plan.recordDecision({ ...base(c, 'A'), id: 'd1', decision: 'reuse the scoped helper', taskId: 'T-1', reqId: 'AC-2' });
    await plan.setCandidate({ ...base(c, 'A'), id: 'cand-2', version: '1.0.1' });
    expect(dec(c, 'd1')).toMatchObject({ taskId: 'T-1', reqId: 'AC-2', candidate: 'cand-1', stale: true });
    expect(read(c).candidate.id).toBe('cand-2');
    expect(plan.renderPlan(read(c), 3000)).toContain('made on superseded candidate cand-1');
  });

  // V5-15 #93 #215
  it('a decision recorded under a new candidate is bound to that candidate, and an explicit candidate wins', async () => {
    const c = await start();
    await plan.setCandidate({ ...base(c, 'A'), id: 'cand-2', version: '1.0.1' });
    await plan.recordDecision({ ...base(c, 'A'), id: 'd2', decision: 'x', taskId: 'T-9' });
    await plan.recordDecision({ ...base(c, 'A'), id: 'd3', decision: 'y', candidate: 'cand-1' });
    expect(dec(c, 'd2')).toMatchObject({ candidate: 'cand-2', stale: false });
    expect(dec(c, 'd3')).toMatchObject({ candidate: 'cand-1', stale: true });
  });

  // V5-15 #93 #215
  it('revising a decision keeps its requirement and task unless new ones are given', async () => {
    const c = await start();
    await plan.recordDecision({ ...base(c, 'A'), id: 'd1', decision: 'first', taskId: 'T-1', reqId: 'AC-2' });
    await plan.recordDecision({ ...base(c, 'A'), id: 'd1', decision: 'second' });
    expect(dec(c, 'd1')).toMatchObject({ decision: 'second', taskId: 'T-1', reqId: 'AC-2', revisedFrom: 'first' });
  });
});

describe('V5-15 blockers name their actual cause and the resume prerequisite', () => {
  // V5-15 #497
  it('a blocker keeps its cause and exact prerequisite visible and is not a pass; clearing it removes it', async () => {
    const c = await start();
    await plan.setPlanBlocker({ ...base(c, 'A'), id: 'b1', cause: 'registry credential missing', prerequisite: 'owner provides npm token', milestone: 'm1' });
    const st = read(c);
    expect(st.blockers.find((b) => b.id === 'b1')).toMatchObject({ cause: 'registry credential missing', prerequisite: 'owner provides npm token', milestone: 'm1' });
    expect(plan.renderPlan(st, 2000)).toContain('b1 needs owner provides npm token');
    // the only milestone is parked by the blocker, so the plan reports blocked (never complete) and names the prerequisite
    const next = plan.nextStep(st);
    expect(next.kind).toBe('blocked');
    expect(next.blockers.find((b) => b.id === 'b1')).toMatchObject({ prerequisite: 'owner provides npm token' });
    await plan.clearPlanBlocker({ ...base(c, 'A'), id: 'b1' });
    expect(read(c).blockers.find((b) => b.id === 'b1')).toBeUndefined();
  });

  // V5-15 #497
  it('two independent blockers stay separately identified by their own cause', async () => {
    const c = await start();
    await plan.setPlanBlocker({ ...base(c, 'A'), id: 'b1', cause: 'cause one', prerequisite: 'p1' });
    await plan.setPlanBlocker({ ...base(c, 'A'), id: 'b2', cause: 'cause two', prerequisite: 'p2' });
    await plan.clearPlanBlocker({ ...base(c, 'A'), id: 'b1' });
    const left = read(c).blockers;
    expect(left.map((b) => b.id)).toEqual(['b2']);
    expect(left[0]).toMatchObject({ cause: 'cause two', prerequisite: 'p2' });
  });
});

describe('V5-15 exact recovery condition for a failed job', () => {
  // V5-15 #240
  it('recovery is retry until the attempt cap, then reassign, then escalate, from counted failures', async () => {
    const c = await start();
    const fail = async (id) => { await plan.startJob({ ...base(c, 'A'), jobId: id, kind: 'audit', key: 'k' }); await plan.endJob({ ...base(c, 'A'), jobId: id, outcome: 'failure' }); };
    await fail('f1');
    let st = read(c);
    expect(plan.jobRecovery(st, st.jobs[0])).toBe('retry');
    await fail('f2');
    st = read(c);
    expect(plan.jobRecovery(st, st.jobs[0])).toBe('reassign');
    await fail('f3');
    st = read(c);
    expect(plan.jobRecovery(st, st.jobs[0])).toBe('escalate');
  });
});
