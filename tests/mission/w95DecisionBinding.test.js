// @test-size medium
// Wave 9 (N=5): decisions, evidence and in-flight jobs stay bound to task, requirement, candidate and producing
// controller; validation happens at the guard before a downstream effect; uncertain work is reconciled before reuse.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, recordDecision, startJob, endJob, readPlan, nextStep, publishDecision,
  guardCommand, reconcile, renderPlan, intendMutation, confirmMutation, setPlanBlocker, recordRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, releaseController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); const code = process.exitCode; process.exitCode = 0; return { out: lines.join('\n'), code }; };

async function planned(cand = 'cand-A') {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship', milestones: [{ id: 'impl', title: 'implement' }, { id: 'release', title: 'publish' }] });
  await setCandidate({ ...A(c), id: cand, version: '2.0.0' });
  return c;
}

describe('decisions bound to task, requirement and candidate', () => {
  // V5-07 #93
  // V5-07 #215
  it('a decision names its task, requirement and candidate and becomes stale (reassess) when the candidate changes', async () => {
    const c = await planned();
    await recordDecision({ ...A(c), id: 'D-timing', decision: 'review after integration, not per worker', taskId: 'T-4', reqId: 'AC-2', scope: 'review timing' });
    expect(st(c).decisions[0]).toMatchObject({ id: 'D-timing', taskId: 'T-4', reqId: 'AC-2', candidate: 'cand-A', scope: 'review timing' });
    expect(st(c).decisions[0].stale).toBe(false);
    await setCandidate({ ...A(c), id: 'cand-B', version: '2.0.0' });
    expect(st(c).decisions[0]).toMatchObject({ candidate: 'cand-A', stale: true });
    expect(renderPlan(st(c), 4000)).toContain('decision D-timing (made on superseded candidate cand-A; reassess): review after integration');
  });

  // V5-07 #215
  // V5-07 #93
  it('the Codex CLI path records the same task and requirement binding for an advisor-compatibility decision', async () => {
    const c = await planned();
    const r = await cli(c, 'plan', 'decision', 'D-adv', 'advisor', 'stays', 'advisory', '--task', 'T-9', '--req', 'AC-7', '--scope', 'advisor compatibility');
    expect(r.code).toBe(0);
    expect(st(c).decisions.find((d) => d.id === 'D-adv')).toMatchObject({ decision: 'advisor stays advisory', taskId: 'T-9', reqId: 'AC-7', scope: 'advisor compatibility', candidate: 'cand-A' });
  });

  // V5-07 #98
  it('changing an existing decision keeps its requirement, task and scope references and records what it replaced', async () => {
    const c = await planned();
    await recordDecision({ ...A(c), id: 'D-policy', decision: 'run review per worker', taskId: 'T-4', reqId: 'AC-2', scope: 'review timing' });
    await recordDecision({ ...A(c), id: 'D-policy', decision: 'run review once after integration' });
    const d = st(c).decisions.filter((x) => x.id === 'D-policy');
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ decision: 'run review once after integration', taskId: 'T-4', reqId: 'AC-2', scope: 'review timing', revisedFrom: 'run review per worker' });
    await recordDecision({ ...A(c), id: 'D-policy', decision: 'run review on the release candidate', reqId: 'AC-3' });
    expect(st(c).decisions[0]).toMatchObject({ reqId: 'AC-3', taskId: 'T-4' });
  });
});

describe('producer provenance for evidence and in-flight work', () => {
  // V5-07 #100
  // V5-07 #69
  it('evidence keeps the producing session and controller generation, distinct per producer and from unattributed evidence', async () => {
    const c = await planned();
    expect((await acquireController({ ...A(c), sessionKey: 's1' })).generation).toBe(1);
    await addEvidence({ ...A(c), sessionKey: 's1', kind: 'test', ref: 'timing policy unit PASS' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'imported CI result' });
    await releaseController({ ...A(c), sessionKey: 's1' });
    await addEvidence({ ...A(c), sessionKey: 's2', kind: 'review', ref: 'codex plugin review APPROVED' });
    const ev = st(c).evidence;
    expect(ev.find((e) => e.ref === 'timing policy unit PASS').by).toEqual({ session: 's1', generation: 1 });
    expect(ev.find((e) => e.ref === 'imported CI result').by).toBeUndefined();
    expect(ev.find((e) => e.ref === 'codex plugin review APPROVED').by).toEqual({ session: 's2', generation: 2 });
  });

  // V5-07 #151
  // V5-07 #90
  it('a job launched by one controller stays attributed to it after a takeover and a candidate change', async () => {
    const c = await planned();
    await acquireController({ ...A(c), sessionKey: 's1' });
    expect((await startJob({ ...A(c), sessionKey: 's1', jobId: 'rev-1', kind: 'review', blocks: 'release', hostId: 'agent-3' })).ok).toBe(true);
    await releaseController({ ...A(c), sessionKey: 's1' });
    expect((await acquireController({ ...A(c), sessionKey: 's2' })).generation).toBe(2);
    await setCandidate({ ...A(c), sessionKey: 's2', id: 'cand-B', version: '2.0.0' });
    const j = st(c).jobs.find((x) => x.jobId === 'rev-1');
    expect(j).toMatchObject({ by: { session: 's1', generation: 1 }, candidate: 'cand-A', hostId: 'agent-3', stale: true });
    // the old controller can no longer write: its work is attributable, not resumable by it
    expect(await startJob({ ...A(c), sessionKey: 's1', jobId: 'rev-2', kind: 'review' })).toMatchObject({ ok: false, controllerHeld: true });
  });
});

