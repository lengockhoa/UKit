// @test-size medium
// V5-19 lifecycle diagnosis (wave 9): a stalled task is traced straight to its authoritative owner (job host id, unreceipted
// mutation, owner STOP, blocker prerequisite) from the plan state alone; STOP and resume follow the journal, side-effect
// commands are guarded by the same state, and a candidate or scope change is visible before any effectful step.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  setPlan, startJob, endJob, readPlan, nextStep, reconcile, guardCommand, intendMutation, setPlanBlocker, setCandidate,
  addEvidence, publishDecision, explainMissing, setNext, renderTrace, standingOwnerStop,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => cleanRoots());
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const say = (c, text, extra = {}) => recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text, ...extra });
async function planned() {
  const c = await setup('s1');
  await setPlan(A(c, { objective: 'ship telemetry', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'docs' }, { id: 'M3', title: 'release' }] }));
  return c;
}

describe('V5-19 a stalled task is traced to its authoritative owner', () => {
  // V5-19 #81 #206
  it('a job past its deadline without an end is diagnosed as reconcile-job naming the host id, not a silent retry', async () => {
    const c = await planned();
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'j1', kind: 'test', hostId: 'bash-77', deadlineMs: 1000, now: t0 }));
    const st = readPlan(c.projectRoot, c.missionId, { now: t0 + 5000 });
    expect(nextStep(st)).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'test', key: '', status: 'timeout', hostId: 'bash-77' } });
    expect(await startJob(A(c, { jobId: 'j2', kind: 'test', now: t0 + 5000 }))).toEqual({ ok: false, reason: 'unreconciled-timeout' });
  });

  // V5-19 #81 #13
  it('a running job that gates one milestone lets an earlier independent milestone proceed and names the wait', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'review', hostId: 'agent-3', blocks: 'M3' }));
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.jobs[0]).toMatchObject({ jobId: 'j1', kind: 'review', hostId: 'agent-3', blocks: 'M3' });
    expect(n.ready).toEqual({ milestone: 'M1', action: 'Start M1: build' });
  });

  // V5-19 #81
  it('a failed job is diagnosed with its bounded recovery strategy: retry, then reassign, then escalate', async () => {
    const c = await planned();
    const strategies = [];
    for (const id of ['a', 'b', 'c']) {
      await startJob(A(c, { jobId: id, kind: 'test' }));
      await endJob(A(c, { jobId: id, outcome: 'failure', ref: `run ${id}` }));
      strategies.push(nextStep(readPlan(c.projectRoot, c.missionId)).strategy);
    }
    expect(strategies).toEqual(['retry', 'reassign', 'escalate']);
  });

  // V5-19 #38 #13
  it('a global blocker is the next step with its cause and prerequisite; a milestone blocker parks only that milestone', async () => {
    const c = await planned();
    await setPlanBlocker(A(c, { id: 'creds', cause: 'npm token missing', prerequisite: 'owner runs npm login', milestone: 'M3' }));
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    await setPlanBlocker(A(c, { id: 'net', cause: 'registry unreachable', prerequisite: 'network back' }));
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('blocked');
    expect(n.blockers.map((b) => [b.id, b.cause, b.prerequisite])).toEqual([['net', 'registry unreachable', 'network back']]);
  });

  // V5-19 #27 #22
  it('an unreceipted side effect is reconciled before anything else and a moved HEAD says it probably happened', async () => {
    const c = await planned();
    await intendMutation(A(c, { id: 'tag-1', action: 'git tag v1', target: 'origin', head: 'a'.repeat(40) }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1', action: 'git tag v1', target: 'origin' }] });
    const r = reconcile(st, { head: 'b'.repeat(40) });
    expect(r.mismatches).toEqual(['mutation tag-1 (git tag v1) has an intent but no receipt; HEAD moved since the intent (aaaaaaaa -> bbbbbbbb): it probably happened']);
    expect(r.actions).toEqual(['check origin for git tag v1; run ukit mission plan receipt tag-1 success|absent — never replay blindly']);
  });

  // V5-19 #22 #33
  it('a candidate change is reported before use and evidence bound to the old candidate becomes stale', async () => {
    const c = await planned();
    await setCandidate(A(c, { id: 'cand-old', version: '1.0.0' }));
    await addEvidence(A(c, { kind: 'release-verify', ref: 'yarn release:verify PASS' }));
    await setCandidate(A(c, { id: 'cand-new', version: '1.0.0' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence[0]).toMatchObject({ candidate: 'cand-old', stale: true });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-verify: bound to superseded candidate cand-old, current is cand-new', 'review: none recorded']);
    expect(reconcile(st, { candidate: 'cand-x' }).mismatches[0]).toBe('candidate changed (cand-new -> cand-x)');
  });

  // V5-19 #33
  it('a job result whose executed scope differs from the requested scope is recorded as a failure with both scopes', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'test', scope: 'tests/a' }));
    const r = await endJob(A(c, { jobId: 'j1', outcome: 'success', scope: 'tests/b' }));
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/a', executed: 'tests/b' } });
    expect(readPlan(c.projectRoot, c.missionId).jobs[0]).toMatchObject({ status: 'failure' });
  });

  // V5-19 #81
  it('a job a host reports running but that is not live is reported as a mismatch with the recovery action', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'build', hostId: 'h-9' }));
    const r = reconcile(readPlan(c.projectRoot, c.missionId), { liveJobIds: ['h-1'] });
    expect(r.mismatches).toEqual(['job j1 (build) recorded running but not live in this host']);
    expect(r.actions[0]).toMatch(/^ukit mission plan job end j1 failure \(suspended\)/);
  });
});

