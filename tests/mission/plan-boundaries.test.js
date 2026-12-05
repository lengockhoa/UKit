// Mission plan: execution-boundary contracts (host job ids, mutation receipts, release verification, Stop gate lane).
import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, recordRelease, intendMutation, confirmMutation,
  recordDecision, readPlan, nextStep, publishDecision, reconcile, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { evaluateMissionGate } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(cleanRoots);
const RELEASE = { decision: null, terminalOutcome: 'COMPLETE_AND_STOP', policies: [] };
const gate = (c) => evaluateMissionGate({ merged: RELEASE, projectRoot: c.projectRoot, payload: { session_id: c.sessionKey } });
async function planned(ctx, extra = {}) {
  await setPlan({ ...ctx, objective: 'parent objective', milestones: [{ id: 'A', title: 'first' }, { id: 'B', title: 'second' }], ...extra });
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
}

describe('mission plan: execution boundaries', () => {
  it('a deadline is not proof the worker stopped: reconcile the host id before retry, then apply the late result once', async () => {
    const ctx = await setup();
    await planned(ctx);
    const t0 = 1_000_000;
    await startJob({ ...ctx, jobId: 'rev-1', kind: 'review', hostId: 'agent-abc', blocks: 'publish 1.0.0', deadlineMs: 1000, now: t0 });
    const st = readPlan(ctx.projectRoot, ctx.missionId, { now: t0 + 5000 });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { hostId: 'agent-abc' } });
    expect((await startJob({ ...ctx, jobId: 'rev-2', kind: 'review', now: t0 + 5000 })).reason).toBe('unreconciled-timeout');
    expect(reconcile(st, { liveJobIds: ['agent-abc'] }).mismatches).toEqual([]);
    await endJob({ ...ctx, jobId: 'rev-1', outcome: 'success', ref: 'receipt.json' }); // late result
    await endJob({ ...ctx, jobId: 'rev-1', outcome: 'failure' }); // duplicate notification ignored
    expect(readPlan(ctx.projectRoot, ctx.missionId).jobs[0].status).toBe('success');
  });

  it('independent jobs of one kind+candidate run side by side under distinct keys; attempts survive re-reads', async () => {
    const ctx = await setup();
    await planned(ctx);
    expect((await startJob({ ...ctx, jobId: 'b1', kind: 'build', key: 'darwin-arm64' })).ok).toBe(true);
    expect((await startJob({ ...ctx, jobId: 'b2', kind: 'build', key: 'linux-x64' })).ok).toBe(true);
    expect((await startJob({ ...ctx, jobId: 'b3', kind: 'build', key: 'linux-x64' })).reason).toBe('already-running');
    await endJob({ ...ctx, jobId: 'b2', outcome: 'failure' });
    expect((await startJob({ ...ctx, jobId: 'b4', kind: 'build', key: 'linux-x64' })).attempt).toBe(2);
  });

  it('a mutation with intent but no receipt is UNKNOWN: reconcile, never replay; a succeeded one is refused', async () => {
    const ctx = await setup();
    await planned(ctx);
    expect((await intendMutation({ ...ctx, id: 'publish-1.0.0', action: 'npm publish', target: 'npm:pkg@1.0.0' })).ok).toBe(true);
    let st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st).kind).toBe('reconcile-mutation');
    expect(reconcile(st, {}).actions.join(' ')).toMatch(/never replay/);
    expect((await intendMutation({ ...ctx, id: 'publish-1.0.0', action: 'npm publish' })).reason).toBe('unreconciled-intent');
    await confirmMutation({ ...ctx, id: 'publish-1.0.0', outcome: 'success', ref: 'npm view' });
    expect((await intendMutation({ ...ctx, id: 'publish-1.0.0', action: 'npm publish' })).reason).toBe('already-done');
    await feed(ctx, 'STOP', { ownerStop: true });
    expect((await intendMutation({ ...ctx, id: 'tag', action: 'git tag' })).reason).toBe('owner-stop');
    st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st).kind).toBe('stopped');
  });

  it('registry presence is not artifact verification; a verified release record never republishes', async () => {
    const ctx = await setup();
    await planned(ctx, { releaseGates: ['release-verify', 'review-receipt'] });
    await addEvidence({ ...ctx, kind: 'release-verify', ref: 'verify.json' });
    await addEvidence({ ...ctx, kind: 'review', ref: 'advisor-note' }); // advisor opinion: wrong kind
    expect(publishDecision(readPlan(ctx.projectRoot, ctx.missionId), { version: '1.0.0' }).missing).toEqual(['review-receipt']);
    expect(publishDecision(readPlan(ctx.projectRoot, ctx.missionId), { version: '1.0.0', registryVersion: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...ctx, version: '1.0.0', gitHead: 'abc' });
    expect(publishDecision(readPlan(ctx.projectRoot, ctx.missionId), { version: '1.0.0' }).decision).toBe('published-unverified');
    await recordRelease({ ...ctx, version: '1.0.0', verifiedRef: 'post-publish.json' });
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(st.releases).toHaveLength(1);
    expect(st.releases[0]).toMatchObject({ gitHead: 'abc', verifiedRef: 'post-publish.json' });
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('already-published');
    expect(renderPlan(st)).toMatch(/post-publish verified\) — intermediate/);
  });

  it('scoped decisions, including rejected experiments, are part of the derived view', async () => {
    const ctx = await setup();
    await planned(ctx);
    await recordDecision({ ...ctx, id: 'rust-skip-gate', decision: 'not shipped: ~3.5 ms (~5%) margin', scope: 'skip-gate op, darwin-arm64 only', rejected: true });
    expect(renderPlan(readPlan(ctx.projectRoot, ctx.missionId))).toMatch(/rust-skip-gate \(rejected\).*scope: skip-gate op/);
  });

  it('Stop gate: a plan continues automatically, waits on a running job, then suspends honestly when stuck', async () => {
    const ctx = await setup();
    await planned(ctx);
    let out = await gate(ctx);
    expect(out.decision).toBe('block');
    expect(out.reason).toMatch(/next \(milestone\): Start A/);
    await startJob({ ...ctx, jobId: 'rev', kind: 'review', hostId: 'h-1' });
    out = await gate(ctx);
    expect(out.decision).toBeNull();
    expect(out.waitingOn).toBe('h-1');
    await endJob({ ...ctx, jobId: 'rev', outcome: 'success' });
    await gate(ctx); await gate(ctx); // same unresolved state twice
    out = await gate(ctx);
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/SUSPENDED/);
    expect(renderPlan(readPlan(ctx.projectRoot, ctx.missionId))).toMatch(/SUSPENDED: .*nothing is running/);
  });

  it('Stop gate: a job past its deadline is never reported as stopped; reconcile sees HEAD moved after an unreceipted commit', async () => {
    const ctx = await setup();
    await planned(ctx);
    await startJob({ ...ctx, jobId: 'rev', kind: 'review', hostId: 'h-9', deadlineMs: 1000, now: Date.now() - 10_000 });
    await gate(ctx); await gate(ctx);
    const out = await gate(ctx);
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/SUSPENDED \(persisted\).*worker state is UNKNOWN \(host id h-9\)/);
    expect(out.systemMessage).not.toMatch(/nothing is running/);
    expect(renderPlan(readPlan(ctx.projectRoot, ctx.missionId))).toMatch(/may still be alive/);
    await intendMutation({ ...ctx, id: 'commit', action: 'git commit', head: 'aaaa1111' });
    const r = reconcile(readPlan(ctx.projectRoot, ctx.missionId), { head: 'bbbb2222' });
    expect(r.mismatches.join(' ')).toMatch(/HEAD moved .* it probably happened/);
  });

  it('Stop gate: a failed suspend write is reported, never claimed as saved', async () => {
    const ctx = await setup();
    await planned(ctx);
    await gate(ctx); await gate(ctx);
    const fs = await import('node:fs');
    const path = await import('node:path');
    const ev = path.join(ctx.projectRoot, '.ukit', 'storage', 'mission', ctx.missionId, 'events.jsonl');
    fs.chmodSync(path.dirname(ev), 0o500); fs.chmodSync(ev, 0o400);
    try {
      const out = await gate(ctx);
      expect(out.systemMessage).toMatch(/could NOT be persisted|SUSPENDED \(persisted\)/);
      if (/persisted\)/.test(out.systemMessage)) expect(readPlan(ctx.projectRoot, ctx.missionId).suspended).toBeTruthy();
    } finally { fs.chmodSync(path.dirname(ev), 0o700); fs.chmodSync(ev, 0o600); }
  });

  it('Stop gate: no plan and no requirement stays silent (small tasks pay nothing)', async () => {
    const ctx = await setup();
    expect((await gate(ctx)).decision).toBeNull();
  });
});
