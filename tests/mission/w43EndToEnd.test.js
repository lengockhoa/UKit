// V5-08 wave-4: end-to-end recovery and completion - goal identity through the lifecycle, independent work while
// something is pending, parallel admission, ready/closure conditions, invalidation, counts, and proof vs plans/logs.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, dispatchEnd, jobStart, jobEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  setPlan, setCandidate, setNext, addEvidence, startJob, endJob, intendMutation, confirmMutation, recordRelease, recordDecision,
  updateMilestone, setPlanBlocker, clearPlanBlocker, grantRelease, readPlan, nextStep, publishDecision, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const job = (c, id) => plan(c).jobs.find((j) => j.jobId === id);
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const alive = () => ({ exists: true, start: 'Mon Dec  9 10:00:00 2026' });
async function record(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); const rej = g.lastRejection; await persistGraph(g, c); return { ok, rej }; }
async function reqs(c, texts) {
  const g = await loadGraph(c);
  const out = [];
  for (const [i, text] of texts.entries()) {
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    out.push({ rq: rq.id, task: t.id, ac: g.addAc({ taskId: t.id, reqId: rq.id }).id });
  }
  await persistGraph(g, c);
  return out;
}
async function planned(c, milestones = [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'review' }], extra = {}) {
  await setPlan({ ...lib(c), objective: 'ship', milestones, ...extra });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
}

describe('identity through the whole lifecycle', () => {
  // V5-08 #8
  it('one task and one Goal id survive dispatch, review, a background job, a failed-worker recovery and integration', async () => {
    const c = await setup();
    await planned(c);
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    const d1 = await dispatchStart({ ...c, toolUseId: 'w1', description: 'impl worker', background: true, taskId: a.task, taskRevision: 1 });
    const goalId = d1.goalId;
    await dispatchEnd({ ...c, toolUseId: 'w1', status: 'failed', force: true });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    const d2 = await dispatchStart({ ...c, toolUseId: 'w2', description: 'impl worker retry', background: true, taskId: a.task, taskRevision: 1 });
    const rv = await dispatchStart({ ...c, toolUseId: 'rv1', description: 'review', subagentType: 'code-reviewer', background: true, taskId: a.task, taskRevision: 1 });
    const bj = await jobStart({ ...c, engine: 'codex', taskId: 'b1', command: 'yarn test', pid: 99, probe: alive });
    expect([d2.goalId, rv.goalId, bj.goalId]).toEqual([goalId, goalId, goalId]);
    expect(plan(c).jobs.map((j) => [j.jobId, j.owner])).toEqual([['dispatch-w1', goalId], ['dispatch-w2', goalId], ['dispatch-rv1', goalId], ['bash-b1', goalId]]);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.map((d) => d.taskId)).toEqual([a.task, a.task, a.task]);
    for (const t of ['w2', 'rv1']) await dispatchEnd({ ...c, toolUseId: t, status: 'completed', force: true });
    await jobEnd({ ...c, taskId: 'b1', status: 'completed' });
    expect((await record(c, a.ac, { kind: 'test', ref: 'vitest-b1', taskId: a.task, jobId: 'bash-b1' })).ok).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(goalId);
  });
});

