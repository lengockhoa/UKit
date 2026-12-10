// V5-08 wave-3: interruption points, reconstruction and bounded recovery of jobs and side effects.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, setNext, startJob, endJob, intendMutation, confirmMutation, readPlan, nextStep, reconcile, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, jobStart, jobEnd, reconcileJobs, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
// Reconstruction: drop every cached fold so the next read rebuilds from the durable event log only (a new process).
const reconstruct = (c) => {
  for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true });
};
async function planned() {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'first' }] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
// Authorized safe fixtures for host process observation (no real process is touched).
const START = 'Mon Dec  9 10:00:00 2026';
const alive = () => ({ exists: true, start: START });
const gone = () => ({ exists: false, start: null });
const cannotTell = () => ({ exists: null, start: null });
async function withHostJob(probe = alive) {
  const c = await planned();
  await dispatchStart({ ...c, toolUseId: 'd1', description: 'worker' });
  const r = await jobStart({ ...c, engine: 'codex', taskId: 't1', command: 'yarn test', pid: 4242, probe });
  expect(r.ok).toBe(true);
  return c;
}

describe('interruption points', () => {
  // V5-08 #282
  it('interrupt between durable reservation and real dispatch: rebuilt state demands reconcile and refuses a blind replay', async () => {
    const c = await planned();
    expect((await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0', target: 'registry', head: 'aaaa1111' })).ok).toBe(true);
    reconstruct(c); // crash: the dispatch never ran
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations.find((m) => m.id === 'pub-1').status).toBe('unknown');
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish 1.0.0' }] });
    expect(await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    // Observed absent on the real target -> a single new reservation is allowed.
    expect((await confirmMutation({ ...lib(c), id: 'pub-1', outcome: 'absent', ref: 'registry has no 1.0.0' })).ok).toBe(true);
    expect((await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0' })).ok).toBe(true);
    expect(count(c, 'mutation.intent')).toBe(2);
  });

  // V5-08 #283
  it('interrupt after host acceptance but before local acknowledgment: HEAD moved means it probably happened, never replayed', async () => {
    const c = await planned();
    await intendMutation({ ...lib(c), id: 'commit-1', action: 'git commit', target: 'repo', head: 'aaaa1111' });
    reconstruct(c);
    const r = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'bbbb2222' });
    expect(r.mismatches.join('\n')).toMatch(/commit-1 .*intent but no receipt; HEAD moved since the intent \(aaaa1111 -> bbbb2222\): it probably happened/);
    expect(r.actions.join('\n')).toMatch(/never replay blindly/);
    expect(await intendMutation({ ...lib(c), id: 'commit-1', action: 'git commit' })).toMatchObject({ reason: 'unreconciled-intent' });
    expect((await confirmMutation({ ...lib(c), id: 'commit-1', outcome: 'success', ref: 'bbbb2222' })).ok).toBe(true);
    expect(await intendMutation({ ...lib(c), id: 'commit-1', action: 'git commit' })).toMatchObject({ reason: 'already-done' });
    expect(count(c, 'mutation.intent')).toBe(1);
  });

  // V5-08 #284
  it('interrupt after durable result acceptance but before final notification: the late notification never ends the job twice', async () => {
    const c = await withHostJob();
    // Durable result accepted on the plan level (e.g. output read), then the process died before the host notification.
    expect((await endJob({ ...lib(c), jobId: 'bash-t1', outcome: 'success', ref: 'output read' })).ok).toBe(true);
    reconstruct(c);
    await jobEnd({ ...c, taskId: 't1', status: 'completed' }); // the late notification
    expect(count(c, 'job.end')).toBe(1);
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-t1');
    expect(job).toMatchObject({ status: 'success', ref: 'output read' });
    expect(job.conflicts).toBeUndefined();
  });
});

describe('result deliveries', () => {
  // V5-08 #86
  it('equivalent deliveries deduplicate; a conflicting delivery is retained as provenance and never applied', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'rev-1', kind: 'review' });
    expect((await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'success', ref: 'r1' })).ok).toBe(true);
    expect(await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'success', ref: 'r1' })).toEqual({ ok: true, duplicate: true });
    const conflict = await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'failure', ref: 'late worker says failed' });
    expect(conflict).toMatchObject({ duplicate: true, conflict: { recorded: 'success', received: 'failure', ref: 'late worker says failed' } });
    await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'failure', ref: 'late worker says failed' }); // identical conflict again
    reconstruct(c);
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'rev-1');
    expect(job.status).toBe('success');
    expect(job.conflicts).toHaveLength(1);
    expect(job.conflicts[0]).toMatchObject({ recorded: 'success', received: 'failure', ref: 'late worker says failed' });
    expect(count(c, 'job.end')).toBe(1);
  });

  // V5-08 #424
  it('a good result advances the evaluator exactly once', async () => {
    const c = await planned();
    await setNext({ ...lib(c), action: 'publish 1.0.0' });
    await startJob({ ...lib(c), jobId: 'rev-1', kind: 'review' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'success', ref: 'APPROVED' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual({ kind: 'action', action: 'publish 1.0.0' });
    await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'success', ref: 'APPROVED' });
    expect(count(c, 'job.end')).toBe(1);
    // The next review of the same identity is a fresh first attempt: the good result was not counted as a failure twice.
    expect((await startJob({ ...lib(c), jobId: 'rev-2', kind: 'review' })).attempt).toBe(1);
  });

  // V5-08 #82
  it('distinguishes reserved intent, accepted effect, durable result and delivered acknowledgment as separate states', async () => {
    const c = await withHostJob();
    await intendMutation({ ...lib(c), id: 'tag-1', action: 'git tag v1', head: 'aaaa1111' });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations[0].status).toBe('unknown'); // reserved only
    await confirmMutation({ ...lib(c), id: 'tag-1', outcome: 'success', ref: 'v1' });
    st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations[0]).toMatchObject({ status: 'success', ref: 'v1' }); // effect accepted
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('running');
    await endJob({ ...lib(c), jobId: 'bash-t1', outcome: 'success', ref: 'out' }); // durable result
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-t1').status).toBe('success');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('running'); // ack not yet delivered
    await jobEnd({ ...c, taskId: 't1', status: 'completed' }); // acknowledgment delivered
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('completed');
  });
});

