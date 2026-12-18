// V5-14 #125 #147 #165 #63: granted authority is reused without a repeat question, a new grant need is explained,
// one open request per choice, capability/readiness re-checked right before dispatch.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, addEvidence, grantRelease, setPlanBlocker, readPlan, publishDecision, explainMissing, guardCommand, nextStep,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const rd = (c) => readPlan(c.projectRoot, c.missionId);
const GATES = ['release-verify', 'review', 'release-grant'];
async function shipPlan(c, version = '2.0.0', cand = 'cand-1') {
  await setPlan({ ...c, objective: `ship ${version}`, releaseGates: GATES, milestones: [{ id: 'publish', title: 'publish' }] });
  await setCandidate({ ...c, id: cand, version });
  await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: cand });
  await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: cand });
}

describe('V5-14 already granted authority is reused (#125)', () => {
  it('after one grant the publish command is allowed and nothing is missing, so no second question is needed', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    expect(explainMissing(rd(c), { version: '2.0.0' })).toEqual(['release-grant: none recorded']);
    expect(guardCommand('npm publish', { st: rd(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    await grantRelease({ ...c, version: '2.0.0', by: 'owner' });
    expect(guardCommand('npm publish', { st: rd(c) })).toEqual({ allowed: true, kind: 'publish' });
    expect(explainMissing(rd(c), { version: '2.0.0' })).toEqual([]);
    // later unrelated evidence and a repeated identical grant keep the same authority valid
    await addEvidence({ ...c, kind: 'docs', ref: 'd', candidate: 'cand-1' });
    await grantRelease({ ...c, version: '2.0.0', by: 'owner' });
    expect(publishDecision(rd(c), { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(nextStep(rd(c))).toMatchObject({ kind: 'milestone', milestone: 'publish' });
  });
});

describe('V5-14 why a new decision or grant is necessary (#147)', () => {
  it('a changed candidate names the superseded evidence that no longer applies', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await grantRelease({ ...c, version: '2.0.0', by: 'owner' });
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' });
    const why = explainMissing(rd(c), { version: '2.0.0' });
    expect(why).toHaveLength(3);
    expect(why.join('\n')).toMatch(/release-grant: bound to superseded candidate cand-1, current is cand-2/);
    expect(why.join('\n')).toMatch(/review: bound to superseded candidate cand-1/);
  });
  it('a grant for another version is reported as such, not as missing', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    await grantRelease({ ...c, version: '1.9.9', by: 'owner' });
    expect(explainMissing(rd(c), { version: '2.0.0' })).toEqual(['release-grant: granted for publish@1.9.9, not publish@2.0.0']);
  });
  it('an eligible or unknown plan explains nothing', () => {
    expect(explainMissing(null, { version: '1' })).toEqual([]);
  });
});

describe('V5-14 one active request for the same open choice or grant (#165)', () => {
  it('a replayed blocked event for the same grant keeps exactly one open blocker', async () => {
    const c = await setup('codex');
    await shipPlan(c);
    for (let i = 0; i < 3; i += 1) await setPlanBlocker({ ...c, id: 'grant-publish', cause: 'needs owner release grant', prerequisite: 'release-grant publish@2.0.0', milestone: 'publish' });
    expect(rd(c).blockers.filter((b) => b.id === 'grant-publish')).toHaveLength(1);
    await setPlanBlocker({ ...c, id: 'other-choice', cause: 'pick lane', prerequisite: 'owner choice' });
    expect(rd(c).blockers.map((b) => b.id).sort()).toEqual(['grant-publish', 'other-choice']);
  });
});

describe('V5-14 readiness re-verified immediately before dispatch (#63)', () => {
  const start = (c, id, extra = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'codex', toolUseId: id, description: id, subagentType: 'general', cap: 8, ...extra });
  it('a controller taken over after the decision refuses the dispatch at the moment of dispatch', async () => {
    const c = await setup('A');
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A' })).ok).toBe(true);
    expect((await start(c, 'ok1')).ok).toBe(true);
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B', now: Date.now() + 20 * 60 * 1000 });
    expect(await start(c, 'late')).toMatchObject({ ok: false, controllerHeld: true });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'late')).toHaveLength(0);
  });
  it('an owner STOP arriving after the decision closes the dispatch and starts no job', async () => {
    const c = await setup('codex');
    expect((await start(c, 'before')).ok).toBe(true);
    await runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt: 'stop' } });
    const r = await start(c, 'after', { background: true });
    expect(r).toMatchObject({ ownerStop: true, jobStarted: false, jobReason: 'owner-stop' });
  });
  it('a route with no eligible worker is recorded blocked and starts nothing', async () => {
    const c = await setup('codex');
    const r = await start(c, 'nr', { routeBlocked: { preferred: 'unic-code', reason: 'unsupported' }, background: true });
    expect(r).toMatchObject({ routeBlocked: true, jobStarted: false, jobReason: 'route-blocked' });
  });
});
