// V5-14 wave 6: evidence keeps its producer, and another session continues from persisted state alone.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { acquireController, CONTROLLER_TTL_MS } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  setPlan, setCandidate, addEvidence, grantRelease, readPlan, nextStep, publishDecision, updateMilestone, recordDecision, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

describe('V5-14 evidence producer and continuation', () => {
  // V5-14 #53
  it('evidence written by a session keeps that session and the controller generation as its producer', async () => {
    const c = await setup('sA');
    await setPlan({ ...c, objective: 'x', milestones: [{ id: 'm', title: 'm' }] });
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sA' });
    await addEvidence({ ...c, sessionKey: 'sA', kind: 'review', ref: 'r1' });
    await addEvidence({ ...c, sessionKey: null, kind: 'release-verify', ref: 'rv1' }); // no session: no producer claimed
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.kind === 'review').by).toMatchObject({ session: 'sA', generation: 1 });
    expect(ev.find((e) => e.kind === 'release-verify').by).toBeUndefined();
  });
  // V5-14 #53
  it('after a controller takeover the earlier producer generation stays distinguishable from the new one', async () => {
    const c = await setup('sA');
    await setPlan({ ...c, objective: 'x', milestones: [{ id: 'm', title: 'm' }] });
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sA' });
    await addEvidence({ ...c, sessionKey: 'sA', kind: 'review', ref: 'old' });
    // the clock of the takeover is past sA's lease, however long the steps above took
    const take = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sB', now: Date.now() + CONTROLLER_TTL_MS + 1000 });
    expect(take.ok).toBe(true);
    await addEvidence({ ...c, sessionKey: 'sB', kind: 'review', ref: 'new' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    const g = (ref) => ev.find((e) => e.ref === ref).by;
    expect(g('old')).toMatchObject({ session: 'sA' });
    expect(g('new')).toMatchObject({ session: 'sB' });
    expect(g('new').generation).toBeGreaterThan(g('old').generation ?? 0);
  });
  // V5-14 #54 #55
  it('a fresh reader with no cached fold derives the same next action, candidate and release decision from the log', async () => {
    const c = await setup('sA');
    await setPlan({ ...c, objective: 'ship', releaseGates: ['review', 'release-grant'], milestones: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] });
    await updateMilestone({ ...c, id: 'a', status: 'done' });
    await setCandidate({ ...c, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...c, kind: 'review', ref: 'r', candidate: 'cand-1' });
    await grantRelease({ ...c, version: '1.0.0', candidate: 'cand-1' });
    const warm = readPlan(c.projectRoot, c.missionId);
    expect(fs.existsSync(_planFoldFile(c.projectRoot, c.missionId))).toBe(true);
    fs.rmSync(_planFoldFile(c.projectRoot, c.missionId));
    const cold = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(cold)).toEqual(nextStep(warm));
    expect(nextStep(cold)).toMatchObject({ kind: 'milestone', milestone: 'b' });
    expect(cold.candidate.id).toBe('cand-1');
    expect(publishDecision(cold, { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
  });
  // V5-14 #54
  it('a corrupt cached fold never changes the continuation: the reader rebuilds from the event log', async () => {
    const c = await setup('sA');
    await setPlan({ ...c, objective: 'x', milestones: [{ id: 'a', title: 'A' }] });
    await recordDecision({ ...c, id: 'd1', decision: 'use sqlite', scope: 'storage' });
    readPlan(c.projectRoot, c.missionId);
    fs.writeFileSync(_planFoldFile(c.projectRoot, c.missionId), '{not json');
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.decisions[0]).toMatchObject({ id: 'd1', decision: 'use sqlite', scope: 'storage' });
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'a' });
  });
});