describe('where validation happens before a downstream effect', () => {
  // V5-07 #157
  // V5-07 #218
  it('stale review and verification are rejected at the publish guard, while non-release effects stay allowed', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    expect(guardCommand('npm publish', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
    await setCandidate({ ...A(c), id: 'cand-B', version: '2.0.0' });
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-verify', 'review'] });
    expect(guardCommand('git commit -m wip', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toMatch(/missing: release-verify, review/);
  });

  // V5-07 #148
  it('a stale-candidate failure carries an exact recovery condition: rerun on the new candidate, never reuse', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS' });
    const r = reconcile(st(c), { candidate: 'cand-B' });
    expect(r.mismatches).toEqual(['candidate changed (cand-A -> cand-B)']);
    expect(r.actions).toEqual(['ukit mission plan candidate <id> [version]: evidence and jobs bound to the old candidate become stale; rerun required verification/review']);
    await setCandidate({ ...A(c), id: 'cand-B', version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.0' }).missing).toContain('release-verify');
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'PASS on B' });
    expect(publishDecision(st(c), { version: '2.0.0' }).missing).toEqual(['review']);
  });
});

describe('result scope and reconciliation before reuse', () => {
  // V5-05 #448
  // V5-05 #229
  it('a result run on an earlier worker candidate keeps its real scope and is recorded as failure, never success', async () => {
    const c = await planned('cand-B');
    await startJob({ ...A(c), jobId: 'qa-1', kind: 'test', scope: 'tests/mission' });
    const r = await endJob({ ...A(c), jobId: 'qa-1', outcome: 'success', ref: 'vitest PASS', candidate: 'cand-A' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-B', executed: 'cand-A' } });
    const j = st(c).jobs.find((x) => x.jobId === 'qa-1');
    expect(j).toMatchObject({ status: 'failure', candidateMismatch: { requested: 'cand-B', executed: 'cand-A' }, ref: 'vitest PASS' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'recover-job', job: { jobId: 'qa-1' }, strategy: 'retry' });
  });

  // V5-05 #225
  it('a success that reports no executed scope is kept but its scope is marked unknown instead of assumed', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'qa-2', kind: 'test', scope: 'tests/hooks' });
    await endJob({ ...A(c), jobId: 'qa-2', outcome: 'success', ref: 'PASS' });
    expect(st(c).jobs.find((x) => x.jobId === 'qa-2')).toMatchObject({ status: 'success', scope: 'tests/hooks', executedScope: 'unknown' });
    await startJob({ ...A(c), jobId: 'qa-3', kind: 'test', scope: 'tests/hooks' });
    await endJob({ ...A(c), jobId: 'qa-3', outcome: 'success', ref: 'PASS', scope: 'tests/hooks' });
    expect(st(c).jobs.find((x) => x.jobId === 'qa-3').executedScope).toBe('tests/hooks');
  });

  // V5-05 #450
  it('proof from unaffected work survives a candidate change while candidate-bound proof is invalidated', async () => {
    const c = await planned();
    await addEvidence({ ...A(c), kind: 'docs-check', ref: 'manifest lint PASS', candidate: '' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'runtime unit PASS' });
    await setCandidate({ ...A(c), id: 'cand-B', version: '2.0.0' });
    const ev = st(c).evidence;
    expect(ev.find((e) => e.ref === 'manifest lint PASS').stale).toBe(false);
    expect(ev.find((e) => e.ref === 'runtime unit PASS')).toMatchObject({ stale: true, candidate: 'cand-A' });
  });

  // V5-05 #452
  it('an effect with an intent but no receipt is reconciled with the target before it may be repeated', async () => {
    const c = await planned();
    expect((await intendMutation({ ...A(c), id: 'tag-1', action: 'git tag v2.0.0', target: 'origin', head: 'aaaaaaaa11' })).ok).toBe(true);
    expect(nextStep(st(c))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1', action: 'git tag v2.0.0', target: 'origin' }] });
    expect(await intendMutation({ ...A(c), id: 'tag-1', action: 'git tag v2.0.0' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(reconcile(st(c), { head: 'bbbbbbbb22' }).mismatches[0]).toContain('HEAD moved since the intent (aaaaaaaa -> bbbbbbbb): it probably happened');
    await confirmMutation({ ...A(c), id: 'tag-1', outcome: 'success', ref: 'tag exists on origin' });
    expect(await intendMutation({ ...A(c), id: 'tag-1', action: 'git tag v2.0.0' })).toEqual({ ok: false, reason: 'already-done' });
    expect(nextStep(st(c)).kind).toBe('milestone');
  });

  // V5-05 #224
  it('a recorded consumer check is reused: a later record keeps it and the version is never republished', async () => {
    const c = await planned();
    await recordRelease({ ...A(c), version: '2.0.0', verifiedRef: 'post-publish PASS', consumerRef: 'clean consumer install PASS' });
    await recordRelease({ ...A(c), version: '2.0.0', consumerRef: 'second probe' });
    const rel = st(c).releases.filter((r) => r.version === '2.0.0');
    expect(rel).toHaveLength(1);
    expect(rel[0]).toMatchObject({ verifiedRef: 'post-publish PASS', consumerRef: 'clean consumer install PASS' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'already-published', missing: [] });
  });

  // V5-05 #230
  it('the next caller receives either the eligible action or the precise outstanding prerequisite', async () => {
    const c = await planned();
    await setPlanBlocker({ ...A(c), id: 'cred', cause: 'npm token missing', prerequisite: 'owner logs in to npm' });
    const n = nextStep(st(c));
    expect(n).toMatchObject({ kind: 'blocked', blockers: [expect.objectContaining({ id: 'cred', prerequisite: 'owner logs in to npm' })] });
    const shown = await cli(c, 'plan', 'show');
    expect(shown.out).toContain('owner logs in to npm');
  });
});
