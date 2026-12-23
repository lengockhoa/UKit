// @test-size small
// V5-14 mission ownership on the shipped runtime: approval waits, release grants, candidate changes and stale decisions.
// 5 cases, one temp mission per case.
import { afterEach, describe, expect, it } from 'vitest';
import { missionSetup, missionCleanRoots, runtimeUrl, loadGraph } from '../b37/lane5-helpers.mjs';

const plan = await import(runtimeUrl('runtime/mission/plan.mjs'));
const hooks = await import(runtimeUrl('runtime/mission/hooks.mjs'));
const delay = await import(runtimeUrl('runtime/mission/delay.mjs'));
const goal = await import(runtimeUrl('runtime/mission/goal.mjs'));
const controller = await import(runtimeUrl('runtime/mission/controller.mjs'));
const { ensureMission } = await import(runtimeUrl('runtime/mission/store.mjs'));

afterEach(missionCleanRoots);

const PUBLISH = 'npm publish --tag latest';
const guard = (ctx) => plan.guardCommand(PUBLISH, { st: plan.readPlan(ctx.projectRoot, ctx.missionId) });
async function mission() {
  const s = await missionSetup('owner');
  return { ...s, ctx: { projectRoot: s.projectRoot, missionId: s.missionId } };
}

describe('V5-14 mission owner state', () => {
  it('V5-14:173 one session waiting for permission keeps its wait while independent work and another session progress', async () => {
    const { ctx } = await mission();
    ensureMission({ projectRoot: ctx.projectRoot, sessionKey: 'other' });
    await plan.setPlan({ ...ctx, objective: 'ship', milestones: [{ id: 'docs' }, { id: 'gate' }, { id: 'ship', after: ['gate'] }] });
    const step = (hook_event_name, session_id, extra = {}) => hooks.approvalDelayStep({ projectRoot: ctx.projectRoot, config: {}, payload: { hook_event_name, session_id, ...extra } });
    const prompt = { notification_type: 'permission_prompt', message: 'permission needed' };
    const waits = () => delay.openAutoDelays(ctx.projectRoot, ctx.missionId, 'approval').sort();

    await step('Notification', 'owner', prompt);
    expect(await plan.startJob({ ...ctx, jobId: 'j1', kind: 'release-verify', blocks: 'gate' })).toMatchObject({ ok: true });
    // work that does not depend on the waiting gate is offered, done by the other session, and recorded
    expect(plan.nextStep(plan.readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'await-job', ready: { milestone: 'docs' } });
    await step('Notification', 'other', prompt);
    expect(waits()).toEqual(['auto-approval:other', 'auto-approval:owner']);
    await step('PreToolUse', 'other');
    expect(waits()).toEqual(['auto-approval:owner']);
    expect(await plan.updateMilestone({ ...ctx, id: 'docs', status: 'done' })).toMatchObject({ ok: true });
    const mid = plan.readPlan(ctx.projectRoot, ctx.missionId);
    expect(mid.milestones.find((m) => m.id === 'docs').status).toBe('done');
    // the dependent milestone is not released by that progress, and the first wait is still open
    expect(plan.nextStep(mid).ready).toBeUndefined();
    expect(waits()).toEqual(['auto-approval:owner']);
    await step('PreToolUse', 'owner');
    expect(waits()).toEqual([]);
  });

  it('V5-14:129 only a grant from the controlling session authorizes the effect; other roles add evidence that cannot', async () => {
    const { ctx } = await mission();
    await plan.setPlan({ ...ctx, objective: 'ship', releaseGates: ['review', 'release-grant'] });
    await plan.setCandidate({ ...ctx, id: 'sha-a', version: '9.9.9' });
    expect(await controller.acquireController({ ...ctx, sessionKey: 'owner' })).toMatchObject({ ok: true });

    expect(await plan.grantRelease({ ...ctx, version: '9.9.9', sessionKey: 'reviewer' })).toMatchObject({ ok: false, controllerHeld: true });
    // a reviewer lane without a session key contributes its own scoped evidence, kept as evidence
    expect(await plan.addEvidence({ ...ctx, kind: 'review', ref: 'review-1', summary: 'looks publishable' })).toMatchObject({ ok: true });
    expect(guard(ctx)).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    expect(plan.readPlan(ctx.projectRoot, ctx.missionId).evidence.map((e) => e.kind)).toEqual(['review']);

    expect(await plan.grantRelease({ ...ctx, version: '9.9.9', by: 'owner', sessionKey: 'owner' })).toMatchObject({ ok: true });
    expect(guard(ctx)).toMatchObject({ allowed: true, kind: 'publish' });
    const grant = plan.readPlan(ctx.projectRoot, ctx.missionId).evidence.find((e) => e.kind === 'release-grant');
    expect(grant).toMatchObject({ ref: 'publish@9.9.9', candidate: 'sha-a', by: { session: 'owner' } });
  });

  it('V5-14:128 tightening the release guard keeps the requirement and scope the decision was made for', async () => {
    const { ctx } = await mission();
    await plan.setPlan({ ...ctx, objective: 'ship 9.9.9', scope: 'package only', releaseGates: ['review'] });
    await plan.setCandidate({ ...ctx, id: 'sha-a', version: '9.9.9' });
    await plan.addEvidence({ ...ctx, kind: 'review', ref: 'review-1' });
    await plan.recordDecision({ ...ctx, id: 'D1', decision: 'publish needs a review', reqId: 'R-9', scope: 'npm publish of the package' });
    const refs = () => plan.readPlan(ctx.projectRoot, ctx.missionId).decisions.map(({ id, reqId, scope, candidate }) => ({ id, reqId, scope, candidate }));
    const before = refs();
    expect(before).toEqual([{ id: 'D1', reqId: 'R-9', scope: 'npm publish of the package', candidate: 'sha-a' }]);
    expect(guard(ctx)).toMatchObject({ allowed: true });

    await plan.setPlan({ ...ctx, objective: 'ship 9.9.9', scope: 'package only', releaseGates: ['review', 'release-grant'] });
    expect(guard(ctx)).toMatchObject({ allowed: false, missing: ['release-grant'] });
    expect(refs()).toEqual(before);
    expect(plan.readPlan(ctx.projectRoot, ctx.missionId).scope).toBe('package only');
  });

  it('V5-14:160 the controlling session alone changes candidate and policy; other evidence stays on its own candidate', async () => {
    const { ctx } = await mission();
    const policy = { objective: 'ship', releaseGates: ['review'] };
    await controller.acquireController({ ...ctx, sessionKey: 'owner' });
    await plan.setPlan({ ...ctx, ...policy, sessionKey: 'owner' });
    await plan.setCandidate({ ...ctx, id: 'sha-a', version: '9.9.9', sessionKey: 'owner' });
    await plan.addEvidence({ ...ctx, kind: 'review', ref: 'review-a', candidate: 'sha-a' });

    for (const refused of [
      await plan.setCandidate({ ...ctx, id: 'sha-x', version: '9.9.9', sessionKey: 'other' }),
      await plan.setPlan({ ...ctx, objective: 'ship', releaseGates: ['none'], sessionKey: 'other' }),
    ]) expect(refused).toMatchObject({ ok: false, controllerHeld: true });
    let st = plan.readPlan(ctx.projectRoot, ctx.missionId);
    expect([st.candidate.id, st.releaseGates]).toEqual(['sha-a', ['review']]);
    expect(guard(ctx).allowed).toBe(true);

    // the owner moves the candidate: the old review stays attached to sha-a and no longer satisfies the guard
    await plan.setCandidate({ ...ctx, id: 'sha-b', version: '9.9.9', sessionKey: 'owner' });
    st = plan.readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.evidence.find((e) => e.ref === 'review-a')).toMatchObject({ candidate: 'sha-a', stale: true });
    expect(guard(ctx)).toMatchObject({ allowed: false, missing: ['review'] });
    await plan.addEvidence({ ...ctx, kind: 'review', ref: 'review-late', candidate: 'sha-a' });
    expect(guard(ctx).allowed).toBe(false);
    await plan.setPlan({ ...ctx, objective: 'ship', releaseGates: ['review', 'release-verify'], sessionKey: 'owner' });
    expect(guard(ctx).missing).toEqual(['review', 'release-verify']);
  });

  it('V5-14:144 owner steering, a new candidate, a lost capability and a changed grant each force reconsideration', async () => {
    const { ctx, sessionKey, projectRoot } = await mission();
    const say = (prompt) => hooks.captureStep({ projectRoot, payload: { prompt, session_id: sessionKey } });
    await say('Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.');
    const task = () => loadGraph(ctx).then((g) => Object.values(g.state.tasks)[0]);
    expect(await task()).toBeTruthy();
    await plan.setPlan({ ...ctx, objective: 'export', releaseGates: ['release-grant'] });
    await plan.setCandidate({ ...ctx, id: 'sha-a', version: '9.9.9' });
    await plan.recordDecision({ ...ctx, id: 'D1', decision: 'CSV only', taskId: (await task()).id });
    const d1 = async () => (await plan.decisionValidity(ctx)).find((d) => d.id === 'D1');
    expect(await d1()).toMatchObject({ valid: true });

    // authority: the grant covers one version of one candidate
    await plan.grantRelease({ ...ctx, version: '9.9.9' });
    expect(guard(ctx).allowed).toBe(true);
    await plan.setCandidate({ ...ctx, id: 'sha-b', version: '9.9.9' });
    expect(guard(ctx)).toMatchObject({ allowed: false, missing: ['release-grant'] });
    expect(await d1()).toMatchObject({ valid: false, reasons: ['candidate-changed'] });

    // steering: rebinding makes the decision current again, then a later owner prompt revises its task
    await plan.recordDecision({ ...ctx, id: 'D1', decision: 'CSV only', taskId: (await task()).id });
    expect(await d1()).toMatchObject({ valid: true });
    await say('Update the CSV export on the reports page to use semicolons.');
    expect((await d1()).reasons).toContain('task-revised');

    // capability: losing the verified native goal moves continuation back to UKit
    const native = { available: true, verified: true, operation: 'Goal', version: 'v1', state: { status: 'active', condition: 'export', observedAt: new Date().toISOString() } };
    expect(goal.goalSupport('claude', native).continuationOwner).toBe('host-native-goal');
    expect(goal.goalSupport('claude', { ...native, available: false }).continuationOwner).toBe('ukit-executor');
  });
});