describe('V5-19 STOP, resume and authorization trace', () => {
  // V5-19 #193 #10
  it('an owner STOP in the journal makes the next step stopped and refuses new jobs and side-effect intents', async () => {
    const c = await planned();
    const p = await say(c, 'dừng lại', { ownerStop: true });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toEqual({ kind: 'stopped', reason: `owner STOP in ${p.prompt.promptId}; wait for a new owner prompt` });
    expect(await startJob(A(c, { jobId: 'j1', kind: 'test' }))).toEqual({ ok: false, reason: 'owner-stop' });
    expect(await intendMutation(A(c, { id: 'p', action: 'npm publish' }))).toEqual({ ok: false, reason: 'owner-stop' });
  });

  // V5-19 #196 #193
  it('a question or bare acknowledgement keeps the STOP while a new work order resumes it', async () => {
    const c = await planned();
    await say(c, 'stop', { ownerStop: true });
    await say(c, 'ok');
    await say(c, 'what is the status?');
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).not.toBeNull();
    await say(c, 'Continue the docs milestone now.');
    expect(readPlan(c.projectRoot, c.missionId).ownerStop).toBeNull();
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('milestone');
  });

  // V5-19 #196
  it('a system-origin prompt never lifts a standing owner STOP', () => {
    const prompts = [{ origin: 'user', promptId: 'P1', ownerStop: true, text: 'stop' }, { origin: 'system', promptId: 'P2', text: 'Continue the work now.' }];
    expect(standingOwnerStop(prompts)).toEqual({ promptId: 'P1' });
  });

  // V5-19 #39 #10
  it('side-effect commands follow the same state: STOP refuses commit and push, unmet gates refuse publish, reads pass', async () => {
    const c = await planned();
    await setCandidate(A(c, { id: 'cand-1', version: '2.0.0' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(guardCommand('git status', { st })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git -C repo commit -m x', { st, stop: true })).toEqual({ allowed: false, kind: 'git', reason: 'owner-stop' });
    expect(guardCommand('npm publish', { st })).toEqual({ allowed: false, kind: 'publish', reason: 'release-gate', decision: 'not-eligible', missing: ['release-verify', 'review'] });
    await addEvidence(A(c, { kind: 'release-verify', ref: 'PASS' }));
    await addEvidence(A(c, { kind: 'review', ref: 'APPROVED' }));
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-19 #193
  it('the executed-step trace keeps next, executed action and result in order with secrets redacted', async () => {
    const c = await planned();
    await setNext(A(c, { action: 'run tests', verified: 'built package', result: 'ok' }));
    await setNext(A(c, { action: 'publish', verified: 'ran tests with token=npm_abcdefghijklmnopqrstuvwxyz0123456789', result: 'fail' }));
    const t = renderTrace(readPlan(c.projectRoot, c.missionId));
    const lines = t.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^1\. \[ok\] next: \(none recorded\) -> executed: built package/);
    expect(lines[1]).toMatch(/^2\. \[fail\] next: run tests -> executed: ran tests with/);
    expect(t).not.toContain('npm_abcdefghijklmnopqrstuvwxyz0123456789');
  });

  // V5-19 #22
  it('a registry that already serves the version is never republished and needs post-publish verification', async () => {
    const c = await planned();
    await setCandidate(A(c, { id: 'cand-1', version: '3.0.0' }));
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '3.0.0', registryVersion: '3.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    expect(reconcile(st, { version: '3.0.0', registryVersion: '3.0.0' }).actions).toEqual(['ukit mission plan release 3.0.0 --verified-ref <post-publish evidence> after post-publish verification; never republish']);
  });
});
