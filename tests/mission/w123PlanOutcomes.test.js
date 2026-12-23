// @test-size medium
// V5-17 (wave 12, N=3): the mission plan and closure keep outcomes distinct, reconcile uncertain
// operations before repeating them, keep unaffected proof, and bind review/release authority to the
// exact candidate, version and channel. Real plan/graph events in temp mission dirs, no network.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  setPlan, updateMilestone, setCandidate, addEvidence, startJob, endJob, recordRelease, intendMutation, confirmMutation,
  grantRelease, setPlanBlocker, readPlan, nextStep, publishDecision, explainMissing, reconcile, renderPlan, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);

const plan = (c) => readPlan(c.projectRoot, c.missionId);
const ms = (...ids) => ids.map((id) => ({ id, title: `milestone ${id}` }));
async function planned(c, milestones = ms('A', 'B', 'C'), extra = {}) {
  expect((await setPlan({ ...c, objective: 'integrate the slice', milestones, ...extra })).ok).toBe(true);
  expect((await setCandidate({ ...c, id: 'cand-1', version: '1.0.0' })).ok).toBe(true);
}
async function addReq(c, text, paths = ['src/a']) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: r.prompt.text.slice(0, 40) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  await persistGraph(g, c);
  return { rq, t, ac };
}
async function verify(c, acId, ev) { const g = await loadGraph(c); const ok = g.recordEvidence(acId, ev); await persistGraph(g, c); return ok; }
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

describe('V5-17 task state keeps outcomes distinct', () => {
  // V5-17 #453
  it('task state tells active, blocked, invalidated and verified tasks apart and verified is reachable only through evidence', async () => {
    const c = await setup('codex');
    const a = await addReq(c, 'Build the exporter module.');
    const b = await addReq(c, 'Build the importer module.', ['src/b']);
    const d = await addReq(c, 'Build the reporter module.', ['src/d']);
    const e = await addReq(c, 'Build the mailer module.', ['src/e']);
    const g = await loadGraph(c);
    expect(g.setTaskStatus(a.t.id, 'in_progress')).toBe(true);
    expect(g.setTaskStatus(b.t.id, 'blocked')).toBe(true);
    expect(g.setTaskStatus(d.t.id, 'verified')).toBe(false); // verified cannot be asserted, only earned
    await persistGraph(g, c);
    expect(await verify(c, e.ac.id, { kind: 'test', ref: 'vitest#mailer' })).toBe(true);
    const g2 = await loadGraph(c);
    g2.invalidateByPaths(['src/e']);
    await persistGraph(g2, c);
    const st = (await loadGraph(c)).state.tasks;
    expect(st[a.t.id].status).toBe('in_progress');
    expect(st[b.t.id].status).toBe('blocked');
    expect(st[d.t.id].status).not.toBe('verified');
    expect(st[e.t.id].status).toBe('invalidated'); // was verified, then its files changed
    // verify one that is still current
    const f = await addReq(c, 'Build the pager module.', ['src/f']);
    expect(await verify(c, f.ac.id, { kind: 'test', ref: 'vitest#pager' })).toBe(true);
    expect((await loadGraph(c)).state.tasks[f.t.id].status).toBe('verified');
  });

  // V5-17 #453
  it('plan jobs and milestones report waiting, failed, blocked and verified as separate states with separate next steps', async () => {
    const c = await setup('codex');
    await planned(c, ms('A', 'B', 'C', 'D'));
    await updateMilestone({ ...c, id: 'A', status: 'in_progress' });
    await updateMilestone({ ...c, id: 'B', status: 'blocked' });
    await updateMilestone({ ...c, id: 'C', status: 'done' });
    const line = renderPlan(plan(c), 4000).split('\n').find((l) => l.startsWith('- A:'));
    expect(line).toBe('- A:in_progress B:blocked C:done D:pending');
    // waiting (job running) is a different next step than failed (job ended in failure)
    await startJob({ ...c, jobId: 'rev-1', kind: 'review', deadlineMs: 600000 });
    expect(nextStep(plan(c)).kind).toBe('await-job');
    expect(plan(c).jobs[0].status).toBe('running');
    await endJob({ ...c, jobId: 'rev-1', outcome: 'failure', ref: 'review failed' });
    expect(plan(c).jobs[0].status).toBe('failure');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', job: { jobId: 'rev-1', status: 'failure' } });
    // a recorded blocker is a third state
    await startJob({ ...c, jobId: 'rev-2', kind: 'review' });
    await endJob({ ...c, jobId: 'rev-2', outcome: 'success', ref: 'ok' });
    await setPlanBlocker({ ...c, id: 'grant', cause: 'publish grant pending', prerequisite: 'owner grants publish 1.0.0' });
    expect(nextStep(plan(c)).kind).toBe('blocked');
    expect(plan(c).jobs.map((j) => j.status)).toEqual(['failure', 'success']);
  });
});

