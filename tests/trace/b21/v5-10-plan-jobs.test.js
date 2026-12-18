// @test-size medium
// b21 lane 2 — V5-10 / V5-08 trace items for trusted job/attempt/owner/executed scope, controller ownership and scheduling.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, mkRoot } from '../../mission/_wp3-helpers.js';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, startJob, endJob, readPlan, nextStep, intendMutation, setPlanBlocker, updateMilestone,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, dispatchEnd, resolveEffectiveCap } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { fileConflict } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const base = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c, milestones = [{ id: 'M1', title: 'one' }], extra = {}) => setPlan({ ...base(c), objective: 'obj', milestones, ...extra });
const say = (c, sid, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, hook_event_name: 'UserPromptSubmit', prompt } });
const go = (c, id, more = {}) => dispatchStart({ ...base(c), sessionKey: c.sessionKey, engine: 'codex', toolUseId: id, description: id, now: T0, ...more });

describe('b21 l2: parallel scheduling, single owner and caps', () => {
  it('[V5-10:014] parallel work proceeds only where dependencies, write scopes and resource budgets allow it', async () => {
    // dependencies: with M1 running, M3 (after M2, not done) is not ready, M2-independent work is
    const c = await setup();
    await plan(c, [{ id: 'M1', title: 'a' }, { id: 'M2', title: 'b' }, { id: 'M3', title: 'c', after: ['M2'] }, { id: 'M4', title: 'd', after: ['M1'] }]);
    await startJob({ ...base(c), jobId: 'j1', kind: 'test', blocks: 'M2', candidate: '', now: T0, deadlineMs: 10 * 60_000 });
    const n = nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 1 }));
    expect(n.kind).toBe('await-job');
    expect(n.ready.milestone).toBe('M1'); // precedes the waiting M2 in plan order (M3 depends on M2, M4 on undone M1)
    // a running job gating M1 leaves nothing independent: M2 follows M1 in plan order, M3/M4 have unmet deps
    const c1 = await setup();
    await plan(c1, [{ id: 'M1', title: 'a' }, { id: 'M2', title: 'b' }, { id: 'M3', title: 'c', after: ['M2'] }, { id: 'M4', title: 'd', after: ['M1'] }]);
    await startJob({ ...base(c1), jobId: 'j1', kind: 'test', blocks: 'M1', now: T0, deadlineMs: 10 * 60_000 });
    expect(nextStep(readPlan(c1.projectRoot, c1.missionId, { now: T0 + 1 })).ready).toBeUndefined();
    // a job that gates no milestone blocks every overlap
    const c2 = await setup();
    await plan(c2, [{ id: 'M1', title: 'a' }, { id: 'M2', title: 'b' }]);
    await startJob({ ...base(c2), jobId: 'j1', kind: 'test', blocks: '', now: T0, deadlineMs: 10 * 60_000 });
    expect(nextStep(readPlan(c2.projectRoot, c2.missionId, { now: T0 + 1 })).ready).toBeUndefined();
    // write scopes: same file conflicts, different files overlap
    expect(fileConflict(['src/a.js'], [{ toolUseId: 'w1', files: ['src/a.js'] }])).toEqual({ owner: 'w1', file: 'src/a.js' });
    expect(fileConflict(['src/b.js'], [{ toolUseId: 'w1', files: ['src/a.js'] }])).toBeNull();
    const c3 = await setup();
    expect((await go(c3, 'w1', { files: ['src/a.js'], cap: 8 })).fileConflict).toBeUndefined();
    expect((await go(c3, 'w2', { files: ['src/b.js'], cap: 8 })).fileConflict).toBeUndefined();
    expect(await go(c3, 'w3', { files: ['src/a.js'], cap: 8 })).toMatchObject({ fileConflict: true, owner: 'w1', file: 'src/a.js' });
    // resource budgets: second heavy job denied while light work still overlaps
    expect((await go(c3, 'h1', { heavy: 'build', heavyCap: 1, cap: 8 })).heavyDenied).toBeUndefined();
    expect((await go(c3, 'h2', { heavy: 'build', heavyCap: 1, cap: 8 })).heavyDenied).toBe(true);
    expect((await go(c3, 'l1', { cap: 8 })).heavyDenied).toBeUndefined();
  });

  it('[V5-10:014] a milestone whose declared dependencies are all done may run beside a waiting job', async () => {
    const c = await setup();
    await plan(c, [{ id: 'M1', title: 'a' }, { id: 'M2', title: 'b' }, { id: 'M3', title: 'c', after: ['M1'] }]);
    await updateMilestone({ ...base(c), id: 'M1', status: 'done' });
    await startJob({ ...base(c), jobId: 'j2', kind: 'test', blocks: 'M2', now: T0, deadlineMs: 10 * 60_000 });
    const n = nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 1 }));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toMatchObject({ milestone: 'M3' });
  });

  it('[V5-10:015] [V5-08:015] one controller owner; the worker cap is enforced and a lower host limit wins over the task cap', async () => {
    const c = await setup('s1');
    const [a, b] = await Promise.all([
      acquireController({ ...base(c), sessionKey: 's1', now: T0, ttlMs: 60_000 }),
      acquireController({ ...base(c), sessionKey: 's2', now: T0, ttlMs: 60_000 }),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    const owner = a.ok ? 's1' : 's2';
    const other = a.ok ? 's2' : 's1';
    expect(controllerStatus(c.projectRoot, c.missionId, { now: T0 + 1 })).toMatchObject({ held: true, owner });
    // the non-owner cannot dispatch workers
    const denied = await dispatchStart({ ...base(c), sessionKey: other, engine: 'claude', toolUseId: 'x1', now: T0 + 1, cap: 8 });
    expect(denied).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    // effective cap: lower host limit binds, a higher one is ignored
    const cfg = { orchestration: { maxConcurrentSubagents: 6, hostSubagentLimits: { codex: 2, omp: 7 } } };
    expect(resolveEffectiveCap(cfg, 'codex')).toEqual({ cap: 2, bound: 'host:codex' });
    expect(resolveEffectiveCap(cfg, 'omp')).toEqual({ cap: 6, bound: 'config' });
    expect(resolveEffectiveCap(cfg, 'claude')).toEqual({ cap: 6, bound: 'config' });
    // the cap is enforced: the third start over a cap of 2 is denied and holds no slot
    const c2 = await setup();
    const { cap } = resolveEffectiveCap(cfg, 'codex');
    expect((await go(c2, 'w1', { cap })).overCap).toBeUndefined();
    expect((await go(c2, 'w2', { cap })).overCap).toBeUndefined();
    expect(await go(c2, 'w3', { cap })).toMatchObject({ overCap: true, running: 2, cap: 2 });
    await dispatchEnd({ ...base(c2), sessionKey: c2.sessionKey, toolUseId: 'w1', status: 'completed' });
    expect((await go(c2, 'w4', { cap })).overCap).toBeUndefined();
  });
});

