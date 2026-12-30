// Wave 6 (N=4) V5-09: release blocker (npm delivery open on a genuine prerequisite), permission/grant binding to candidate,
// and no-progress recovery (bounded retry, reconcile before retry, no repeat on unchanged conditions).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, grantRelease, recordRelease, setPlanBlocker, clearPlanBlocker, setNext, intendMutation,
  readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile, renderPlan, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);

async function shipPlan(gates = ['release-verify', 'review', 'release-grant']) {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'ship' }], releaseGates: gates });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}

describe('npm delivery stays open on a genuine prerequisite', () => {
  // V5-09 #381
  // V5-09 #200
  it('a missing credential blocker parks delivery with the exact prerequisite and publish stays not-eligible until proof exists', async () => {
    const c = await shipPlan();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'yarn release:verify' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    await setPlanBlocker({ ...A(c), id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'npm login' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'npm-auth', prerequisite: 'npm login' }] });
    expect(renderPlan(plan(c))).toContain('blocked: npm-auth needs npm login');
    await clearPlanBlocker({ ...A(c), id: 'npm-auth' });
    expect(nextStep(plan(c)).kind).toBe('milestone');
  });

  // V5-09 #381
  it('published without registry proof stays open as published-unverified; only a verified ref closes it, and it is never republished', async () => {
    const c = await shipPlan();
    await recordRelease({ ...A(c), version: '1.0.0', gitHead: 'abc1234' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    expect(publishDecision(plan(c), { version: '1.0.0', registryVersion: '1.0.0' }).decision).toBe('published-unverified');
    expect(renderPlan(plan(c))).toContain('post-publish UNVERIFIED');
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'npm view 1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'already-published', missing: [] });
    expect(await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'again' })).toMatchObject({ ok: true, duplicate: true });
    expect(kinds(c, 'release.record')).toHaveLength(2);
  });

  // V5-09 #200
  it('an unreceipted publish intent is handed to the next caller as a reconcile step naming the action and target', async () => {
    const c = await shipPlan();
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: '@scope/pkg@1.0.0', head: 'aaaaaaaa11' });
    expect(nextStep(plan(c))).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'pub', action: 'npm publish', target: '@scope/pkg@1.0.0' }] });
    const r = reconcile(plan(c), { head: 'bbbbbbbb22' });
    expect(r.mismatches[0]).toMatch(/mutation pub \(npm publish\) has an intent but no receipt; HEAD moved since the intent \(aaaaaaaa -> bbbbbbbb\)/);
    expect(r.actions[0]).toMatch(/check @scope\/pkg@1\.0\.0 for npm publish; run ukit mission plan receipt pub success\|absent/);
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
  });
});