describe('independent work while something is pending', () => {
  // V5-08 #13 #454
  it('while a reviewer job and a capability blocker each park one milestone, independent verification is offered and runs', async () => {
    const c = await setup();
    await planned(c, [{ id: 'V', title: 'verify suite' }, { id: 'R', title: 'review' }, { id: 'D', title: 'deploy docs' }]);
    await setPlanBlocker({ ...lib(c), id: 'cap', cause: 'docs host offline', prerequisite: 'docs host reachable', milestone: 'D' });
    await startJob({ ...lib(c), jobId: 'rev', kind: 'review', blocks: 'R' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'rev' }], ready: { milestone: 'V', action: 'Start V: verify suite' } });
    expect((await startJob({ ...lib(c), jobId: 'suite', kind: 'verify', blocks: 'V' })).ok).toBe(true);
    await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', ref: 'vitest ok' });
    await updateMilestone({ ...lib(c), id: 'V', status: 'done' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'rev' }] });
    await endJob({ ...lib(c), jobId: 'rev', outcome: 'success', ref: 'APPROVED' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'milestone', milestone: 'R' }); // D stays parked by its blocker
  });

  // V5-08 #470
  it('with only the release grant missing, preparation and verification finish while publish alone is refused', async () => {
    const c = await setup();
    await planned(c, [{ id: 'P', title: 'prepare' }], { releaseGates: ['release-verify', 'review', 'release-grant'] });
    expect((await startJob({ ...lib(c), jobId: 'rv', kind: 'release-verify' })).ok).toBe(true);
    await endJob({ ...lib(c), jobId: 'rv', outcome: 'success', ref: 'PASS' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    await updateMilestone({ ...lib(c), id: 'P', status: 'done' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    expect(guardCommand('git commit -m prep', { st: plan(c) }).allowed).toBe(true);
    await grantRelease({ ...lib(c), version: '1.0.0', by: 'owner' });
    expect(guardCommand('npm publish', { st: plan(c) }).allowed).toBe(true);
  });

  // V5-08 #14
  it('parallel assignments are admitted only within write scope and the concurrency budget', async () => {
    const c = await setup();
    await planned(c);
    const go = (id, files) => dispatchStart({ ...c, toolUseId: id, description: id, background: true, files, cap: 2 });
    expect(await go('a', ['src/a.js'])).toMatchObject({ ok: true, jobStarted: true });
    expect(await go('b', ['src/a.js'])).toMatchObject({ fileConflict: true, owner: 'a', file: 'src/a.js', jobStarted: false });
    expect(await go('c', ['src/c.js'])).toMatchObject({ jobStarted: true }); // disjoint write scope overlaps usefully
    expect(await go('d', ['src/d.js'])).toMatchObject({ overCap: true, running: 2, cap: 2, jobStarted: false });
    expect(plan(c).jobs.filter((j) => j.status === 'running').map((j) => j.jobId)).toEqual(['dispatch-a', 'dispatch-c']);
    await dispatchEnd({ ...c, toolUseId: 'a', status: 'completed', force: true });
    expect(await go('b2', ['src/a.js'])).toMatchObject({ jobStarted: true }); // the owner ended: serialized, not lost
  });
});

describe('results, scope and invalidation', () => {
  // V5-08 #448
  it('a test run on an earlier worker candidate keeps its scope and candidate but no longer counts for the new one', async () => {
    const c = await setup();
    await planned(c);
    await startJob({ ...lib(c), jobId: 't1', kind: 'verify', scope: 'tests/export' });
    await endJob({ ...lib(c), jobId: 't1', outcome: 'success', ref: 'run-1', scope: 'tests/export' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED on cand-1' });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' });
    expect(job(c, 't1')).toMatchObject({ candidate: 'cand-1', scope: 'tests/export', executedScope: 'tests/export', status: 'success', stale: true });
    expect(plan(c).evidence[0]).toMatchObject({ ref: 'APPROVED on cand-1', candidate: 'cand-1', stale: true });
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing).toEqual(['release-verify', 'review']);
  });

  // V5-08 #226
  it('records the reservation, the host result, the acceptance and the successor state as separate facts', async () => {
    const c = await setup();
    await planned(c, [{ id: 'T', title: 'tag' }]);
    await intendMutation({ ...lib(c), id: 'tag', action: 'git tag v1.0.0', head: 'h1' });
    expect(plan(c).mutations[0]).toMatchObject({ status: 'unknown', head: 'h1' }); // reservation
    expect(nextStep(plan(c)).kind).toBe('reconcile-mutation');
    await startJob({ ...lib(c), jobId: 'tagjob', kind: 'git', hostId: 'host-5' });
    await endJob({ ...lib(c), jobId: 'tagjob', outcome: 'success', ref: 'exit 0' }); // host result
    expect(plan(c).mutations[0].status).toBe('unknown'); // a host result is not acceptance
    await confirmMutation({ ...lib(c), id: 'tag', outcome: 'success', ref: 'git tag -l v1.0.0' }); // acceptance
    const st = plan(c);
    expect(st.mutations[0]).toMatchObject({ status: 'success', ref: 'git tag -l v1.0.0' });
    expect(job(c, 'tagjob')).toMatchObject({ status: 'success', ref: 'exit 0', hostId: 'host-5' });
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'T' }); // successor state
  });

  // V5-08 #228
  it('a candidate, requirement or environment change invalidates scoped proof; replays add no duplicate work', async () => {
    const c = await setup(); write(c, 'src/f0.js', 'a');
    await planned(c);
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    await record(c, a.ac, { kind: 'test', ref: 't0', taskId: a.task, files: ['src/f0.js'] });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'R1' });
    expect((await check(c)).verdict).toBe('closable');
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' }); // candidate
    expect(plan(c).evidence[0].stale).toBe(true);
    write(c, 'src/f0.js', 'env drift'); // environment/source
    expect((await check(c)).stale.map((x) => x.id)).toEqual([a.rq]);
    await record(c, a.ac, { kind: 'test', ref: 't1', taskId: a.task, files: ['src/f0.js'] });
    expect((await check(c)).verdict).toBe('closable');
    const [n] = await reqs(c, ['Add pagination to the report table.']); // requirement
    expect((await check(c)).unverified.map((x) => x.id)).toEqual([n.rq]);
    await record(c, a.ac, { kind: 'test', ref: 't1', taskId: a.task, files: ['src/f0.js'] }); // replay
    expect((await loadGraph(c)).state.acs[a.ac].evidence.map((e) => e.ref)).toEqual(['t0', 't1']);
  });
});

