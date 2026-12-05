import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, updateMilestone, setCandidate, addEvidence, startJob, endJob, recordRelease, setNext,
  setPlanBlocker, clearPlanBlocker, readPlan, nextStep, publishDecision, reconcile, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

afterEach(cleanRoots);

const MS = [
  { id: 'A', title: 'first milestone', acceptance: 'tests pass' },
  { id: 'B', title: 'second milestone' },
];
async function planned(ctx) {
  expect((await setPlan({ ...ctx, objective: 'parent objective', milestones: MS })).ok).toBe(true);
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
}

describe('mission plan: canonical state', () => {
  it('no plan for small tasks: readPlan is null and restore has no PLAN section', async () => {
    const ctx = await setup();
    await feed(ctx, 'fix the typo in README');
    expect(readPlan(ctx.projectRoot, ctx.missionId)).toBeNull();
    const out = await renderRestore({ ...ctx, git: {} });
    expect(out.text).not.toMatch(/PLAN r/);
  });

  it('reviewer completes -> parent continues to the next eligible action automatically', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'commit, tag and publish 1.0.0' });
    expect((await startJob({ ...ctx, jobId: 'rev-1', kind: 'review', deadlineMs: 60_000 })).ok).toBe(true);
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId)).kind).toBe('await-job');
    expect((await startJob({ ...ctx, jobId: 'rev-dup', kind: 'review' })).reason).toBe('already-running');
    await endJob({ ...ctx, jobId: 'rev-1', outcome: 'success', ref: 'receipt.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'receipt.json' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st)).toEqual({ kind: 'action', action: 'commit, tag and publish 1.0.0' });
  });

  it('reviewer failure/timeout follows bounded recovery: retry, reassign, escalate', async () => {
    const ctx = await setup();
    await planned(ctx);
    const t0 = 1_000_000;
    await startJob({ ...ctx, jobId: 'r1', kind: 'review', deadlineMs: 1000, now: t0 });
    let st = readPlan(ctx.projectRoot, ctx.missionId, { now: t0 + 5000 });
    expect(st.jobs[0].status).toBe('timeout'); // deadline passed: never reported as still running
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job' }); // worker may be alive: reconcile first
    await endJob({ ...ctx, jobId: 'r1', outcome: 'timeout' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    await startJob({ ...ctx, jobId: 'r2', kind: 'review' });
    await endJob({ ...ctx, jobId: 'r2', outcome: 'failure' });
    st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
    const r3 = await startJob({ ...ctx, jobId: 'r3', kind: 'review', owner: 'other-reviewer' });
    expect(r3.attempt).toBe(3);
    await endJob({ ...ctx, jobId: 'r3', outcome: 'failure' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ strategy: 'escalate' });
  });

  it('candidate change invalidates only evidence and jobs bound to the old candidate', async () => {
    const ctx = await setup();
    await planned(ctx);
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'verify.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'receipt.json' });
    await addEvidence({ ...ctx, kind: 'baseline', ref: 'bench.txt', candidate: '' });
    expect(publishDecision(readPlan(ctx.projectRoot, ctx.missionId), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...ctx, id: 'cand-2', version: '1.0.0' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.evidence.filter((e) => e.stale).map((e) => e.kind).sort()).toEqual(['release-verify', 'review']);
    expect(st.evidence.find((e) => e.kind === 'baseline').stale).toBe(false);
    expect(publishDecision(st, { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });

  it('resume reconciles actual state and never repeats publication', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'gate', kind: 'release-verify' });
    let st = readPlan(ctx.projectRoot, ctx.missionId);
    const r = reconcile(st, { candidate: 'cand-1', version: '1.0.0', registryVersion: '1.0.0', liveJobIds: [] });
    expect(r.mismatches.join(' ')).toMatch(/registry already serves 1\.0\.0/);
    expect(r.mismatches.join(' ')).toMatch(/job gate .* not live/);
    expect(publishDecision(st, { version: '1.0.0', registryVersion: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...ctx, version: '1.0.0', gitHead: 'abc', verifiedRef: 'post-publish.json' });
    expect((await recordRelease({ ...ctx, version: '1.0.0', gitHead: 'abc' })).duplicate).toBe(true);
    st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.releases).toHaveLength(1);
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('already-published');
    expect(reconcile(st, { candidate: 'cand-9' }).mismatches[0]).toMatch(/candidate changed/);
  });

  it('intermediate release completion leaves the parent mission active', async () => {
    const ctx = await setup();
    await planned(ctx);
    await updateMilestone({ ...ctx, id: 'A', status: 'done', evidenceRefs: ['tests.log'] });
    await recordRelease({ ...ctx, version: '1.0.0' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.complete).toBe(false);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'B' });
    expect(renderPlan(st)).toMatch(/parent active/);
    await updateMilestone({ ...ctx, id: 'B', status: 'done' });
    expect(readPlan(ctx.projectRoot, ctx.missionId).complete).toBe(true);
  });

  it('a failure that ended before a later verified release no longer drives recovery', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'suite', kind: 'full-suite', candidate: '' });
    await endJob({ ...ctx, jobId: 'suite', outcome: 'failure' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId)).kind).toBe('recover-job');
    await recordRelease({ ...ctx, version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });

  it('owner STOP prevents further execution and survives resume', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'publish' });
    await feed(ctx, 'STOP', { ownerStop: true });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st).kind).toBe('stopped');
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('stopped');
    expect((await startJob({ ...ctx, jobId: 'x', kind: 'review' })).reason).toBe('owner-stop');
    const out = await renderRestore({ ...ctx, git: {} }); // resume = fresh read of disk state
    expect(out.text).toMatch(/owner STOP/);
    expect(out.text).toMatch(/next \(stopped\)/);
  });

  it('blockers record cause and exact prerequisite; clearing resumes the plan', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setPlanBlocker({ ...ctx, id: 'runner', cause: 'no win-arm64 runner', prerequisite: 'GitHub win-arm64 runner' });
    expect(renderPlan(readPlan(ctx.projectRoot, ctx.missionId))).toMatch(/runner needs GitHub win-arm64 runner/);
    await setPlanBlocker({ ...ctx, id: 'runner', cause: 'no win-arm64 runner', prerequisite: 'GitHub win-arm64 runner', milestone: 'A' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId))).toMatchObject({ kind: 'milestone', milestone: 'B' }); // independent work continues
    await clearPlanBlocker({ ...ctx, id: 'runner' });
    expect(nextStep(readPlan(ctx.projectRoot, ctx.missionId)).kind).toBe('milestone');
  });

  it('checkpoint carries the plan snapshot and next action', async () => {
    const ctx = await setup();
    await planned(ctx);
    await setNext({ ...ctx, action: 'start B', verified: 'A tests green' });
    const cp = await writeCheckpoint({ ...ctx, trigger: 'milestone' });
    expect(cp.plan).toMatchObject({ candidate: 'cand-1', complete: false, next: 'action' });
    expect(cp.nextAction).toBe('start B');
  });

  it('plan persistence does not alter the frozen release candidate fingerprint', async () => {
    const ctx = await setup();
    execFileSync('git', ['init', '-q'], { cwd: ctx.projectRoot });
    fs.writeFileSync(path.join(ctx.projectRoot, 'index.js'), 'export {};\n');
    const before = candidateFingerprint(ctx.projectRoot);
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'j', kind: 'review' });
    await writeCheckpoint({ ...ctx, trigger: 'job' });
    expect(candidateFingerprint(ctx.projectRoot)).toBe(before);
  });
});