describe('host job recovery', () => {
  // V5-08 #62
  it('persists the reserved mutation and the launched job with the verified host process identity', async () => {
    const c = await withHostJob();
    await intendMutation({ ...lib(c), id: 'm1', action: 'git push', target: 'origin', head: 'cccc3333' });
    reconstruct(c);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs[0].proc).toEqual({ pid: 4242, start: START, status: 'verified' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.find((j) => j.jobId === 'bash-t1')).toMatchObject({ status: 'running', hostId: 't1' });
    expect(st.mutations[0]).toMatchObject({ id: 'm1', status: 'unknown', target: 'origin', head: 'cccc3333' });
  });

  // V5-08 #85
  it('keeps the real active state while liveness cannot be observed authoritatively', async () => {
    const c = await withHostJob();
    const out = await reconcileJobs({ ...c, probe: cannotTell });
    expect(out[0]).toMatchObject({ taskId: 't1', liveness: 'unknown', settled: false });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('running');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    expect(count(c, 'job.end')).toBe(0);
  });

  // V5-08 #286
  it('a lost acknowledgment simulated by an authorized probe fixture settles the job as failed once', async () => {
    const c = await withHostJob();
    const out = await reconcileJobs({ ...c, probe: gone });
    expect(out[0]).toMatchObject({ taskId: 't1', liveness: 'dead', settled: true });
    await reconcileJobs({ ...c, probe: gone });
    expect(count(c, 'job.end')).toBe(1);
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-t1').status).toBe('failure');
  });

  // V5-08 #280 #287
  it('counts launches and external effects before and after reconstruction: replays add none', async () => {
    const c = await withHostJob();
    await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish', head: 'h1' });
    const before = { job: count(c, 'job.start'), goalJob: count(c, 'goal.job'), intent: count(c, 'mutation.intent') };
    expect(before).toEqual({ job: 1, goalJob: 1, intent: 1 });
    reconstruct(c);
    expect((await jobStart({ ...c, engine: 'codex', taskId: 't1', command: 'yarn test', pid: 4242, probe: alive })).duplicate).toBe(true);
    expect(await startJob({ ...lib(c), jobId: 'bash-t1', kind: 'bash', key: 't1' })).toMatchObject({ reason: 'duplicate-job-id' });
    expect(await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish' })).toMatchObject({ reason: 'unreconciled-intent' });
    expect({ job: count(c, 'job.start'), goalJob: count(c, 'goal.job'), intent: count(c, 'mutation.intent') }).toEqual(before);
  });

  // V5-08 #257
  it('durable task identity: a second launch of the same identity while one runs is refused, so observed launches equal intended', async () => {
    const c = await planned();
    expect((await startJob({ ...lib(c), jobId: 'verify-a', kind: 'verify', key: 'suite' })).ok).toBe(true);
    reconstruct(c);
    expect(await startJob({ ...lib(c), jobId: 'verify-b', kind: 'verify', key: 'suite' })).toMatchObject({ ok: false, reason: 'already-running' });
    expect((await startJob({ ...lib(c), jobId: 'verify-c', kind: 'verify', key: 'lint' })).ok).toBe(true); // different identity
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.start').map((e) => e.data.jobId)).toEqual(['verify-a', 'verify-c']);
  });

  // V5-08 #67
  it('a replacement starts only after the timed-out job is reconciled into a verified recovery state', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'rev-1', kind: 'review', hostId: 'h-rev-1', deadlineMs: 1000, now: T0 });
    const late = T0 + 5000;
    expect(nextStep(readPlan(c.projectRoot, c.missionId, { now: late }))).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'rev-1', hostId: 'h-rev-1' } });
    expect(await startJob({ ...lib(c), jobId: 'rev-2', kind: 'review', now: late })).toMatchObject({ ok: false, reason: 'unreconciled-timeout' });
    await endJob({ ...lib(c), jobId: 'rev-1', outcome: 'timeout', ref: 'host says gone' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId, { now: late }))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    expect(await startJob({ ...lib(c), jobId: 'rev-2', kind: 'review', now: late })).toMatchObject({ ok: true, attempt: 2 });
  });

  // V5-08 #87
  it('when the effect cannot be determined, recovery is bounded: retry, then reassign, then escalate', async () => {
    const c = await planned();
    const strategies = [];
    for (let i = 1; i <= 3; i += 1) {
      await startJob({ ...lib(c), jobId: `w-${i}`, kind: 'build' });
      await endJob({ ...lib(c), jobId: `w-${i}`, outcome: 'timeout', ref: 'effect unknown' });
      const st = readPlan(c.projectRoot, c.missionId);
      strategies.push(jobRecovery(st, st.jobs.find((j) => j.jobId === `w-${i}`)));
    }
    expect(strategies).toEqual(['retry', 'reassign', 'escalate']);
  });

  // V5-08 #423
  it('replay from an unchanged prerequisite makes no progress and writes nothing new', async () => {
    const c = await planned();
    await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish', head: 'h1' });
    const n = readEvents(c.projectRoot, c.missionId).length;
    const first = nextStep(readPlan(c.projectRoot, c.missionId));
    for (let i = 0; i < 3; i += 1) {
      expect(await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish' })).toMatchObject({ reason: 'unreconciled-intent' });
      expect(nextStep(readPlan(c.projectRoot, c.missionId))).toEqual(first);
    }
    expect(first.kind).toBe('reconcile-mutation');
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });
});
