// @test-size medium
import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, grantRelease, setPlanBlocker, clearPlanBlocker,
  readPlan, nextStep, publishDecision, explainMissing, updateMilestone,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const MS = [
  { id: 'A', title: 'shared contract' },
  { id: 'B', title: 'dependent work', after: ['A'] },
  { id: 'C', title: 'independent docs', after: [] },
];
async function planned(ctx, milestones = MS) {
  await setPlan({ ...ctx, objective: 'o', milestones });
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
}
const step = (ctx) => nextStep(readPlan(ctx.projectRoot, ctx.missionId));

describe('V5-04 plan readiness and authority', () => {
  // V5-04 #83
  it('while the job gating the critical path runs, independent work is ready and the dependent is not', async () => {
    const ctx = await setup();
    await planned(ctx, [
      { id: 'C', title: 'independent docs' },
      { id: 'A', title: 'shared contract' },
      { id: 'B', title: 'dependent work', after: ['A'] },
    ]);
    await startJob({ ...ctx, jobId: 'j1', kind: 'review', blocks: 'A' });
    const s = step(ctx);
    expect(s.kind).toBe('await-job');
    expect(s.jobs[0].blocks).toBe('A');
    expect(s.ready.milestone).toBe('C');
  });

  // V5-04 #83
  it('when only the dependent remains it is not offered while the gating job runs', async () => {
    const ctx = await setup();
    await planned(ctx);
    await updateMilestone({ ...ctx, id: 'C', status: 'done' });
    await startJob({ ...ctx, jobId: 'j1', kind: 'review', blocks: 'A' });
    const s = step(ctx);
    expect(s.kind).toBe('await-job');
    expect(s.ready).toBeUndefined();
  });

  // V5-04 #83
  it('with the gating job ended the critical-path milestone itself is the next step', async () => {
    const ctx = await setup();
    await planned(ctx);
    const s = step(ctx);
    expect(s).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });

  // V5-04 #470
  it('a milestone-scoped approval blocker parks only that milestone and other work continues', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setPlanBlocker({ ...ctx, id: 'bk1', cause: 'owner approval pending', prerequisite: 'owner grant', milestone: 'A' });
    const s = step(ctx);
    expect(s.kind).toBe('milestone');
    expect(s.milestone).toBe('C');
  });

  // V5-04 #470
  it('a global blocker stops all work and clearing it lets preparation resume', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setPlanBlocker({ ...ctx, id: 'g1', cause: 'missing credential', prerequisite: 'token' });
    expect(step(ctx).kind).toBe('blocked');
    await clearPlanBlocker({ ...ctx, id: 'g1' });
    expect(step(ctx).kind).toBe('milestone');
  });

  // V5-04 #470
  it('publish stays not-eligible naming the missing grant while other gates are satisfied', async () => {
    const ctx = await setup();
    await planned(ctx);
    for (const kind of ['review', 'verify']) await addEvidence({ ...ctx, kind, ref: `${kind}-ref` });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    const d = publishDecision(st, { version: '1.0.0', requiredEvidence: ['review', 'verify', 'release-grant'] });
    expect(d).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
  });

  // V5-04 #469
  it('an existing grant is reused for the exact action and version without a new request', async () => {
    const ctx = await setup();
    await planned(ctx);
    await grantRelease({ ...ctx, version: '1.0.0', by: 'owner' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: ['release-grant'] }).decision).toBe('eligible');
  });

  // V5-04 #469
  it('a grant recorded for another version does not authorize this action', async () => {
    const ctx = await setup();
    await planned(ctx);
    await grantRelease({ ...ctx, version: '1.0.1', by: 'owner' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    const d = publishDecision(st, { version: '1.0.0', requiredEvidence: ['release-grant'] });
    expect(d.decision).toBe('not-eligible');
    expect(explainMissing(st, { version: '1.0.0', requiredEvidence: ['release-grant'] })[0]).toContain('granted for publish@1.0.1');
  });

  // V5-04 #471
  it('a changed intended channel invalidates a latest-channel grant', async () => {
    const ctx = await setup();
    await planned(ctx);
    await grantRelease({ ...ctx, version: '1.0.0' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: ['release-grant'], channel: 'latest' }).decision).toBe('eligible');
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: ['release-grant'], channel: 'beta' }).decision).toBe('not-eligible');
  });

  // V5-04 #471
  it('a changed candidate marks earlier proof and authority stale and names them', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'review', ref: 'r1' });
    await grantRelease({ ...ctx, version: '1.0.0' });
    await setCandidate({ ...ctx, id: 'cand-2', version: '1.0.0' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    const d = publishDecision(st, { version: '1.0.0', requiredEvidence: ['review', 'release-grant'] });
    expect(d.missing).toEqual(['review', 'release-grant']);
    expect(explainMissing(st, { version: '1.0.0', requiredEvidence: ['review', 'release-grant'] })[0]).toContain('superseded candidate cand-1');
  });
});
