import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, updateMilestone, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// V5-03 lifecycle acceptance: a changed input re-opens the decision instead of reusing stale evidence, and an
// independent ready branch keeps moving while a dependency job is still running.
afterEach(cleanRoots);

const MS = [
  { id: 'build', title: 'build candidate' },
  { id: 'docs', title: 'update docs' },
  { id: 'ship', title: 'publish candidate' },
];
const read = (ctx) => readPlan(ctx.projectRoot, ctx.missionId);

describe('V5-03 lifecycle: reassessment and independent branches', () => {
  it('changed input (new candidate) re-opens the publish decision instead of reusing the old verdict', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship 1.0.0', milestones: MS });
    await setCandidate({ ...ctx, id: 'cand-a', version: '1.0.0' });
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'v.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'r.json' });
    expect(publishDecision(read(ctx), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...ctx, id: 'cand-b', version: '1.0.0' }); // input changed after the decision
    expect(publishDecision(read(ctx), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });

  it('changed scope (plan revision) is reassessed: a dropped milestone no longer drives next step', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship 1.0.0', milestones: MS });
    expect(nextStep(read(ctx))).toMatchObject({ kind: 'milestone', milestone: 'build' });
    await setPlan({ ...ctx, objective: 'docs only', milestones: [MS[1]] });
    const st = read(ctx);
    expect(st.revision).toBe(2);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'docs' });
  });

  it('independent ready branch (declared after) proceeds while a dependency job runs', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship 1.0.0', milestones: [MS[0], { ...MS[2] }, { ...MS[1], after: ['build'] }] });
    await updateMilestone({ ...ctx, id: 'build', status: 'done' });
    expect((await startJob({ ...ctx, jobId: 'gate', kind: 'release-verify', blocks: 'ship', deadlineMs: 60_000 })).ok).toBe(true);
    const n = nextStep(read(ctx));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toMatchObject({ milestone: 'docs' });
    expect(renderPlan(read(ctx))).toMatch(/meanwhile Start docs/);
    await endJob({ ...ctx, jobId: 'gate', outcome: 'success' });
    expect(nextStep(read(ctx))).toMatchObject({ kind: 'milestone', milestone: 'ship' }); // plan order resumes
  });

  it('a job without a milestone gate keeps blocking everything (no guessed independence)', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship 1.0.0', milestones: MS });
    await startJob({ ...ctx, jobId: 'suite', kind: 'full-suite', blocks: 'commit and tag', deadlineMs: 60_000 });
    expect(nextStep(read(ctx)).ready).toBeUndefined();
  });

  it('a downstream milestone is never offered while the job gating its predecessor runs (plan order)', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship', milestones: [MS[0], { id: 'test', title: 'run tests' }, MS[2]] });
    await updateMilestone({ ...ctx, id: 'build', status: 'done' });
    await startJob({ ...ctx, jobId: 'suite', kind: 'full-suite', blocks: 'test', deadlineMs: 60_000 });
    const n = nextStep(read(ctx));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toBeUndefined();
    expect(renderPlan(read(ctx))).not.toMatch(/meanwhile/);
  });

  it('declared after on a waiting milestone keeps it unready; an earlier milestone in plan order is offered', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship', milestones: [
      { id: 'docs', title: 'update docs' }, MS[0], { id: 'ship', title: 'publish', after: ['build'] },
    ] });
    await startJob({ ...ctx, jobId: 'b', kind: 'build', blocks: 'build', deadlineMs: 60_000 });
    expect(nextStep(read(ctx)).ready).toMatchObject({ milestone: 'docs' });
  });

  it('only the waiting milestone is skipped: no free branch -> plain await', async () => {
    const ctx = await setup();
    await setPlan({ ...ctx, objective: 'ship', milestones: [MS[2]] });
    await startJob({ ...ctx, jobId: 'gate', kind: 'release-verify', blocks: 'ship', deadlineMs: 60_000 });
    expect(nextStep(read(ctx))).toMatchObject({ kind: 'await-job' });
    expect(nextStep(read(ctx)).ready).toBeUndefined();
  });
});
