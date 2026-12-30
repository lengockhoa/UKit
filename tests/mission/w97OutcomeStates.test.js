// @test-size medium
// Wave 9 (N=7) V5-10: outcome states, replay uncertainty and the publish hand-off through the ordinary installed
// `ukit mission plan` / `ukit mission guard` entries (the Codex path, no hooks). Running, failed, timed-out, blocked,
// uncertain and complete stay distinct in the stored task state and in the next step the next caller receives.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { startJob, recordRelease, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

async function cli(c, ...argv) {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const exit = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), exit };
}
const json = async (c) => JSON.parse((await cli(c, 'plan', 'json')).out);
async function planned(c, milestones = [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'ship' }]) {
  fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'Ship the exporter', milestones }));
  expect((await cli(c, 'plan', 'set', 'plan.json')).out).toContain('[UKit] mission plan: set.');
  expect((await cli(c, 'plan', 'candidate', 'cand-1', '1.0.0')).exit).toBe(0);
}

describe('active, failed, waiting, blocked and verified stay distinct', () => {
  // V5-10 #453
  // V5-10 #281
  it('running, failed, blocked and complete each give their own job status and their own next step', async () => {
    const c = await setup('s1');
    await planned(c);
    expect((await cli(c, 'plan', 'job', 'start', 'j1', 'test', '--blocks', 'M2')).out).toContain('[UKit] mission plan: job j1 started (attempt 1).');
    let st = await json(c);
    expect(st.jobs[0].status).toBe('running');
    expect(st.nextStep).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'j1', blocks: 'M2' }], ready: { milestone: 'M1' } });
    expect((await cli(c, 'plan', 'job', 'end', 'j1', 'failure', 'exit 1')).out).toContain('job j1 failure.');
    st = await json(c);
    expect(st.jobs[0].status).toBe('failure');
    expect(st.nextStep).toEqual({ kind: 'recover-job', job: { jobId: 'j1', kind: 'test', key: '', status: 'failure' }, strategy: 'retry' });
    expect((await cli(c, 'plan', 'job', 'start', 'j2', 'test')).out).toContain('job j2 started (attempt 2).');
    await cli(c, 'plan', 'job', 'end', 'j2', 'success', 'exit 0');
    await cli(c, 'plan', 'blocker', 'set', 'b1', 'registry down', 'npm ping ok');
    st = await json(c);
    expect(st.nextStep.kind).toBe('blocked');
    expect(st.nextStep.blockers).toMatchObject([{ id: 'b1', cause: 'registry down', prerequisite: 'npm ping ok' }]);
    await cli(c, 'plan', 'blocker', 'clear', 'b1');
    expect((await json(c)).nextStep).toMatchObject({ kind: 'milestone', milestone: 'M1' });
    await cli(c, 'plan', 'milestone', 'M1', 'done');
    await cli(c, 'plan', 'milestone', 'M2', 'done');
    st = await json(c);
    expect([st.complete, st.nextStep.kind, st.jobs.map((j) => j.status)]).toEqual([true, 'complete', ['failure', 'success']]);
  });

  it('ending an ended job again names the stored outcome, never the replayed one', async () => {
    const c = await setup('s1');
    await planned(c);
    await cli(c, 'plan', 'job', 'start', 'j1', 'test');
    expect((await cli(c, 'plan', 'job', 'end', 'j1', 'success')).out).toContain('job j1 success.');
    const late = await cli(c, 'plan', 'job', 'end', 'j1', 'failure');
    expect(late.out).toContain('job j1 already ended as success; the later "failure" result was kept as a conflict, not applied.');
    expect(late.out).not.toContain('job j1 failure.');
    expect((await cli(c, 'plan', 'job', 'end', 'j1', 'success')).out).toContain('job j1 already ended as success.');
    expect((await json(c)).jobs[0]).toMatchObject({ status: 'success', conflicts: [{ recorded: 'success', received: 'failure' }] });
  });

  // V5-10 #453
  it('a job whose deadline passed without a result is a timeout to reconcile by host id, never a success or a plain failure', async () => {
    const c = await setup('s1');
    await planned(c);
    await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'j1', kind: 'review', hostId: 'task-77', deadlineMs: 1000, now: Date.now() - 60000 });
    const st = await json(c);
    expect(st.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(st.nextStep).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'review', key: '', status: 'timeout', hostId: 'task-77' } });
    expect((await cli(c, 'plan', 'job', 'start', 'j2', 'review')).out).toContain('plan job j2 start failed (unreconciled-timeout).');
  });

  // V5-10 #229
  // V5-10 #376
  it('a success reported for another candidate or another scope is recorded as a failure naming both, and recovery applies', async () => {
    const c = await setup('s1');
    await planned(c);
    await cli(c, 'plan', 'job', 'start', 'j1', 'test', '--scope', 'tests/unit');
    const a = await cli(c, 'plan', 'job', 'end', 'j1', 'success', 'all green', '--candidate', 'cand-0');
    expect(a.out).toContain('job j1 recorded as failure: result ran on candidate "cand-0", not the job candidate "cand-1"');
    await cli(c, 'plan', 'job', 'start', 'j2', 'test', '--scope', 'tests/unit');
    const b = await cli(c, 'plan', 'job', 'end', 'j2', 'success', 'all green', '--scope', 'tests/unit/a.test.js');
    expect(b.out).toContain('job j2 recorded as failure: executed scope "tests/unit/a.test.js" is not the requested "tests/unit"');
    const st = await json(c);
    expect(st.jobs.map((j) => [j.status, j.candidateMismatch || j.scopeMismatch])).toEqual([
      ['failure', { requested: 'cand-1', executed: 'cand-0' }],
      ['failure', { requested: 'tests/unit', executed: 'tests/unit/a.test.js' }],
    ]);
    expect(st.nextStep).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
  });
});

