// V5-04 W5-4: STOP, failure and controlled takeover: exact recovery conditions, attribution to the original controller
// and operation, recorded trigger/return/side effects, task binding, unobservable host processes kept visible, and
// the validation point before a downstream side effect.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd, stopGoal, resumeGoal, goalStatus, jobStart, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readPlan, setPlan, startJob, endJob, nextStep, jobRecovery, guardCommand, intendMutation, reconcile, addEvidence, setCandidate } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const setup = async (k) => { const c = await baseSetup(k); await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'stop and recover', milestones: [{ id: 'm1', title: 'work' }] }); return c; };
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const start = (c, id, more = {}) => dispatchStart({ ...P(c), sessionKey: c.sessionKey, toolUseId: id, description: `work ${id}`, ...more });
const evs = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const alive = () => ({ exists: true, start: 'Mon Dec  7 10:00:00 2026' });
const gone = () => ({ exists: false, start: null });

describe('exact recovery conditions', () => {
  // V5-04 #209
  it('a failed worker job has an exact recovery ladder: retry, then reassign, then escalate', async () => {
    const c = await setup();
    const job = { kind: 'dispatch', candidate: '', key: 'k1' };
    expect(jobRecovery(plan(c), job)).toBe('retry');
    for (const id of ['j1', 'j2', 'j3']) {
      await startJob({ ...P(c), jobId: id, kind: 'dispatch', key: 'k1' });
      await endJob({ ...P(c), jobId: id, outcome: 'failure' });
      if (id === 'j2') expect(jobRecovery(plan(c), job)).toBe('reassign');
    }
    expect(jobRecovery(plan(c), job)).toBe('escalate');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', job: { jobId: 'j3' }, strategy: 'escalate' });
  });

  // V5-04 #57
  it('a worker whose deadline passed without a result is reconciled with its host id before any retry', async () => {
    const c = await setup();
    await startJob({ ...P(c), jobId: 'slow', kind: 'dispatch', key: 'slow', hostId: 'toolu_slow', deadlineMs: 1, now: Date.now() - 1000 });
    const st = plan(c);
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'slow', hostId: 'toolu_slow' } });
    expect(reconcile(st, { liveJobIds: [] }).mismatches[0]).toMatch(/job slow \(dispatch\) recorded running but not live in this host/);
  });

  // V5-04 #148
  it('a conflicting replayed result after the first is recorded as provenance and never changes the outcome', async () => {
    const c = await setup();
    await startJob({ ...P(c), jobId: 'int', kind: 'integrate', key: 'int' });
    await endJob({ ...P(c), jobId: 'int', outcome: 'failure', ref: 'run-1' });
    const r = await endJob({ ...P(c), jobId: 'int', outcome: 'success', ref: 'run-2' });
    expect(r).toMatchObject({ duplicate: true, conflict: { recorded: 'failure', received: 'success', ref: 'run-2' } });
    const j = plan(c).jobs.find((x) => x.jobId === 'int');
    expect(j.status).toBe('failure');
    expect(j.conflicts).toEqual([expect.objectContaining({ recorded: 'failure', received: 'success', ref: 'run-2' })]);
  });

  // V5-04 #149
  it('a result outside the requested scope is a failure with both scopes kept, so recovery applies instead of success', async () => {
    const c = await setup();
    await startJob({ ...P(c), jobId: 'sc', kind: 'dispatch', key: 'sc', scope: 'src/a.js' });
    const r = await endJob({ ...P(c), jobId: 'sc', outcome: 'success', scope: 'src/b.js' });
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'src/a.js', executed: 'src/b.js' } });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
  });
});