describe('b21 l2: owner, permission and controller for writes and external effects', () => {
  it('[V5-10:035] [V5-08:035] external-effect intents need the active controller and no owner STOP, and record who made them', async () => {
    const c = await setup('s1');
    await plan(c);
    const g = await acquireController({ ...base(c), sessionKey: 's1', now: Date.now(), ttlMs: 60_000 });
    expect(g.ok).toBe(true);
    // a session that is not the controller is refused for writes and external effects
    expect(await intendMutation({ ...base(c), sessionKey: 's2', id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(await startJob({ ...base(c), sessionKey: 's2', jobId: 'j', kind: 'release-verify' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(readPlan(c.projectRoot, c.missionId).mutations).toHaveLength(0);
    // a superseded generation of the holder is refused too
    expect(await intendMutation({ ...base(c), sessionKey: 's1', controllerGeneration: g.generation + 5, id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, reason: 'stale-generation' });
    // the holder is allowed and its intent names session + generation
    const ok = await intendMutation({ ...base(c), sessionKey: 's1', controllerGeneration: g.generation, id: 'pub', action: 'npm publish', target: 'registry' });
    expect(ok.ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).mutations[0]).toMatchObject({ id: 'pub', status: 'unknown', by: { session: 's1', generation: g.generation } });
    // owner permission: a standing STOP refuses the effect even for the controller
    const c2 = await setup('s1');
    await plan(c2);
    await say(c2, 's1', 'stop');
    expect(readPlan(c2.projectRoot, c2.missionId).ownerStop).toBeTruthy();
    expect(await intendMutation({ ...base(c2), sessionKey: 's1', id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, reason: 'owner-stop' });
  });
});

describe('b21 l2: trusted job, attempt, owner and executed scope', () => {
  it('[V5-10:069] jobs keep distinct host id, attempt and producing session/controller generation', async () => {
    const c = await setup('s1');
    await plan(c);
    await setCandidate({ ...base(c), id: 'cand-A' });
    const g = await acquireController({ ...base(c), sessionKey: 's1', now: Date.now(), ttlMs: 60_000 });
    await startJob({ ...base(c), sessionKey: 's1', jobId: 'j1', kind: 'test', hostId: 'host-111', scope: 'tests/a', owner: 'worker-a' });
    await endJob({ ...base(c), sessionKey: 's1', jobId: 'j1', outcome: 'failure', ref: 'log1' });
    const r2 = await startJob({ ...base(c), sessionKey: 's1', jobId: 'j2', kind: 'test', hostId: 'host-222', scope: 'tests/a', owner: 'worker-b' });
    expect(r2.attempt).toBe(2);
    const jobs = readPlan(c.projectRoot, c.missionId).jobs;
    expect(jobs.map((j) => [j.jobId, j.hostId, j.attempt, j.owner, j.candidate, j.scope])).toEqual([
      ['j1', 'host-111', 1, 'worker-a', 'cand-A', 'tests/a'], ['j2', 'host-222', 2, 'worker-b', 'cand-A', 'tests/a'],
    ]);
    for (const j of jobs) expect(j.by).toEqual({ session: 's1', generation: g.generation });
    // a job started without a session carries no fabricated producer
    await startJob({ ...base(c), jobId: 'j3', kind: 'lint' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'j3').by).toBeUndefined();
  });

  it('[V5-10:070] a job start names the prerequisite blocking it: owner STOP, a running twin, an unreconciled timeout', async () => {
    const c = await setup();
    await plan(c);
    await startJob({ ...base(c), jobId: 'j1', kind: 'test', key: 'k', now: T0, deadlineMs: 60_000 });
    expect(await startJob({ ...base(c), jobId: 'j2', kind: 'test', key: 'k', now: T0 + 1 })).toEqual({ ok: false, reason: 'already-running' });
    expect(await startJob({ ...base(c), jobId: 'j3', kind: 'test', key: 'k', now: T0 + 120_000 })).toEqual({ ok: false, reason: 'unreconciled-timeout' });
    // a different key is not blocked
    expect((await startJob({ ...base(c), jobId: 'j4', kind: 'test', key: 'other', now: T0 + 1 })).ok).toBe(true);
    await say(c, c.sessionKey, 'stop');
    expect(await startJob({ ...base(c), jobId: 'j5', kind: 'build', now: T0 + 2 })).toEqual({ ok: false, reason: 'owner-stop' });
  });

  it('[V5-10:075] racing starts of one job id are resolved by the store dedupe: exactly one job.start', async () => {
    const c = await setup();
    await plan(c);
    const rs = await Promise.all(Array.from({ length: 6 }, () => startJob({ ...base(c), jobId: 'race', kind: 'test' })));
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    for (const r of rs.filter((x) => !x.ok)) expect(r.reason).toBe('duplicate-job-id');
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.jobId === 'race')).toHaveLength(1);
  });

  it('[V5-10:077] [V5-10:376] [V5-08:353] a result from another candidate or another executed scope is recorded as failure with both ids and must be recovered', async () => {
    const c = await setup();
    await plan(c);
    await setCandidate({ ...base(c), id: 'cand-A' });
    await startJob({ ...base(c), jobId: 'rv1', kind: 'release-verify', scope: 'full' });
    const r = await endJob({ ...base(c), jobId: 'rv1', outcome: 'success', candidate: 'cand-B', ref: 'out.log' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-A', executed: 'cand-B' } });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ status: 'failure', candidateMismatch: { requested: 'cand-A', executed: 'cand-B' } });
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', job: { jobId: 'rv1', kind: 'release-verify' } });
    // scope mismatch
    await startJob({ ...base(c), jobId: 'rv2', kind: 'release-verify', key: 's', scope: 'full' });
    const r2 = await endJob({ ...base(c), jobId: 'rv2', outcome: 'success', scope: 'unit-only' });
    expect(r2).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'full', executed: 'unit-only' } });
    st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs.find((j) => j.jobId === 'rv2').status).toBe('failure');
    // counterfactual: matching candidate and scope is recorded as success
    await startJob({ ...base(c), jobId: 'rv3', kind: 'release-verify', key: 'ok', scope: 'full' });
    await endJob({ ...base(c), jobId: 'rv3', outcome: 'success', scope: 'full', candidate: 'cand-A' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'rv3')).toMatchObject({ status: 'success', executedScope: 'full' });
  });

  it('[V5-10:078] the next caller receives the verified result, the recovery strategy, or the exact outstanding prerequisite', async () => {
    const c = await setup();
    await plan(c, [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'ship' }], { maxJobAttempts: 1 });
    await startJob({ ...base(c), jobId: 'j1', kind: 'test', now: T0, deadlineMs: 60_000, hostId: 'pid-9' });
    // deadline passed without a result: reconcile with the host id before any retry
    expect(nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 120_000 }))).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'test', key: '', status: 'timeout', hostId: 'pid-9' } });
    await endJob({ ...base(c), jobId: 'j1', outcome: 'failure' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
    await startJob({ ...base(c), jobId: 'j2', kind: 'test' });
    await endJob({ ...base(c), jobId: 'j2', outcome: 'success', ref: 'pass.log' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    await setPlanBlocker({ ...base(c), id: 'B1', cause: 'npm token missing', prerequisite: 'owner provides NPM_TOKEN' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'B1', prerequisite: 'owner provides NPM_TOKEN' }] });
  });

  it('[V5-10:079] the installed CLI entry `ukit mission plan job start/end` reaches the plan store that owns the job', async () => {
    const projectRoot = mkRoot();
    const log = []; const run = (argv) => runMission({ projectRoot, argv, log: (s) => log.push(String(s)) });
    const { missionId } = ensureMission({ projectRoot, sessionKey: 'codex' });
    await setPlan({ projectRoot, missionId, objective: 'o', milestones: [{ id: 'M1', title: 't' }] });
    await run(['plan', 'job', 'start', 'cli-j1', 'test', '--host-id', 'h-7']);
    let j = readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === 'cli-j1');
    expect(j).toMatchObject({ kind: 'test', status: 'running' });
    await run(['plan', 'job', 'end', 'cli-j1', 'failure']);
    j = readPlan(projectRoot, missionId)?.jobs.find((x) => x.jobId === 'cli-j1');
    expect(j.status).toBe('failure');
  });

  it('[V5-10:265] a wrong-owner receipt with a successful outcome is refused and does not complete the job', async () => {
    const c = await setup('s1');
    await plan(c);
    await acquireController({ ...base(c), sessionKey: 's1', now: Date.now(), ttlMs: 60_000 });
    await startJob({ ...base(c), sessionKey: 's1', jobId: 'j1', kind: 'release-verify' });
    const r = await endJob({ ...base(c), sessionKey: 's2', jobId: 'j1', outcome: 'success', ref: 'all green' });
    expect(r).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('running');
    // the owner's own receipt is applied
    await endJob({ ...base(c), sessionKey: 's1', jobId: 'j1', outcome: 'success', ref: 'all green' });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0].status).toBe('success');
  });
});