describe('replay uncertainty on the installed path', () => {
  // V5-10 #95
  // V5-10 #290
  // V5-10 #383
  it('an unanswered publish stays an explicit uncertain state with the exact check, and only a receipt settles it', async () => {
    const c = await setup('s1');
    await planned(c);
    expect((await cli(c, 'plan', 'intent', 'pub-1', 'npm publish', 'registry@1.0.0')).out).toContain('[UKit] mission plan: intent pub-1 recorded.');
    expect((await json(c)).nextStep).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0' }] });
    const rec = await cli(c, 'plan', 'reconcile');
    expect(rec.out).toContain('[UKit] mission plan mismatch: mutation pub-1 (npm publish) has an intent but no receipt -> check registry@1.0.0 for npm publish; run ukit mission plan receipt pub-1 success|absent');
    const again = await cli(c, 'plan', 'intent', 'pub-1', 'npm publish', 'registry@1.0.0');
    expect(again).toMatchObject({ exit: 1 });
    expect(again.out).toContain('plan intent pub-1 recorded failed (unreconciled-intent).');
    expect((await cli(c, 'plan', 'receipt', 'pub-1', 'absent', 'npm view: E404')).out).toContain('receipt pub-1 absent.');
    expect((await cli(c, 'plan', 'intent', 'pub-1', 'npm publish', 'registry@1.0.0')).exit).toBe(0);
    await cli(c, 'plan', 'receipt', 'pub-1', 'success', 'npm view 1.0.0');
    expect((await json(c)).mutations[0]).toMatchObject({ status: 'success', attempt: 2, ref: 'npm view 1.0.0' });
    expect((await cli(c, 'plan', 'intent', 'pub-1', 'npm publish')).out).toContain('failed (already-done)');
    expect((await cli(c, 'plan', 'reconcile')).out).toContain('reconciled, no mismatch.');
  });

  // V5-10 #95
  it('a job the host can no longer observe is reported as such by reconcile, with the action that settles it', async () => {
    const c = await setup('s1');
    await planned(c);
    await cli(c, 'plan', 'job', 'start', 'j1', 'test', '--host-id', 'bg-9');
    expect((await cli(c, 'plan', 'reconcile', '--live-jobs', 'bg-9')).out).toContain('reconciled, no mismatch.');
    expect((await cli(c, 'plan', 'reconcile', '--live-jobs', 'bg-1')).out).toContain('mismatch: job j1 (test) recorded running but not live in this host -> ukit mission plan job end j1 failure (suspended) or read its output');
  });
});

