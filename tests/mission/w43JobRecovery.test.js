// V5-08 wave-4: background operations and terminal evidence - identity, provenance, scope validation, open effects.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, startJob, endJob, addEvidence, intendMutation, confirmMutation, recordDecision, updateMilestone,
  readPlan, nextStep, reconcile, renderPlan, publishDecision,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, jobStart, jobLiveness, reconcileJobs, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
const reconstruct = (c) => { for (const f of ['plan-fold.json', 'goal-fold.json']) fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), f), { force: true }); };
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const job = (c, id) => plan(c).jobs.find((j) => j.jobId === id);
async function planned() {
  const c = await setup();
  await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }, { id: 'B', title: 'release' }] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  return c;
}
const START = 'Mon Dec  9 10:00:00 2026';
const alive = () => ({ exists: true, start: START });
const reusedPid = () => ({ exists: true, start: 'Tue Dec 10 08:00:00 2026' });
const cannotTell = () => ({ exists: null, start: null });
async function hostJob(probe = alive) {
  const c = await planned();
  const d = await dispatchStart({ ...c, toolUseId: 'd1', description: 'worker' });
  await jobStart({ ...c, engine: 'codex', taskId: 't1', command: 'yarn test', pid: 4242, probe });
  return { c, goalId: d.goalId };
}
const cli = async (c, ...argv) => {
  const lines = []; const prev = process.exitCode;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = prev;
  return { out: lines.join('\n'), code };
};

describe('executed scope and terminal result', () => {
  // V5-08 #103
  it('a success whose executed scope differs from the requested scope is recorded as a failure with both scopes', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'v1', kind: 'verify', scope: 'tests/mission' });
    const r = await endJob({ ...lib(c), jobId: 'v1', outcome: 'success', ref: 'run-1', scope: 'tests/mission/plan.test.js' });
    expect(r).toMatchObject({ ok: true, outcome: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests/mission/plan.test.js' } });
    expect(job(c, 'v1')).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/mission' } });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', job: { jobId: 'v1' }, strategy: 'retry' });
    expect(renderPlan(plan(c))).toMatch(/executed scope tests\/mission\/plan\.test\.js != requested tests\/mission/);
  });

  // V5-08 #103
  it('a success on exactly the requested scope is accepted and the executed scope is kept on the job', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'v1', kind: 'verify', scope: 'tests/mission' });
    expect(await endJob({ ...lib(c), jobId: 'v1', outcome: 'success', ref: 'run-1', scope: 'tests/mission' })).toMatchObject({ ok: true });
    expect(job(c, 'v1')).toMatchObject({ status: 'success', executedScope: 'tests/mission' });
    expect(job(c, 'v1').scopeMismatch).toBeUndefined();
  });

  // V5-08 #103 (2026-12-10 review minor)
  it('a success that omits the executed scope for a job with a requested scope is kept but marked unknown, not verified', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'v1', kind: 'verify', scope: 'tests/mission' });
    expect(await endJob({ ...lib(c), jobId: 'v1', outcome: 'success', ref: 'run-1' })).toMatchObject({ ok: true });
    expect(job(c, 'v1')).toMatchObject({ status: 'success', executedScope: 'unknown' });
  });

  // V5-08 #103 #330
  it('the Codex CLI job end path reconciles the receipt against the requested scope before finalizing', async () => {
    const c = await planned();
    expect((await cli(c, 'plan', 'job', 'start', 'v9', 'verify', '--scope', 'src/cli')).code).not.toBe(1);
    const r = await cli(c, 'plan', 'job', 'end', 'v9', 'success', 'run-9', '--scope', 'src');
    expect(r.out).toMatch(/v9 recorded as failure: executed scope "src" is not the requested "src\/cli"/);
    expect(job(c, 'v9').status).toBe('failure');
  });

  // V5-08 #58 #119
  it('supported input semantics are unchanged: a job without a requested scope accepts any outcome as before', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'v1', kind: 'verify' });
    expect(await endJob({ ...lib(c), jobId: 'v1', outcome: 'success', ref: 'r', scope: 'anything' })).toEqual({ ok: true, reason: undefined });
    expect(job(c, 'v1').status).toBe('success');
    expect(await endJob({ ...lib(c), jobId: 'v2', outcome: 'bogus' })).toEqual({ ok: false, reason: 'invalid' });
  });
});

describe('host job identity and provenance', () => {
  // V5-08 #264
  it('finds the same job through its host task id after every cache is lost', async () => {
    const { c } = await hostJob();
    reconstruct(c);
    expect(job(c, 'bash-t1')).toMatchObject({ hostId: 't1', key: 't1', status: 'running' });
    expect(reconcile(plan(c), { liveJobIds: ['t1'] }).mismatches).toEqual([]);
    expect(reconcile(plan(c), { liveJobIds: ['other'] }).mismatches.join()).toMatch(/job bash-t1 \(bash\) recorded running but not live/);
  });

  // V5-08 #69 #73
  it('keeps host, process and producing-goal provenance on the background job separate from its terminal evidence', async () => {
    const { c, goalId } = await hostJob();
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0];
    expect(g).toMatchObject({ taskId: 't1', command: 'yarn test', proc: { pid: 4242, start: START, status: 'verified' } });
    expect(job(c, 'bash-t1')).toMatchObject({ owner: goalId, hostId: 't1' });
    await addEvidence({ ...lib(c), kind: 'test', ref: 'artifact:vitest-t1.json', sessionKey: c.sessionKey });
    const ev = plan(c).evidence.at(-1);
    expect(ev).toMatchObject({ ref: 'artifact:vitest-t1.json', candidate: 'cand-1', by: { session: c.sessionKey } });
    expect(ev.ref).not.toBe(job(c, 'bash-t1').hostId);
  });

  // V5-08 #279
  it('a pid reused by another process is detected by start time, not by existence alone', async () => {
    const { c } = await hostJob();
    expect(jobLiveness({ ...c, probe: reusedPid })[0]).toMatchObject({ pid: 4242, liveness: 'reused' });
    expect(jobLiveness({ ...c, probe: alive })[0].liveness).toBe('alive');
    const out = await reconcileJobs({ ...c, probe: reusedPid });
    expect(out[0]).toMatchObject({ liveness: 'reused', settled: true });
    expect(job(c, 'bash-t1').status).toBe('failure');
  });

  // V5-08 #75
  it('concurrent starts of the same host task are resolved by the existing journal dedupe: one goal job, one plan job', async () => {
    const c = await planned();
    await dispatchStart({ ...c, toolUseId: 'd1', description: 'worker' });
    const rs = await Promise.all([1, 2, 3, 4].map(() => jobStart({ ...c, taskId: 't7', command: 'yarn build', pid: 77, probe: alive })));
    expect(rs.every((r) => r.ok)).toBe(true);
    expect(count(c, 'goal.job')).toBe(1);
    expect(plan(c).jobs.filter((j) => j.jobId === 'bash-t7')).toHaveLength(1);
  });
});

