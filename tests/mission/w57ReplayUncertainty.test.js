// V5-10 wave-5: replay and uncertainty / operation effect reconciliation and no false completion. An intended side
// effect without a receipt stays uncertain (never complete, never replayed), active/failed/timed-out/cancelled/verified
// job results stay distinguishable, an interrupted background check is reconciled before any retry, and the state
// survives the resume path and the ordinary `ukit mission plan` entry.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, startJob, endJob, intendMutation, confirmMutation, readPlan, nextStep, renderPlan, reconcile, suspend, updateMilestone, _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const cli = async (c, argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const HEAD1 = 'a'.repeat(40);
const HEAD2 = 'b'.repeat(40);

async function planned(c, milestones = [{ id: 'M1', title: 'ship' }]) {
  await setPlan(A(c, { objective: 'Ship the exporter', milestones }));
  await setCandidate(A(c, { id: 'cand-1', version: '1.0.0' }));
}

describe('an effect without an authoritative receipt stays open', () => {
  // V5-10 #292 #296
  it('an intended publish stays unknown, is never complete and names the exact reconcile prerequisite', async () => {
    const c = await setup('s1');
    await planned(c);
    await updateMilestone(A(c, { id: 'M1', status: 'done' }));
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('complete');
    expect((await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0', head: HEAD1 }))).ok).toBe(true);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations.find((m) => m.id === 'pub-1').status).toBe('unknown');
    expect(nextStep(st)).toEqual({ kind: 'reconcile-mutation', mutations: [{ id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0' }] });
    expect(renderPlan(st, 4000)).toContain('next (reconcile-mutation): reconcile pub-1 (npm publish) against the real target; never replay');
    // once the real target is observed, the receipt closes it
    await confirmMutation(A(c, { id: 'pub-1', outcome: 'success', ref: 'npm view 1.0.0' }));
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('complete');
  });

  // V5-10 #292
  it('a second intent for an unreconciled effect is refused, so the effect is never replayed blindly', async () => {
    const c = await setup('s1');
    await planned(c);
    await intendMutation(A(c, { id: 'tag-1', action: 'git tag v1.0.0', head: HEAD1 }));
    expect(await intendMutation(A(c, { id: 'tag-1', action: 'git tag v1.0.0', head: HEAD1 }))).toEqual({ ok: false, reason: 'unreconciled-intent' });
    await confirmMutation(A(c, { id: 'tag-1', outcome: 'success' }));
    expect(await intendMutation(A(c, { id: 'tag-1', action: 'git tag v1.0.0', head: HEAD1 }))).toEqual({ ok: false, reason: 'already-done' });
    expect(readPlan(c.projectRoot, c.missionId).mutations.filter((m) => m.id === 'tag-1')).toHaveLength(1);
  });

  // V5-10 #295
  it('scoped failure injection: a receipt without intent is refused, a failed effect may be retried, a conflicting receipt is refused', async () => {
    const c = await setup('s1');
    await planned(c);
    expect(await confirmMutation(A(c, { id: 'ghost', outcome: 'success' }))).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(readPlan(c.projectRoot, c.missionId).mutations.some((m) => m.id === 'ghost')).toBe(false);
    await intendMutation(A(c, { id: 'commit-1', action: 'git commit' }));
    await confirmMutation(A(c, { id: 'commit-1', outcome: 'failure', ref: 'hook rejected' }));
    expect(await confirmMutation(A(c, { id: 'commit-1', outcome: 'success' }))).toEqual({ ok: false, reason: 'already-failure' });
    expect((await intendMutation(A(c, { id: 'commit-1', action: 'git commit' }))).ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === 'commit-1').status).toBe('unknown');
  });
});

describe('active, failed, uncertain and verified results stay distinguishable', () => {
  // V5-10 #281 #291
  it('running, success, failure, timeout and cancelled jobs keep distinct statuses, and a candidate change marks them stale', async () => {
    const c = await setup('s1');
    await planned(c);
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'j-run', kind: 'lint', now: t0 }));
    await startJob(A(c, { jobId: 'j-ok', kind: 'unit', now: t0 }));
    await startJob(A(c, { jobId: 'j-fail', kind: 'e2e', now: t0 }));
    await startJob(A(c, { jobId: 'j-late', kind: 'pack', now: t0, deadlineMs: 1000 }));
    await startJob(A(c, { jobId: 'j-stop', kind: 'docs', now: t0 }));
    await endJob(A(c, { jobId: 'j-ok', outcome: 'success', ref: 'unit.log' }));
    await endJob(A(c, { jobId: 'j-fail', outcome: 'failure', ref: 'e2e.log' }));
    await endJob(A(c, { jobId: 'j-stop', outcome: 'cancelled', reported: 'success' }));
    const st = readPlan(c.projectRoot, c.missionId, { now: t0 + 5000 });
    const by = Object.fromEntries(st.jobs.map((j) => [j.jobId, [j.status, j.derived || '', j.reported || '']]));
    expect(by).toEqual({ 'j-run': ['running', '', ''], 'j-ok': ['success', '', ''], 'j-fail': ['failure', '', ''], 'j-late': ['timeout', 'deadline-passed', ''], 'j-stop': ['cancelled', '', 'success'] });
    expect(st.jobs.every((j) => j.stale === false)).toBe(true);
    // a material input change (new candidate) re-evaluates every result as stale; the statuses themselves are kept
    await setCandidate(A(c, { id: 'cand-2', version: '1.0.1' }));
    const after = readPlan(c.projectRoot, c.missionId, { now: t0 + 5000 });
    expect(after.jobs.every((j) => j.stale === true)).toBe(true);
    expect(after.jobs.find((j) => j.jobId === 'j-ok').status).toBe('success');
    expect(nextStep(after).kind).toBe('milestone');
  });

  // V5-10 #297
  it('a conflicting replayed result for one job is kept as provenance and leaves an unrelated verified job usable', async () => {
    const c = await setup('s1');
    await planned(c);
    await startJob(A(c, { jobId: 'j-unit', kind: 'unit' }));
    await startJob(A(c, { jobId: 'j-pack', kind: 'pack' }));
    await endJob(A(c, { jobId: 'j-unit', outcome: 'success', ref: 'unit.log' }));
    await endJob(A(c, { jobId: 'j-pack', outcome: 'failure', ref: 'pack.log' }));
    const replay = await endJob(A(c, { jobId: 'j-pack', outcome: 'success', ref: 'late.log' }));
    expect(replay).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'failure', received: 'success', ref: 'late.log' } });
    const st = readPlan(c.projectRoot, c.missionId);
    const pack = st.jobs.find((j) => j.jobId === 'j-pack');
    expect(pack.status).toBe('failure');
    expect(pack.conflicts).toEqual([expect.objectContaining({ recorded: 'failure', received: 'success' })]);
    expect(st.jobs.find((j) => j.jobId === 'j-unit')).toMatchObject({ status: 'success', ref: 'unit.log', stale: false });
    expect(st.jobs.find((j) => j.jobId === 'j-unit').conflicts).toBeUndefined();
    // an identical replay is a no-op
    expect(await endJob(A(c, { jobId: 'j-unit', outcome: 'success', ref: 'unit.log' }))).toEqual({ ok: true, duplicate: true });
  });
});