describe('candidate and scope binding', () => {
  // V5-09 #199
  // V5-09 #168
  it('a changed candidate makes earlier evidence stale, reports the mismatch and the required rerun, and blocks publish', async () => {
    const c = await shipPlan();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'v1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'r1' });
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.0' });
    expect(plan(c).evidence.every((e) => e.stale)).toBe(true);
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review', 'release-grant'] });
    expect(explainMissing(plan(c), { version: '1.0.0' })).toEqual([
      'release-verify: bound to superseded candidate c1, current is c2',
      'review: bound to superseded candidate c1, current is c2',
      'release-grant: bound to superseded candidate c1, current is c2',
    ]);
    const r = reconcile(plan(c), { candidate: 'c3' });
    expect(r.mismatches[0]).toMatch(/candidate changed \(c2 -> c3\)/);
    expect(r.actions[0]).toMatch(/rerun required verification\/review/);
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });

  // V5-09 #199
  // V5-09 #168
  it('a result for another candidate or another scope is recorded as a failure with both values, never as success', async () => {
    const c = await shipPlan();
    await startJob({ ...A(c), jobId: 'verify', kind: 'release-verify', scope: 'full package' });
    const wrongCand = await endJob({ ...A(c), jobId: 'verify', outcome: 'success', candidate: 'other' });
    expect(wrongCand).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'c1', executed: 'other' } });
    await startJob({ ...A(c), jobId: 'verify2', kind: 'release-verify', key: 'b', scope: 'full package' });
    const wrongScope = await endJob({ ...A(c), jobId: 'verify2', outcome: 'success', scope: 'one test file' });
    expect(wrongScope).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'full package', executed: 'one test file' } });
    expect(plan(c).jobs.map((j) => j.status)).toEqual(['failure', 'failure']);
    await startJob({ ...A(c), jobId: 'verify3', kind: 'release-verify', key: 'c', scope: 'full package' });
    expect(await endJob({ ...A(c), jobId: 'verify3', outcome: 'success', scope: 'full package', candidate: 'c1' })).toMatchObject({ ok: true });
    expect(plan(c).jobs.find((j) => j.jobId === 'verify3').status).toBe('success');
  });

  // V5-09 #163
  // V5-09 #177
  it('a release grant binds one action to one version of one candidate; read-only registry and test commands stay allowed', async () => {
    const c = await shipPlan();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'v1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'r1' });
    await grantRelease({ ...A(c), action: 'publish', version: '2.0.0' });
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    await grantRelease({ ...A(c), action: 'publish', version: '1.0.0', by: 'owner' });
    expect(plan(c).evidence.find((e) => e.ref === 'publish@1.0.0')).toMatchObject({ kind: 'release-grant', summary: 'granted by owner', candidate: 'c1' });
    expect(guardCommand('npm publish', { st: plan(c) })).toEqual({ allowed: true, kind: 'publish' });
    for (const cmd of ['npm view @scope/pkg version', 'yarn test', 'git status']) expect(guardCommand(cmd, { st: plan(c) }), cmd).toEqual({ allowed: true, kind: null });
    expect(await grantRelease({ ...A(c), version: '' })).toEqual({ ok: false, reason: 'invalid' });
  });

  // V5-09 #191
  // V5-09 #175
  it('evidence written by a session keeps its producer session and controller generation', async () => {
    const c = await shipPlan();
    const lease = await acquireController({ ...A(c), sessionKey: 's1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'r1', sessionKey: 's1', controllerGeneration: lease.generation });
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'v1' });
    const ev = (k) => plan(c).evidence.find((e) => e.kind === k);
    expect(ev('review').by).toEqual({ session: 's1', generation: lease.generation });
    expect(ev('release-verify').by).toBeUndefined();
    // another session is refused while s1 holds the lease
    expect(await addEvidence({ ...A(c), kind: 'review', ref: 'forged', sessionKey: 's2' })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(plan(c).evidence.filter((e) => e.kind === 'review')).toHaveLength(1);
  });

  // V5-09 #197
  it('racing starts of the same job id produce exactly one job', async () => {
    const c = await shipPlan();
    const same = await Promise.all([0, 1, 2, 3].map(() => startJob({ ...A(c), jobId: 'verify', kind: 'release-verify' })));
    expect(same.filter((r) => r.ok)).toHaveLength(1);
    expect(same.filter((r) => !r.ok).every((r) => ['duplicate-job-id', 'already-running'].includes(r.reason))).toBe(true);
    expect(kinds(c, 'job.start')).toHaveLength(1);
  });
});