describe('open effects and hand-off', () => {
  // V5-08 #269 #315
  it('a claimed effect stays open while the job is running and its liveness cannot be observed', async () => {
    const { c } = await hostJob(alive);
    await reconcileJobs({ ...c, probe: cannotTell });
    const st = plan(c);
    expect(job(c, 'bash-t1').status).toBe('running');
    expect(st.complete).toBe(false);
    expect(nextStep(st).kind).toBe('await-job');
    expect(count(c, 'job.end')).toBe(0);
  });

  // V5-08 #273
  it('a silent job past its deadline is shown with the exact host check needed, never as passed', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'rv', kind: 'review', hostId: 'host-77', deadlineMs: 1000, now: T0 });
    const st = readPlan(c.projectRoot, c.missionId, { now: T0 + 5000 });
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(renderPlan(st)).toMatch(/check host task host-77 \(review\) before any retry; then ukit mission plan job end <id> <its real outcome>/);
    expect(publishDecision(st, { version: '1.0.0' }).missing).toContain('review');
  });

  // V5-08 #78
  it('hands the next caller either the verified result or the precise outstanding prerequisite', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'b1', kind: 'build', blocks: 'A' });
    expect(renderPlan(plan(c))).toMatch(/next \(await-job\): await b1 \(host notification\), then validate result/);
    await endJob({ ...lib(c), jobId: 'b1', outcome: 'failure', ref: 'log-1' });
    expect(renderPlan(plan(c))).toMatch(/next \(recover-job\): retry build \(b1 failure\)/);
    await startJob({ ...lib(c), jobId: 'b2', kind: 'build', blocks: 'A' });
    await endJob({ ...lib(c), jobId: 'b2', outcome: 'success', ref: 'log-2' });
    expect(job(c, 'b2')).toMatchObject({ status: 'success', ref: 'log-2' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });

  // V5-08 #70
  it('a milestone gated by a running job is not offered until that job ends', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'g1', kind: 'build', blocks: 'A' });
    const n = nextStep(plan(c));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toBeUndefined(); // B comes after A in plan order: depends on the waiting milestone
    await endJob({ ...lib(c), jobId: 'g1', outcome: 'success' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'milestone', milestone: 'A' });
  });

  // V5-08 #267
  it('after a job ends the newly eligible action is observed and the finished job is not launched again', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'A', status: 'done' });
    await startJob({ ...lib(c), jobId: 'rel', kind: 'verify', blocks: 'B' });
    await endJob({ ...lib(c), jobId: 'rel', outcome: 'success' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'milestone', milestone: 'B' });
    expect(await startJob({ ...lib(c), jobId: 'rel', kind: 'verify' })).toMatchObject({ ok: false, reason: 'duplicate-job-id' });
    expect(count(c, 'job.start')).toBe(1);
  });

  // V5-08 #163
  it('reconciles live owned work and an accepted effect without restarting either', async () => {
    const { c } = await hostJob();
    await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1', head: 'h1' });
    await confirmMutation({ ...lib(c), id: 'tag', outcome: 'success', ref: 'v1' });
    reconstruct(c);
    expect(reconcile(plan(c), { liveJobIds: ['t1'], head: 'h1' }).mismatches).toEqual([]);
    expect(await startJob({ ...lib(c), jobId: 'bash-t1b', kind: 'bash', key: 't1' })).toMatchObject({ reason: 'already-running' });
    expect(await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1' })).toMatchObject({ reason: 'already-done' });
    expect([count(c, 'job.start'), count(c, 'mutation.intent')]).toEqual([1, 1]);
  });

  // V5-08 #274 #251
  it('a candidate change stales only candidate-bound proof; decisions, receipts and milestone state stay usable', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'A', status: 'done' });
    await recordDecision({ ...lib(c), id: 'D1', decision: 'use vitest' });
    await intendMutation({ ...lib(c), id: 'm1', action: 'git commit' });
    await confirmMutation({ ...lib(c), id: 'm1', outcome: 'success' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'rv-1' });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    const st = plan(c);
    expect(st.evidence.find((e) => e.ref === 'rv-1').stale).toBe(true);
    expect(st.milestones.find((m) => m.id === 'A').status).toBe('done');
    expect(st.decisions.map((d) => d.id)).toEqual(['D1']);
    expect(st.mutations[0].status).toBe('success');
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'B' });
  });
});