describe('artifact verification, publish and consumer hand-off', () => {
  // V5-10 #192
  // V5-10 #200
  it('the publish decision names each unresolved dependency, and the guard refuses the publish until all are met', async () => {
    const c = await setup('s1');
    await planned(c);
    expect((await cli(c, 'plan', 'reconcile', '--version', '1.0.0')).out).toContain('[UKit] mission plan publish: not-eligible');
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g).toMatchObject({ exit: 1 });
    expect(g.out).toContain('REFUSED - release gate unmet (not-eligible; missing: release-verify, review). Do not publish.');
    await cli(c, 'plan', 'evidence', 'release-verify', 'yarn release:verify PASS');
    expect((await cli(c, 'guard', 'npm', 'publish')).out).toContain('(not-eligible; missing: review)');
    await cli(c, 'plan', 'evidence', 'review', 'APPROVED', '--fail');
    expect((await cli(c, 'guard', 'npm', 'publish')).out).toContain('(not-eligible; missing: review)');
    await cli(c, 'plan', 'evidence', 'review', 'APPROVED');
    const ok = await cli(c, 'guard', 'npm', 'publish');
    expect(ok).toMatchObject({ exit: 0 });
    expect(ok.out).toContain('allowed (publish command; no STOP, gates met)');
    expect((await cli(c, 'plan', 'reconcile', '--version', '1.0.0')).out).toContain('publish: eligible');
  });

  // V5-10 #200
  // V5-10 #195
  it('a release without post-publish proof hands the next caller published-unverified, and only the verify ref makes it final', async () => {
    const c = await setup('s1');
    await planned(c);
    const reg = await cli(c, 'plan', 'reconcile', '--version', '1.0.0', '--registry-version', '1.0.0');
    expect(reg.out).toContain('mismatch: registry already serves 1.0.0 but the plan has no release record -> ukit mission plan release 1.0.0 --verified-ref <post-publish evidence> after post-publish verification; never republish');
    expect(reg.out).toContain('publish: published-unverified');
    expect((await cli(c, 'plan', 'release', '1.0.0', 'latest', 'abc1234')).out).toContain('release 1.0.0 recorded.');
    expect((await cli(c, 'plan', 'show')).out).toContain('last release 1.0.0@latest abc1234 (post-publish UNVERIFIED)');
    expect((await cli(c, 'plan', 'release', '1.0.0', 'latest', '--verified-ref', 'verify-release --post-publish PASS')).out).toContain('release 1.0.0 recorded.');
    expect((await cli(c, 'plan', 'reconcile', '--version', '1.0.0')).out).toContain('publish: already-published');
    expect((await json(c)).releases).toMatchObject([{ version: '1.0.0', tag: 'latest', gitHead: 'abc1234', candidate: 'cand-1', verifiedRef: 'verify-release --post-publish PASS' }]);
  });

  // V5-10 #183
  // V5-10 #194
  it('integrity, version and channel belong to one publish record; another channel of the same version is its own record', async () => {
    const c = await setup('s1');
    await planned(c);
    const A = { projectRoot: c.projectRoot, missionId: c.missionId };
    await recordRelease({ ...A, version: '1.0.0', tag: 'next', integrity: 'sha512-AAA', gitHead: 'abc' });
    await recordRelease({ ...A, version: '1.0.0', tag: 'latest', integrity: 'sha512-BBB', gitHead: 'abc', verifiedRef: 'npm view latest' });
    expect(await recordRelease({ ...A, version: '1.0.0', tag: 'next', integrity: 'sha512-AAA' })).toEqual({ ok: true, duplicate: true });
    const rels = readPlan(c.projectRoot, c.missionId).releases;
    expect(rels.map((r) => [r.version, r.tag, r.integrity, Boolean(r.verifiedRef)])).toEqual([['1.0.0', 'next', 'sha512-AAA', false], ['1.0.0', 'latest', 'sha512-BBB', true]]);
  });

  // V5-10 #383
  it('under owner STOP the guard refuses a publish even when every gate is met', async () => {
    const c = await setup('s1');
    await planned(c);
    for (const [k, r] of [['release-verify', 'PASS'], ['review', 'APPROVED']]) await cli(c, 'plan', 'evidence', k, r);
    expect((await cli(c, 'guard', 'npm', 'publish')).exit).toBe(0);
    await cli(c, 'capture', 'STOP. Do not publish anything.');
    const g = await cli(c, 'guard', 'npm', 'publish');
    expect(g).toMatchObject({ exit: 1 });
    expect(g.out).toContain('REFUSED - owner STOP is in effect');
  });
});

describe('a refused plan command says what it accepts', () => {
  it('names the allowed values and never claims a refused job started', async () => {
    const c = await setup('s1');
    await planned(c);
    expect((await cli(c, 'plan', 'milestone', 'M1', 'bogus')).out).toContain('pending, in_progress, partial, done, unknown, blocked');
    expect((await cli(c, 'plan', 'job', 'start', 'j1', 'test')).exit).toBe(0);
    const again = await cli(c, 'plan', 'job', 'start', 'j1', 'test');
    expect(again.exit).toBe(1);
    expect(again.out).toContain('plan job j1 start failed (duplicate-job-id).');
    expect((await cli(c, 'plan', 'job', 'end', 'j1', 'passed')).out).toContain('success, failure, timeout, cancelled');
  });
});