describe('V5-17 uncertain operations and pending prerequisites', () => {
  // V5-17 #452
  it('an intent without a receipt is reconciled against the real target before the effect may repeat', async () => {
    const c = await setup('codex');
    await planned(c);
    expect((await intendMutation({ ...c, id: 'tag-1.0.0', action: 'git tag v1.0.0', target: 'repo tags' })).ok).toBe(true);
    // uncertain: the process died before the receipt. Repeating is refused, reconciliation is demanded.
    expect((await intendMutation({ ...c, id: 'tag-1.0.0', action: 'git tag v1.0.0' })).reason).toBe('unreconciled-intent');
    expect(nextStep(plan(c))).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1.0.0', action: 'git tag v1.0.0' }] });
    const rec = reconcile(plan(c), {});
    expect(rec.mismatches.join(' ')).toContain('has an intent but no receipt');
    expect(rec.actions.join(' ')).toContain('never replay blindly');
    // the destination was checked and the tag is absent: only now may the effect repeat
    expect((await confirmMutation({ ...c, id: 'tag-1.0.0', outcome: 'absent', ref: 'git tag -l: none' })).ok).toBe(true);
    expect(nextStep(plan(c)).kind).not.toBe('reconcile-mutation');
    expect((await intendMutation({ ...c, id: 'tag-1.0.0', action: 'git tag v1.0.0' })).ok).toBe(true);
  });

  // V5-17 #452
  it('a job past its deadline is reconciled with the host before it is started again', async () => {
    const c = await setup('codex');
    await planned(c);
    const t0 = 5_000_000;
    await startJob({ ...c, jobId: 'v-1', kind: 'verify', hostId: 'host-77', deadlineMs: 1000, now: t0 });
    const st = readPlan(c.projectRoot, c.missionId, { now: t0 + 9000 });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { hostId: 'host-77' } });
    expect((await startJob({ ...c, jobId: 'v-2', kind: 'verify', now: t0 + 9000 })).reason).toBe('unreconciled-timeout');
    expect(reconcile(st, { liveJobIds: [] }).mismatches.join(' ')).toContain('recorded running but not live in this host');
  });

  // V5-17 #454
  it('a pending job or grant does not stop independent verification from continuing', async () => {
    const c = await setup('codex');
    await planned(c, [{ id: 'A', title: 'independent checks' }, { id: 'B', title: 'publish', after: ['A'] }, { id: 'C', title: 'wait for reviewer' }]);
    // reviewer pending: C is waiting, A has no dependency on it and comes first -> keeps going
    await startJob({ ...c, jobId: 'rev', kind: 'review', blocks: 'C', deadlineMs: 600000 });
    const n = nextStep(plan(c));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toEqual({ milestone: 'A', action: 'Start A: independent checks' });
    // a pending grant parks only the milestone that needs it, not the whole plan
    await endJob({ ...c, jobId: 'rev', outcome: 'success', ref: 'ok' });
    await setPlanBlocker({ ...c, id: 'g1', cause: 'publish grant pending', prerequisite: 'owner grant publish@1.0.0', milestone: 'C' });
    const after = nextStep(plan(c));
    expect(after.kind).toBe('milestone');
    expect(after.milestone).toBe('A');
    // while a GLOBAL blocker (no milestone) stops everything
    await setPlanBlocker({ ...c, id: 'g2', cause: 'capability missing', prerequisite: 'install the host CLI' });
    expect(nextStep(plan(c)).kind).toBe('blocked');
  });

  // V5-17 #459
  // V5-17 #497
  it('a genuine blocker names its cause and the exact next safe resume condition in the closure report', async () => {
    const c = await setup('codex');
    await planned(c);
    await addReq(c, 'Ship the exporter.');
    await setPlanBlocker({ ...c, id: 'need-token', cause: 'registry token missing', prerequisite: 'owner exports NPM_TOKEN then reruns release verify' });
    await setPlanBlocker({ ...c, id: 'no-trigger', cause: 'reviewer unreachable' });
    const rep = await check(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.items).toContain('plan blocker need-token: registry token missing; resume when: owner exports NPM_TOKEN then reruns release verify');
    expect(rep.items).toContain('plan blocker no-trigger: reviewer unreachable; resume trigger not recorded');
    expect(rep.blockers.map((b) => b.id)).toEqual(['need-token', 'no-trigger']);
  });

  // V5-17 #319
  it('a missing or UNKNOWN observation stays visible as an open item and is never recorded as a pass', async () => {
    const c = await setup('codex');
    const q = await addReq(c, 'Prove retrieval relevance against the live index.');
    expect(await verify(c, q.ac.id, { kind: 'test', ref: 'UNKNOWN: live index not reachable' })).toBe(false);
    expect(await verify(c, q.ac.id, { kind: 'test', ref: 'unavailable' })).toBe(false);
    expect((await loadGraph(c)).state.acs[q.ac.id].status).not.toBe('verified');
    const rep = await check(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.items).toContain(`${q.rq.id}: no verified AC evidence; not observed yet: live index not reachable`);
    expect(rep.requirements.satisfied).toBe(0);
  });
});