describe('interruption during a background verified check', () => {
  // V5-10 #282
  it('an interrupt during a background check keeps it uncertain: suspended, awaited, then reconciled by host id before any retry', async () => {
    const c = await setup('s1');
    await planned(c);
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'verify-1', kind: 'release-verify', hostId: 'bash-42', now: t0, deadlineMs: 60_000, blocks: 'M1' }));
    await suspend(A(c, { reason: 'host interrupted' }));
    const st = readPlan(c.projectRoot, c.missionId, { now: t0 + 1000 });
    expect(renderPlan(st, 4000)).toContain('SUSPENDED: host interrupted — a recorded job may still be alive (reconcile its host id)');
    expect(nextStep(st)).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'verify-1', hostId: 'bash-42', blocks: 'M1' }] });
    // a new attempt of the same check is refused while one is running
    expect(await startJob(A(c, { jobId: 'verify-2', kind: 'release-verify', now: t0 + 1000 }))).toEqual({ ok: false, reason: 'already-running' });
    // past its deadline it is not a failure to retry: it is reconciled against the host first
    const late = readPlan(c.projectRoot, c.missionId, { now: t0 + 120_000 });
    expect(nextStep(late)).toEqual({ kind: 'reconcile-job', job: { jobId: 'verify-1', kind: 'release-verify', key: '', status: 'timeout', hostId: 'bash-42' } });
    expect(await startJob(A(c, { jobId: 'verify-2', kind: 'release-verify', now: t0 + 120_000 }))).toEqual({ ok: false, reason: 'unreconciled-timeout' });
    const rec = reconcile(late, { liveJobIds: [] });
    expect(rec.mismatches).toContain('job verify-1 (release-verify) recorded running but not live in this host');
  });

  // V5-10 #288
  it('a failed check records its actual error ref and the bounded recovery status instead of a pass', async () => {
    const c = await setup('s1');
    await planned(c);
    await startJob(A(c, { jobId: 'v1', kind: 'release-verify' }));
    await endJob(A(c, { jobId: 'v1', outcome: 'failure', ref: 'exit 1: pack-check missing dist/' }));
    let st = readPlan(c.projectRoot, c.missionId);
    expect(st.jobs[0]).toMatchObject({ status: 'failure', ref: 'exit 1: pack-check missing dist/' });
    expect(nextStep(st)).toEqual({ kind: 'recover-job', job: { jobId: 'v1', kind: 'release-verify', key: '', status: 'failure' }, strategy: 'retry' });
    expect(renderPlan(st, 4000)).toContain('- job v1 release-verify failure');
    const r2 = await startJob(A(c, { jobId: 'v2', kind: 'release-verify' }));
    expect(r2.attempt).toBe(2);
    await endJob(A(c, { jobId: 'v2', outcome: 'failure', ref: 'exit 1 again' }));
    st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
    expect(st.complete).toBe(false);
  });
});