describe('ready condition, handoff and recovery', () => {
  // V5-08 #238 #431
  it('closure is ready only when every condition holds; each partial state alone keeps it not closable', async () => {
    const c = await setup();
    await planned(c);
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    await dispatchStart({ ...c, toolUseId: 'bg', description: 'worker', background: true });
    await setPlanBlocker({ ...lib(c), id: 'B1', cause: 'needs creds' });
    const items = async () => (await check(c)).items;
    expect(await items()).toEqual([`${a.rq}: no verified AC evidence`, 'open job bg', 'plan blocker B1: needs creds; resume trigger not recorded']);
    await record(c, a.ac, { kind: 'test', ref: 'ok', taskId: a.task });
    expect(await items()).toEqual(['open job bg', 'plan blocker B1: needs creds; resume trigger not recorded']);
    await dispatchEnd({ ...c, toolUseId: 'bg', status: 'completed', force: true });
    expect(await items()).toEqual(['plan blocker B1: needs creds; resume trigger not recorded']);
    await clearPlanBlocker({ ...lib(c), id: 'B1' });
    expect(await check(c)).toMatchObject({ verdict: 'closable', status: 'ok', items: [] });
  });

  // V5-08 #230
  it('the installed CLI restore hands the next caller the exact outstanding prerequisite, then the verified next step', async () => {
    const c = await setup('codex');
    await feed(c, 'Add the export button to the report page.');
    await planned(c);
    await setPlanBlocker({ ...lib(c), id: 'creds', cause: 'npm token missing', prerequisite: 'owner adds NPM token' });
    const restore = async () => { const L = []; await runMission({ projectRoot: c.projectRoot, argv: ['restore'], log: (l) => L.push(l) }); return L.join('\n'); };
    expect(await restore()).toMatch(/next \(blocked\): blocked: creds needs owner adds NPM token/);
    await clearPlanBlocker({ ...lib(c), id: 'creds' });
    await updateMilestone({ ...lib(c), id: 'M1', status: 'done', evidenceRefs: ['vitest ok'] });
    const out = await restore();
    expect(out).toMatch(/milestones 1\/2 done/);
    expect(out).toMatch(/next \(milestone\): Start M2: review/);
  });

  // V5-08 #233
  it('an input or capability change between decision and execution is caught at execution, not by the earlier decision', async () => {
    const c = await setup('A');
    await planned(c, [{ id: 'S', title: 'ship' }]);
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    const decided = publishDecision(plan(c), { version: '1.0.0' });
    expect(decided.decision).toBe('eligible');
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.0' }); // input changed after the decision
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await acquireController({ ...lib(c), sessionKey: 'B', ttlMs: 3_600_000 }); // capability moved to another session
    expect(await intendMutation({ ...lib(c), sessionKey: 'A', id: 'pub', action: 'npm publish' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(count(c, 'mutation.intent')).toBe(0);
  });

  // V5-08 #240
  it('a publish whose outcome is unknown names the exact recovery: reconcile the registry, then receipt, never retry first', async () => {
    const c = await setup();
    await planned(c, [{ id: 'S', title: 'ship' }]);
    await reqs(c, ['Fix the export and publish it to npm.']);
    await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0', head: 'h1' });
    const r = await check(c);
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub-1' });
    expect(r.items).toContain('release-receipt-missing: publish intent pub-1 is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt pub-1 success|absent before any retry');
    expect(await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0' })).toMatchObject({ reason: 'unreconciled-intent' });
    await confirmMutation({ ...lib(c), id: 'pub-1', outcome: 'absent', ref: 'npm view: 404' });
    expect((await intendMutation({ ...lib(c), id: 'pub-1', action: 'npm publish 1.0.0' })).ok).toBe(true); // fallback: one new attempt
  });
});

describe('counts and proof sources', () => {
  // V5-08 #432
  it('intended operations equal observed ones after replays of dispatch, job, intent, receipt and release', async () => {
    const c = await setup();
    await planned(c, [{ id: 'S', title: 'ship' }]);
    for (let i = 0; i < 3; i += 1) {
      await dispatchStart({ ...c, toolUseId: 'w1', description: 'worker', background: true });
      await startJob({ ...lib(c), jobId: 'v1', kind: 'verify' });
      await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish', head: 'h1' });
    }
    for (let i = 0; i < 3; i += 1) {
      await confirmMutation({ ...lib(c), id: 'pub', outcome: 'success', ref: 'served' });
      await recordRelease({ ...lib(c), version: '1.0.0', verifiedRef: 'post-publish PASS' });
      await endJob({ ...lib(c), jobId: 'v1', outcome: 'success' });
    }
    const observed = Object.fromEntries(['dispatch', 'job.start', 'job.end', 'mutation.intent', 'mutation.receipt', 'release.record'].map((k) => [k, count(c, k)]));
    expect(observed).toEqual({ dispatch: 1, 'job.start': 2, 'job.end': 1, 'mutation.intent': 1, 'mutation.receipt': 1, 'release.record': 1 });
    expect(plan(c).jobs.map((j) => j.jobId)).toEqual(['dispatch-w1', 'v1']);
  });

  // V5-08 #433
  it('plans, logs, decisions and predicted outcomes never stand in for scoped proof or closure', async () => {
    const c = await setup();
    await planned(c, [{ id: 'S', title: 'ship' }]);
    const [a] = await reqs(c, ['Add the export button to the report page.']);
    await updateMilestone({ ...lib(c), id: 'S', status: 'done', note: 'all tests pass (predicted)' });
    await setNext({ ...lib(c), action: 'publish', verified: 'tests are green per log' });
    await recordDecision({ ...lib(c), id: 'D1', decision: 'export works, verified manually' });
    await startJob({ ...lib(c), jobId: 'v1', kind: 'release-verify' });
    await endJob({ ...lib(c), jobId: 'v1', outcome: 'success', ref: 'log says PASS' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'reviewer will approve', ok: false });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect((await check(c)).unverified).toEqual([{ id: a.rq, reason: 'unverified-ac' }]);
    expect(await record(c, a.ac, { kind: 'test', ref: 'unknown: expected to pass' })).toEqual({ ok: false, rej: 'unavailable-evidence' });
    expect((await check(c)).verdict).toBe('not-closable');
  });
});