describe('V5-17 proof reuse and invalidation', () => {
  // V5-17 #450
  it('proof for unaffected work stays valid when only another requirement files change', async () => {
    const c = await setup('codex');
    const fa = path.join(c.projectRoot, 'src', 'a.js');
    const fb = path.join(c.projectRoot, 'src', 'b.js');
    fs.mkdirSync(path.dirname(fa), { recursive: true });
    fs.writeFileSync(fa, 'a1'); fs.writeFileSync(fb, 'b1');
    const qa = await addReq(c, 'Implement module a.', ['src/a.js']);
    const qb = await addReq(c, 'Implement module b.', ['src/b.js']);
    expect(await verify(c, qa.ac.id, { kind: 'test', ref: 'vitest#a', files: ['src/a.js'] })).toBe(true);
    expect(await verify(c, qb.ac.id, { kind: 'test', ref: 'vitest#b', files: ['src/b.js'] })).toBe(true);
    expect((await check(c)).verdict).toBe('closable');
    fs.writeFileSync(fb, 'b2'); // only b changes
    const rep = await check(c);
    expect(rep.stale).toEqual([{ id: qb.rq.id, files: ['src/b.js'] }]);
    expect(rep.audit.find((x) => x.id === qa.rq.id).outcome).toBe('satisfied'); // a keeps its proof
    expect(rep.audit.find((x) => x.id === qb.rq.id).outcome).toBe('stale');
    // graph level: invalidating b's path leaves a's verified task alone
    const g = await loadGraph(c);
    expect(g.invalidateByPaths(['src/b.js'])).toEqual([qb.t.id]);
    expect(g.state.tasks[qa.t.id].status).toBe('verified');
  });

  // V5-17 #448
  it('a result from an earlier worker candidate or another scope is kept with both identities and never counts as success', async () => {
    const c = await setup('codex');
    await planned(c);
    await startJob({ ...c, jobId: 'w-1', kind: 'test', candidate: 'cand-1', scope: 'tests/unit' });
    const r = await endJob({ ...c, jobId: 'w-1', outcome: 'success', ref: 'vitest ok', candidate: 'cand-0-earlier-worker' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0-earlier-worker' } });
    expect(plan(c).jobs[0]).toMatchObject({ status: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0-earlier-worker' } });
    await startJob({ ...c, jobId: 'w-2', kind: 'review', candidate: 'cand-1', scope: 'src/a,src/b' });
    const s = await endJob({ ...c, jobId: 'w-2', outcome: 'success', ref: 'review ok', scope: 'src/a' });
    expect(s).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'src/a,src/b', executed: 'src/a' } });
    expect(plan(c).jobs[1].scopeMismatch).toEqual({ requested: 'src/a,src/b', executed: 'src/a' });
    expect(renderPlan(plan(c), 4000)).toContain('executed scope src/a != requested src/a,src/b');
  });

  // V5-17 #462
  it('a plan revision carries the current candidate, proof and release forward while related milestones are still open', async () => {
    const c = await setup('codex');
    await planned(c);
    await addEvidence({ ...c, kind: 'release-verify', ref: 'verify-ok' });
    await recordRelease({ ...c, version: '1.0.0', gitHead: 'abc1234def', verifiedRef: 'post-publish ok' });
    await updateMilestone({ ...c, id: 'A', status: 'done' });
    await setPlan({ ...c, objective: 'integrate the slice (revision)', milestones: ms('A', 'B', 'C', 'D') });
    const st = plan(c);
    expect(st.candidate.id).toBe('cand-1');
    expect(st.evidence.map((e) => e.kind)).toEqual(['release-verify']);
    expect(st.evidence[0].stale).toBe(false);
    expect(st.releases.map((r) => r.version)).toEqual(['1.0.0']);
    expect(st.complete).toBe(false);
    expect(renderPlan(st, 4000)).toContain('intermediate unless all milestones are done');
  });
});

describe('V5-17 release authority is bound to candidate, version and channel', () => {
  const gates = ['release-verify', 'review'];
  async function ready(c, version = '1.0.0') {
    await planned(c, ms('A'), { releaseGates: [...gates, 'release-grant'] });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'yarn release:verify PASS' });
    await addEvidence({ ...c, kind: 'review', ref: 'review receipt APPROVED' });
    expect((await grantRelease({ ...c, version, by: 'owner' })).ok).toBe(true);
  }

  // V5-17 #467
  it('review and release verification count only on the exact final candidate', async () => {
    const c = await setup('codex');
    await ready(c);
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setCandidate({ ...c, id: 'cand-2', version: '1.0.0' }); // the final candidate differs from the reviewed one
    const pd = publishDecision(plan(c), { version: '1.0.0' });
    expect(pd.decision).toBe('not-eligible');
    expect(pd.missing.sort()).toEqual(['release-grant', 'release-verify', 'review']);
    expect(explainMissing(plan(c), { version: '1.0.0' }).join('\n')).toContain('review: bound to superseded candidate cand-1, current is cand-2');
  });

  // V5-17 #469
  it('a valid grant is reused for the same action version and channel and refused for any other', async () => {
    const c = await setup('codex');
    await ready(c);
    const st = plan(c);
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('eligible'); // reused, no new grant needed
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('eligible'); // still valid on a second use
    expect(publishDecision(st, { version: '1.0.1' }).missing).toContain('release-grant');
    expect(publishDecision(st, { version: '1.0.0', channel: 'next' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st, { version: '1.0.0', channel: 'next' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.0#next']);
  });

  // V5-17 #471
  it('a changed source, package version or channel reopens proof and authority', async () => {
    const c = await setup('codex');
    await ready(c);
    // source changed: the candidate moves, reconcile says so and old proof is stale
    const rec = reconcile(plan(c), { candidate: 'cand-source-changed' });
    expect(rec.mismatches.join(' ')).toContain('candidate changed (cand-1 -> ');
    expect(rec.actions.join(' ')).toContain('rerun required verification/review');
    await setCandidate({ ...c, id: 'cand-source-changed', version: '1.0.0' });
    expect(plan(c).evidence.every((e) => e.stale)).toBe(true);
    expect(publishDecision(plan(c), { version: '1.0.0' }).missing.sort()).toEqual(['release-grant', 'release-verify', 'review']);
    // package changed: a grant for 1.0.0 does not authorize 1.0.1 even with proof re-recorded
    await addEvidence({ ...c, kind: 'release-verify', ref: 're-verified' });
    await addEvidence({ ...c, kind: 'review', ref: 're-reviewed' });
    await grantRelease({ ...c, version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    expect(publishDecision(plan(c), { version: '1.0.1' }).missing).toEqual(['release-grant']);
    // channel changed
    expect(publishDecision(plan(c), { version: '1.0.0', channel: 'beta' }).missing).toEqual(['release-grant']);
  });

  // V5-17 #470
  it('preparation and verification commands stay allowed while only the publish approval is missing', async () => {
    const c = await setup('codex');
    await planned(c, ms('A'), { releaseGates: [...gates, 'release-grant'] });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'PASS' });
    await addEvidence({ ...c, kind: 'review', ref: 'APPROVED' });
    const st = plan(c);
    const pd = publishDecision(st, { version: '1.0.0' });
    expect(pd.missing).toEqual(['release-grant']); // the single genuinely missing approval
    expect(guardCommand('git commit -m prepare', { st })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git tag v1.0.0', { st })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('yarn vitest run', { st })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-grant'] });
  });

  // V5-17 #472
  it('publish is allowed through the guard once every prerequisite is satisfied and refused again after the intent is spent', async () => {
    const c = await setup('codex');
    await ready(c);
    expect(guardCommand('npm publish', { st: plan(c) })).toEqual({ allowed: true, kind: 'publish' });
    expect((await intendMutation({ ...c, id: 'publish-1.0.0', action: 'npm publish', target: 'npm' })).ok).toBe(true);
    await confirmMutation({ ...c, id: 'publish-1.0.0', outcome: 'success', ref: 'npm view 1.0.0' });
    await recordRelease({ ...c, version: '1.0.0', verifiedRef: 'post-publish ok' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('already-published');
    expect((await intendMutation({ ...c, id: 'publish-1.0.0', action: 'npm publish' })).reason).toBe('already-done');
  });

  // V5-17 #466
  it('a publish receipt alone does not verify the artifact: registry proof and the recorded integrity are required', async () => {
    const c = await setup('codex');
    await planned(c);
    await addReq(c, 'Please publish the package to npm.');
    await intendMutation({ ...c, id: 'publish-1.0.0', action: 'npm publish' });
    await confirmMutation({ ...c, id: 'publish-1.0.0', outcome: 'success', ref: 'npm publish exit 0' });
    expect((await check(c)).release.code).toBe('release-registry-proof-missing');
    await recordRelease({ ...c, version: '1.0.0', integrity: 'sha512-abc', gitHead: 'abc1234def' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...c, version: '1.0.0', verifiedRef: 'verify-release --post-publish PASS' });
    const rel = plan(c).releases[0];
    expect(rel).toMatchObject({ integrity: 'sha512-abc', gitHead: 'abc1234def', verifiedRef: 'verify-release --post-publish PASS' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('already-published');
    expect((await check(c)).release).toBeUndefined();
  });

  // V5-17 #464
  it('the real Git commit and tag of the candidate are recorded as its source provenance', async () => {
    const c = await setup('codex');
    const git = (...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    git('init', '-q');
    git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't'); git('config', 'commit.gpgsign', 'false'); git('config', 'tag.gpgsign', 'false');
    fs.writeFileSync(path.join(c.projectRoot, 'f.txt'), 'x');
    git('add', 'f.txt'); git('commit', '-q', '-m', 'candidate');
    git('tag', 'v1.0.0');
    const head = git('rev-parse', 'HEAD');
    expect(candidateOf(c.projectRoot).head).toBe(head);
    await planned(c);
    const tags = git('tag', '--points-at', 'HEAD').split('\n');
    await recordRelease({ ...c, version: '1.0.0', gitHead: candidateOf(c.projectRoot).head, gitTags: tags });
    expect(plan(c).releases[0]).toMatchObject({ gitHead: head, gitTags: ['v1.0.0'] });
    expect(renderPlan(plan(c), 4000)).toContain(`last release 1.0.0@latest ${head.slice(0, 8)} [v1.0.0]`);
  });
});