describe('the uncertain state survives resume and is usable through the ordinary entry', () => {
  // V5-10 #298
  it('after the resume path (fold cache dropped) the unknown effect and the moved HEAD are still reported', async () => {
    const c = await setup('s1');
    await planned(c);
    await intendMutation(A(c, { id: 'pub-1', action: 'npm publish', target: 'registry@1.0.0', head: HEAD1 }));
    readPlan(c.projectRoot, c.missionId);
    const cache = _planFoldFile(c.projectRoot, c.missionId);
    expect(fs.existsSync(cache)).toBe(true);
    fs.rmSync(cache);
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.mutations.find((m) => m.id === 'pub-1')).toMatchObject({ status: 'unknown', head: HEAD1 });
    expect(nextStep(st).kind).toBe('reconcile-mutation');
    const rec = reconcile(st, { head: HEAD2 });
    expect(rec.mismatches[0]).toContain('mutation pub-1 (npm publish) has an intent but no receipt; HEAD moved since the intent (aaaaaaaa -> bbbbbbbb): it probably happened');
    expect(rec.actions[0]).toBe('check registry@1.0.0 for npm publish; run ukit mission plan receipt pub-1 success|absent — never replay blindly');
  });

  // V5-10 #293 #294
  it('the ukit mission plan entry records an intent, shows the reconcile step, and closes it only on a receipt', async () => {
    const c = await setup('s1');
    await planned(c);
    expect(await cli(c, ['plan', 'intent', 'pub-9', 'npm publish', 'registry@1.0.0'])).toContain('[UKit] mission plan: intent pub-9 recorded.');
    expect(await cli(c, ['plan', 'show'])).toContain('next (reconcile-mutation): reconcile pub-9 (npm publish) against the real target; never replay');
    expect(await cli(c, ['plan', 'reconcile'])).toContain('[UKit] mission plan mismatch: mutation pub-9 (npm publish) has an intent but no receipt');
    const again = await cli(c, ['plan', 'intent', 'pub-9', 'npm publish']);
    expect(again).toContain('plan intent pub-9 recorded failed (unreconciled-intent)');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    expect(await cli(c, ['plan', 'receipt', 'pub-9', 'absent', 'npm view: not found'])).toContain('receipt pub-9 absent');
    const json = JSON.parse(await cli(c, ['plan', 'json']));
    expect(json.mutations.find((m) => m.id === 'pub-9')).toMatchObject({ status: 'absent' });
    expect(json.nextStep.kind).toBe('milestone');
    expect(fs.existsSync(path.join(c.projectRoot, '.ukit'))).toBe(true);
  });
});
