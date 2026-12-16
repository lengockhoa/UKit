// @test-size medium
// b25 lane D: the mission plan/closure runtime (real events in temp mission dirs, no network) - the level of final verification a
// task requires (V5-09:485, V5-16:485), distinct provenance for ownership/Goal/reservation evidence (V5-02:069), unaffected job state
// after a material job input changes (V5-10:274) and unaffected proof after checkout/master/ownership changes (V5-15:251). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, grantRelease, readPlan, publishDecision, guardCommand,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { acquireController, releaseController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, jobStart, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
async function addReq(c, text, paths) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: r.prompt.text.slice(0, 40) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, t, ac };
}
async function prove(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, { kind: 'test', ...ev }); await persistGraph(g, c); return ok; }

describe('b25 lane D plan and closure state', () => {
  it('[b25-485-level] final test, review and package conditions are demanded at the level the task requires: no release for a task that ships nothing, verify plus review by default, exactly the plan release gates otherwise', async () => {
    // 1. a task that ships nothing closes on its own proof; no publish is demanded or eligible, preparation stays allowed
    const t = await setup('codex');
    const q = await addReq(t, 'Fix the rounding bug in totals.', ['src/totals.js']);
    expect(await prove(t, q.ac.id, { ref: 'vitest#totals' })).toBe(true);
    expect((await check(t)).verdict).toBe('closable');
    expect(plan(t)).toBeNull();
    expect(publishDecision(plan(t), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['plan'] });
    expect(guardCommand('git commit -m fix', { st: plan(t) })).toEqual({ allowed: true, kind: 'git' });
    // 2. default release level: release verification and an independent review, both on the exact candidate
    const d = await setup('codex');
    await setPlan(A(d, { objective: 'ship', milestones: [{ id: 'A', title: 'a' }] }));
    await setCandidate(A(d, { id: 'c1', version: '1.0.0' }));
    expect(publishDecision(plan(d), { version: '1.0.0' }).missing).toEqual(['release-verify', 'review']);
    await addEvidence(A(d, { kind: 'release-verify', ref: 'yarn release:verify PASS' }));
    expect(publishDecision(plan(d), { version: '1.0.0' }).missing).toEqual(['review']);
    await addEvidence(A(d, { kind: 'review', ref: 'review receipt APPROVED' }));
    expect(publishDecision(plan(d), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    // 3. a plan that names fewer gates demands only those; a plan that adds a grant gate demands the owner grant as well
    const l = await setup('codex');
    await setPlan(A(l, { objective: 'internal tool', milestones: [{ id: 'A', title: 'a' }], releaseGates: ['release-verify'] }));
    await setCandidate(A(l, { id: 'c1', version: '1.0.0' }));
    await addEvidence(A(l, { kind: 'release-verify', ref: 'yarn release:verify PASS' }));
    expect(publishDecision(plan(l), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    const g = await setup('codex');
    await setPlan(A(g, { objective: 'public', milestones: [{ id: 'A', title: 'a' }], releaseGates: ['release-verify', 'review', 'release-grant'] }));
    await setCandidate(A(g, { id: 'c1', version: '1.0.0' }));
    await addEvidence(A(g, { kind: 'release-verify', ref: 'PASS' }));
    await addEvidence(A(g, { kind: 'review', ref: 'APPROVED' }));
    expect(publishDecision(plan(g), { version: '1.0.0' }).missing).toEqual(['release-grant']);
    expect(guardCommand('npm publish', { st: plan(g) })).toMatchObject({ allowed: false, kind: 'publish', missing: ['release-grant'] });
    await grantRelease(A(g, { version: '1.0.0', by: 'owner' }));
    expect(guardCommand('npm publish', { st: plan(g) })).toEqual({ allowed: true, kind: 'publish' });
  });

  it('[b25-069-provenance] evidence from task ownership, Goal binding and operation reservation each keep their own session, controller generation, Goal, host task and source head instead of merging', async () => {
    const c = await setup('s1');
    await setPlan(A(c, { objective: 'o', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setCandidate(A(c, { id: 'c1', version: '1.0.0' }));
    await addEvidence(A(c, { kind: 'test', ref: 'vitest#other', sessionKey: 's2' })); // a session that holds no lease
    const lease = await acquireController(A(c, { sessionKey: 's1' }));
    expect(lease.ok).toBe(true);
    await addEvidence(A(c, { kind: 'review', ref: 'APPROVED', sessionKey: 's1' })); // task ownership
    expect((await dispatchStart(A(c, { sessionKey: 's1', toolUseId: 'toolu_1', description: 'worker' }))).ok).toBe(true);
    expect((await jobStart(A(c, { sessionKey: 's1', taskId: 'bg1', command: 'yarn test' }))).ok).toBe(true); // Goal binding
    const goalId = goalStatus(c.projectRoot, c.missionId, 's1').goalId;
    expect(goalId).toBeTruthy();
    expect((await intendMutation(A(c, { id: 'push-1', action: 'git push', target: 'origin', head: 'abc1234', sessionKey: 's1' }))).ok).toBe(true); // operation reservation
    const st = plan(c);
    const own = st.evidence.find((e) => e.kind === 'review');
    const other = st.evidence.find((e) => e.ref === 'vitest#other');
    expect(own.by).toEqual({ session: 's1', generation: lease.generation });
    expect(other.by).toEqual({ session: 's2' });
    const job = st.jobs.find((j) => j.jobId === 'bash-bg1');
    expect(job).toMatchObject({ owner: goalId, hostId: 'bg1', candidate: 'c1' });
    const mut = st.mutations.find((m) => m.id === 'push-1');
    expect(mut).toMatchObject({ head: 'abc1234', candidate: 'c1', by: { session: 's1', generation: lease.generation } });
    // the three producers stay distinct records, and a later candidate change marks them stale without rewriting their provenance
    await setCandidate(A(c, { id: 'c2', version: '1.0.0' }));
    const st2 = plan(c);
    expect(st2.evidence.find((e) => e.kind === 'review')).toMatchObject({ stale: true, by: { session: 's1', generation: lease.generation } });
    expect(st2.jobs.find((j) => j.jobId === 'bash-bg1')).toMatchObject({ stale: true, owner: goalId, hostId: 'bg1' });
    expect(st2.mutations.find((m) => m.id === 'push-1')).toMatchObject({ head: 'abc1234', candidate: 'c1' });
  });

  it('[b25-274-jobs] a result that changes a trusted job owner or executed scope fails only that job: other valid jobs and unbound evidence stay usable, and a retry is a new attempt', async () => {
    const c = await setup('codex');
    await setPlan(A(c, { objective: 'o', milestones: [{ id: 'M1', title: 'impl' }] }));
    await setCandidate(A(c, { id: 'c1', version: '1.0.0' }));
    for (const [id, key, scope] of [['ja', 'a', 'tests/a'], ['jb', 'b', 'tests/b'], ['jc', 'c', 'tests/c']]) {
      expect((await startJob(A(c, { jobId: id, kind: 'verify', key, scope, owner: 'goal-1' }))).ok).toBe(true);
    }
    expect(await endJob(A(c, { jobId: 'ja', outcome: 'success', owner: 'goal-1', scope: 'tests/a' }))).toMatchObject({ ok: true });
    expect(await endJob(A(c, { jobId: 'jb', outcome: 'success', owner: 'goal-2' }))).toMatchObject({ outcome: 'failure', ownerMismatch: { requested: 'goal-1', executed: 'goal-2' } });
    expect(await endJob(A(c, { jobId: 'jc', outcome: 'success', scope: 'tests/other' }))).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/c', executed: 'tests/other' } });
    await startJob(A(c, { jobId: 'ju', kind: 'note', candidate: '' })); // not bound to a candidate
    await endJob(A(c, { jobId: 'ju', outcome: 'success' }));
    await addEvidence(A(c, { kind: 'note', ref: 'unbound-note', candidate: null }));
    expect((await startJob(A(c, { jobId: 'jb2', kind: 'verify', key: 'b', scope: 'tests/b', owner: 'goal-1' })))).toMatchObject({ ok: true, attempt: 2 });
    // a material input (the candidate) changes: bound state goes stale, valid unbound state and the other job outcomes stay usable
    await setCandidate(A(c, { id: 'c2', version: '1.0.0' }));
    const by = Object.fromEntries(plan(c).jobs.map((j) => [j.jobId, j]));
    expect(by.ja).toMatchObject({ status: 'success', stale: true });
    expect(by.jb.status).toBe('failure');
    expect(by.jc.status).toBe('failure');
    expect(by.ju).toMatchObject({ status: 'success', stale: false });
    expect(plan(c).evidence.find((e) => e.ref === 'unbound-note').stale).toBe(false);
  });

  it('[b25-251-unaffected] file-bound proof of unaffected work stays valid when the checkout moves, a later master requirement is admitted and controller ownership changes hands', async () => {
    const c = await setup('s1');
    git(c, 'init', '-q'); git(c, 'config', 'user.email', 'b25@example.invalid'); git(c, 'config', 'user.name', 'b25');
    fs.writeFileSync(path.join(c.projectRoot, '.gitignore'), '.ukit\n');
    fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'a1\n');
    fs.writeFileSync(path.join(c.projectRoot, 'src/b.js'), 'b1\n');
    git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
    const qa = await addReq(c, 'Implement module a.', ['src/a.js']);
    const qb = await addReq(c, 'Implement module b.', ['src/b.js']);
    await setPlan(A(c, { objective: 'o', milestones: [{ id: 'M1', title: 'impl' }] }));
    const first = await acquireController(A(c, { sessionKey: 's1' }));
    await addEvidence(A(c, { kind: 'test', ref: 'vitest#a-plan', candidate: null, sessionKey: 's1' }));
    expect(await prove(c, qa.ac.id, { ref: 'vitest#a', files: ['src/a.js'] })).toBe(true);
    expect(await prove(c, qb.ac.id, { ref: 'vitest#b', files: ['src/b.js'] })).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    const headBefore = git(c, 'rev-parse', 'HEAD');
    // authorized checkout moves: a commit on an unrelated file changes HEAD, the verified files are unchanged
    fs.writeFileSync(path.join(c.projectRoot, 'notes.md'), 'unrelated\n');
    git(c, 'add', 'notes.md'); git(c, 'commit', '-qm', 'unrelated');
    expect(git(c, 'rev-parse', 'HEAD')).not.toBe(headBefore);
    // admitted master changes: a late requirement is added; the earlier requirements keep their proof
    const qc = await addReq(c, 'Implement module c.', ['src/c.js']);
    // ownership changes hands: s1 releases, s2 takes over with a new fencing generation
    expect((await releaseController(A(c, { sessionKey: 's1' }))).ok).toBe(true);
    const second = await acquireController(A(c, { sessionKey: 's2' }));
    expect(second).toMatchObject({ ok: true, tookOver: true });
    expect(second.generation).toBe(first.generation + 1);
    const rep = await check(c);
    expect(rep.stale || []).toEqual([]);
    expect(rep.audit.find((x) => x.id === qa.rq.id).outcome).toBe('satisfied');
    expect(rep.audit.find((x) => x.id === qb.rq.id).outcome).toBe('satisfied');
    expect(rep.audit.find((x) => x.id === qc.rq.id).outcome).not.toBe('satisfied'); // only the new requirement is open
    const kept = plan(c).evidence.find((e) => e.ref === 'vitest#a-plan');
    expect(kept).toMatchObject({ stale: false, by: { session: 's1', generation: first.generation } }); // the previous owner's proof keeps its producer
  });
});