describe('attribution, records and bindings under STOP and takeover', () => {
  // V5-04 #212
  it('work admitted before a takeover stays on its original session and generation and is ended there', async () => {
    const c = await setup('A');
    const now = Date.now();
    const a = await acquireController({ ...P(c), sessionKey: 'A', ttlMs: 1000, now });
    await start(c, 'old', { controllerGeneration: a.generation, background: true, now });
    await acquireController({ ...P(c), sessionKey: 'B', ttlMs: 1000, now: now + 5000 });
    await dispatchEnd({ ...P(c), toolUseId: 'old', force: true });
    const end = evs(c, 'dispatch.end').find((e) => e.data.toolUseId === 'old');
    expect(end.sessionKey).toBe('A');
    expect(evs(c, 'dispatch')[0].data.controllerGeneration).toBe(1);
    expect(goalStatus(c.projectRoot, c.missionId, 'A').dispatches[0].status).toBe('completed');
    expect(goalStatus(c.projectRoot, c.missionId, 'B')).toBeNull();
  });

  // V5-04 #213
  it('STOP records its trigger, the ids it covered and the side effect on each running worker', async () => {
    const c = await setup();
    await start(c, 'w1', { background: true });
    await start(c, 'w2');
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'w2' });
    const ret = await stopGoal({ ...P(c), sessionKey: c.sessionKey, checkpoint: 'CP-7' });
    expect(ret.running).toEqual([{ toolUseId: 'w1', description: 'work w1', background: true }]);
    const ev = evs(c, 'goal.stop')[0];
    expect(ev.data).toMatchObject({ checkpoint: 'CP-7', running: ['w1'] });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === 'w1').stopRequested).toBe(true);
    await resumeGoal({ ...P(c), sessionKey: c.sessionKey });
    expect(evs(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w1').data.status).toBe('killed');
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-w1').status).toBe('cancelled');
  });

  // V5-04 #215
  it('a stopped worker result stays bound to its task revision and candidate, so it is stale on the next candidate', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'cand-1' });
    await start(c, 't1', { background: true, taskId: 'T-1', taskRevision: 2 });
    await stopGoal({ ...P(c), sessionKey: c.sessionKey });
    await setCandidate({ ...P(c), id: 'cand-2' });
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 't1', force: true });
    const d = evs(c, 'dispatch')[0].data;
    expect(d).toMatchObject({ taskId: 'T-1', taskRevision: 2, candidate: 'cand-1' });
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-t1')).toMatchObject({ status: 'cancelled', reported: 'success', stale: true });
  });

  // V5-04 #217
  it('a host process UKit cannot observe or kill keeps an explicit status after STOP instead of being settled', async () => {
    const c = await setup();
    await start(c, 'seed');
    await jobStart({ ...P(c), sessionKey: c.sessionKey, taskId: 'nopid', command: 'sleep 99' });
    await jobStart({ ...P(c), sessionKey: c.sessionKey, taskId: 'live', command: 'sleep 99', pid: 4242, probe: alive });
    const s = await stopGoal({ ...P(c), sessionKey: c.sessionKey, probe: alive });
    expect(s.jobs.map((j) => [j.taskId, j.liveness]).sort()).toEqual([['live', 'alive'], ['nopid', 'unknown']]);
    const rows = jobLiveness({ ...P(c), sessionKey: c.sessionKey, probe: alive });
    expect(rows.find((r) => r.taskId === 'nopid')).toMatchObject({ status: 'running', liveness: 'unknown' });
    const settled = await reconcileJobs({ ...P(c), sessionKey: c.sessionKey, probe: gone });
    expect(settled.find((r) => r.taskId === 'live').settled).toBe(true);
    expect(settled.find((r) => r.taskId === 'nopid').settled).toBe(false);
  });

  // V5-04 #218
  it('validation happens before the downstream effect: a standing STOP refuses commit and publish, and a side effect needs no stale intent', async () => {
    const c = await setup();
    await start(c, 'w');
    await stopGoal({ ...P(c), sessionKey: c.sessionKey });
    const st = plan(c);
    expect(guardCommand('git commit -m x', { stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(guardCommand('npm publish', { st: { ...st, ownerStop: null } })).toMatchObject({ allowed: false, reason: 'release-gate' });
    expect(guardCommand('ls -la', { stop: true }).allowed).toBe(true);
    await intendMutation({ ...P(c), id: 'pub', action: 'publish', target: 'npm' });
    expect(await intendMutation({ ...P(c), id: 'pub', action: 'publish' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'pub' }] });
  });
});

describe('claims stay open until observed', () => {
  // V5-04 #269
  it('a background launch is not a result: the ack keeps the job running until the authoritative notification', async () => {
    const c = await setup();
    await start(c, 'bg', { background: true });
    expect((await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'bg' })).skipped).toBe('background-launch-ack');
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-bg').status).toBe('running');
    expect(nextStep(plan(c)).kind).toBe('await-job');
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'bg', force: true, status: 'failed' });
    expect(plan(c).jobs.find((j) => j.jobId === 'dispatch-bg').status).toBe('failure');
  });

  // V5-04 #289
  it('after a corrective change proof for the old candidate is not reused: required evidence must be rerun', async () => {
    const c = await setup();
    await setCandidate({ ...P(c), id: 'c-before', version: '9.9.9' });
    await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv-1', candidate: 'c-before' });
    await addEvidence({ ...P(c), kind: 'review', ref: 'rev-1', candidate: 'c-before' });
    await setCandidate({ ...P(c), id: 'c-fixed', version: '9.9.9' });
    const g = guardCommand('npm publish', { st: plan(c) });
    expect(g).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review'] });
  });

  // V5-04 #288
  it('a worker that cannot reach a passing outcome leaves the actual error and wait status visible on the plan', async () => {
    const c = await setup();
    await start(c, 'f1', { background: true });
    await dispatchEnd({ ...P(c), sessionKey: c.sessionKey, toolUseId: 'f1', force: true, status: 'failed' });
    await start(c, 'w2', { background: true });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'dispatch-f1').status).toBe('failure');
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'dispatch-w2' }] });
  });
});