describe('no-progress recovery', () => {
  // V5-09 #148
  // V5-09 #342
  it('repeated failures walk a bounded retry, reassign, escalate ladder; a success on the identity ends the recovery', async () => {
    const c = await shipPlan();
    const fail = async (id) => { await startJob({ ...A(c), jobId: id, kind: 'tests' }); await endJob({ ...A(c), jobId: id, outcome: 'failure' }); };
    await fail('t1');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: 't1' } });
    await fail('t2');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'reassign', job: { jobId: 't2' } });
    await fail('t3');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'escalate' });
    await startJob({ ...A(c), jobId: 't4', kind: 'tests' });
    await endJob({ ...A(c), jobId: 't4', outcome: 'success' });
    expect(nextStep(plan(c)).kind).toBe('milestone');
    expect(jobRecovery({ jobs: [{ kind: 'x', candidate: '', key: '', status: 'failure' }], maxJobAttempts: 1 }, { kind: 'x', candidate: '', key: '' })).toBe('reassign');
  });

  // V5-09 #154
  // V5-09 #360
  it('a failure bound to an old candidate no longer drives recovery after the candidate changes', async () => {
    const c = await shipPlan();
    await startJob({ ...A(c), jobId: 't1', kind: 'tests' });
    await endJob({ ...A(c), jobId: 't1', outcome: 'failure' });
    expect(nextStep(plan(c)).kind).toBe('recover-job');
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.1' });
    expect(plan(c).jobs[0].stale).toBe(true);
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
    // a fresh attempt on the new candidate is allowed and counts from one
    expect(await startJob({ ...A(c), jobId: 't2', kind: 'tests' })).toMatchObject({ ok: true, attempt: 1 });
  });

  // V5-09 #148
  // V5-09 #157
  it('a job past its deadline is reconciled with its host id before any retry may start', async () => {
    const c = await shipPlan();
    const t0 = Date.now() - 10_000;
    await startJob({ ...A(c), jobId: 'long', kind: 'tests', hostId: 'host-77', deadlineMs: 1000, now: t0 });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'long', hostId: 'host-77' } });
    expect(await startJob({ ...A(c), jobId: 'retry', kind: 'tests' })).toEqual({ ok: false, reason: 'unreconciled-timeout' });
    await endJob({ ...A(c), jobId: 'long', outcome: 'failure', ref: 'host-77 exit 1' });
    expect(await startJob({ ...A(c), jobId: 'retry', kind: 'tests' })).toMatchObject({ ok: true, attempt: 2 });
  });

  // V5-09 #145
  it('work proceeds only when a recovery or an independent ready branch exists: a gated job with no independent milestone just awaits', async () => {
    const c = await shipPlan();
    await startJob({ ...A(c), jobId: 'gate', kind: 'build', blocks: 'M1' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'gate' }] });
    expect(nextStep(plan(c)).ready).toBeUndefined();
    await endJob({ ...A(c), jobId: 'gate', outcome: 'success' });
    await startJob({ ...A(c), jobId: 'gate2', kind: 'build2', blocks: 'M2' });
    expect(nextStep(plan(c)).ready).toEqual({ milestone: 'M1', action: 'Start M1: impl' });
  });

  // V5-09 #142
  // V5-09 #349
  // V5-09 #354
  it('the progress cursor links each executed action to the next it consumed and to the observed result', async () => {
    const c = await shipPlan();
    await setNext({ ...A(c), action: 'run the export tests' });
    expect(nextStep(plan(c))).toEqual({ kind: 'action', action: 'run the export tests' });
    await setNext({ ...A(c), verified: 'run the export tests', result: 'ok', action: 'write docs' });
    const st = plan(c);
    expect(st.trace).toHaveLength(1);
    expect(st.trace[0]).toMatchObject({ next: 'run the export tests', executed: 'run the export tests', result: 'ok' });
    expect(st.lastVerified.action).toBe('run the export tests');
    expect(renderPlan(st)).toContain('last step: next "run the export tests" -> executed "run the export tests" -> ok');
    expect(nextStep(st)).toEqual({ kind: 'action', action: 'write docs' });
  });

  // V5-09 #153
  it('re-reading unchanged state appends no events and yields identical rendering and next step', async () => {
    const c = await shipPlan();
    await startJob({ ...A(c), jobId: 't1', kind: 'tests' });
    await endJob({ ...A(c), jobId: 't1', outcome: 'failure' });
    const n = readEvents(c.projectRoot, c.missionId).length;
    const a = [renderPlan(plan(c)), JSON.stringify(nextStep(plan(c)))];
    const b = [renderPlan(plan(c)), JSON.stringify(nextStep(plan(c)))];
    expect(a).toEqual(b);
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });
});
