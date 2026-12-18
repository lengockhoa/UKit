// V5-14 grants, guards and plan reconciliation: receipts reconcile against intents, the exact authorization channel,
// command ownership, controller attribution, bounded recovery, timestamps and behaviour after a cold resume.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, recordDecision, setPlanBlocker, clearPlanBlocker, startJob, endJob,
  intendMutation, confirmMutation, readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile, jobRecovery,
  _planFoldFile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(cleanRoots);
const GATES = ['release-verify', 'review', 'release-grant'];
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c, now) => readPlan(c.projectRoot, c.missionId, now ? { now } : undefined);
async function shipPlan() {
  const c = await setup('w45');
  await setPlan({ ...P(c), objective: 'ship 4.0.0', milestones: [{ id: 'impl', title: 'implement' }, { id: 'publish', title: 'publish' }], releaseGates: GATES });
  await setCandidate({ ...P(c), id: 'cand-a', version: '4.0.0' });
  return c;
}
async function gatesMet(c, cand = 'cand-a') {
  await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv', candidate: cand });
  await addEvidence({ ...P(c), kind: 'review', ref: 'rev', candidate: cand });
}

describe('V5-14 receipts reconcile against intent and requested scope', () => {
  // V5-14 #330
  it('a receipt without a recorded intent is refused and a conflicting receipt never overwrites the settled one', async () => {
    const c = await shipPlan();
    expect(await confirmMutation({ ...P(c), id: 'pub', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    expect(st(c).mutations).toEqual([]);
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@4.0.0' });
    expect(nextStep(st(c)).kind).toBe('reconcile-mutation');
    expect((await confirmMutation({ ...P(c), id: 'pub', outcome: 'success', ref: 'npm view 4.0.0' })).ok).toBe(true);
    expect(await confirmMutation({ ...P(c), id: 'pub', outcome: 'success' })).toEqual({ ok: true, duplicate: true });
    expect(await confirmMutation({ ...P(c), id: 'pub', outcome: 'absent' })).toEqual({ ok: false, reason: 'already-success' });
    expect(st(c).mutations[0]).toMatchObject({ id: 'pub', status: 'success', ref: 'npm view 4.0.0', target: 'pkg@4.0.0' });
  });

  // V5-14 #353
  it('a candidate change is reported by reconcile and makes evidence of the old candidate stale', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await grantRelease({ ...P(c), version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' }).decision).toBe('eligible');
    const r = reconcile(st(c), { candidate: 'cand-b' });
    expect(r.mismatches[0]).toMatch(/candidate changed \(cand-a -> cand-b\)/);
    await setCandidate({ ...P(c), id: 'cand-b', version: '4.0.0' });
    expect(st(c).evidence.every((e) => e.stale)).toBe(true);
    expect(publishDecision(st(c), { version: '4.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review', 'release-grant'] });
  });

  // V5-14 #399
  it('a version already served without a plan record is reconciled to never republish', async () => {
    const c = await shipPlan();
    const r = reconcile(st(c), { version: '4.0.0', registryVersion: '4.0.0' });
    expect(r.mismatches).toContain('registry already serves 4.0.0 but the plan has no release record');
    expect(r.actions.join(' ')).toMatch(/never republish/);
    expect(publishDecision(st(c), { version: '4.0.0', registryVersion: '4.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
  });

  // V5-14 #376
  it('a replayed job result that disagrees with the recorded outcome is kept as provenance and not applied', async () => {
    const c = await shipPlan();
    await startJob({ ...P(c), jobId: 'j1', kind: 'review', blocks: 'publish' });
    await endJob({ ...P(c), jobId: 'j1', outcome: 'success', ref: 'r1' });
    const replay = await endJob({ ...P(c), jobId: 'j1', outcome: 'failure', ref: 'late' });
    expect(replay).toMatchObject({ ok: true, duplicate: true, conflict: { recorded: 'success', received: 'failure', ref: 'late' } });
    const j = st(c).jobs.find((x) => x.jobId === 'j1');
    expect(j.status).toBe('success');
    expect(j.conflicts).toHaveLength(1);
  });
});

describe('V5-14 authorization channel and effect ownership', () => {
  // V5-14 #122
  it('a grant for another action on the same version does not authorize publish', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await grantRelease({ ...P(c), action: 'tag', version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(c), { version: '4.0.0' })).toEqual(['release-grant: granted for tag@4.0.0, not publish@4.0.0']);
    await grantRelease({ ...P(c), action: 'publish', version: '4.0.0' });
    expect(publishDecision(st(c), { version: '4.0.0' }).decision).toBe('eligible');
  });

  // V5-14 #134
  it('the command guard tells git effects from publish effects and only publish needs release gates', async () => {
    const c = await shipPlan();
    const s = st(c);
    expect(guardCommand('git -C repo commit -m x', { st: s })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git tag v4.0.0', { st: s })).toEqual({ allowed: true, kind: 'git' });
    for (const cmd of ['npm publish', 'yarn publish', 'pnpm --filter x publish']) {
      expect(guardCommand(cmd, { st: s })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate' });
    }
    expect(guardCommand('npm view pkg version', { st: s })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git status', { st: s })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git commit -m x', { st: s, stop: true })).toEqual({ allowed: false, kind: 'git', reason: 'owner-stop' });
  });

  // V5-14 #151 #212
  it('evidence carries its producing session and generation and a displaced controller cannot write', async () => {
    const c = await shipPlan();
    await acquireController({ ...P(c), sessionKey: 'A', now: Date.now(), ttlMs: 60_000 });
    await addEvidence({ ...P(c), kind: 'review', ref: 'rev-A', sessionKey: 'A', candidate: 'cand-a' });
    expect(st(c).evidence.find((e) => e.ref === 'rev-A').by).toEqual({ session: 'A', generation: 1 });
    const fenced = await addEvidence({ ...P(c), kind: 'review', ref: 'rev-B', sessionKey: 'B', candidate: 'cand-a' });
    expect(fenced).toMatchObject({ ok: false, controllerHeld: true });
    expect(st(c).evidence.some((e) => e.ref === 'rev-B')).toBe(false);
  });
});

describe('V5-14 recovery, waiting and resume', () => {
  // V5-14 #148
  it('a failing job follows retry, then reassign, then escalate', async () => {
    const c = await shipPlan();
    const seen = [];
    for (let i = 1; i <= 3; i += 1) {
      await startJob({ ...P(c), jobId: `t${i}`, kind: 'verify' });
      await endJob({ ...P(c), jobId: `t${i}`, outcome: 'failure' });
      const n = nextStep(st(c));
      expect(n.kind).toBe('recover-job');
      seen.push(n.strategy);
    }
    expect(seen).toEqual(['retry', 'reassign', 'escalate']);
    expect(jobRecovery(st(c), { kind: 'verify', candidate: 'cand-a' })).toBe('escalate');
  });

  // V5-14 #209
  it('a job past its deadline is reconciled against its host id before any retry is allowed', async () => {
    const c = await shipPlan();
    const t0 = Date.now();
    await startJob({ ...P(c), jobId: 'long', kind: 'suite', hostId: 'bash-7', deadlineMs: 1000, now: t0 });
    const n = nextStep(st(c, t0 + 5000));
    expect(n).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'long', hostId: 'bash-7', status: 'timeout' } });
    expect(await startJob({ ...P(c), jobId: 'long2', kind: 'suite', now: t0 + 5000 })).toEqual({ ok: false, reason: 'unreconciled-timeout' });
  });

  // V5-14 #179 #367
  it('a permission wait names its prerequisite and time, and clearing it resumes the same milestone', async () => {
    const c = await shipPlan();
    const before = Date.now();
    await setPlanBlocker({ ...P(c), id: 'grant', cause: 'publish grant missing', prerequisite: 'owner grants publish@4.0.0' });
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers[0]).toMatchObject({ id: 'grant', prerequisite: 'owner grants publish@4.0.0' });
    expect(n.blockers[0].ts).toBeGreaterThanOrEqual(before);
    await clearPlanBlocker({ ...P(c), id: 'grant' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'impl' });
    await startJob({ ...P(c), jobId: 'v1', kind: 'verify' });
    await endJob({ ...P(c), jobId: 'v1', outcome: 'success', ref: 'vitest 12 passed' });
    const j = st(c).jobs.find((x) => x.jobId === 'v1');
    expect(j).toMatchObject({ status: 'success', ref: 'vitest 12 passed' });
    expect(j.endedAt).toBeGreaterThanOrEqual(j.startedAt);
  });

  // V5-14 #163
  it('a plan revision keeps the candidate and the pending unreceipted operation', async () => {
    const c = await shipPlan();
    await intendMutation({ ...P(c), id: 'tag', action: 'git tag v4.0.0', target: 'v4.0.0' });
    await setPlan({ ...P(c), objective: 'ship 4.0.0 (revised)', milestones: [{ id: 'impl', title: 'implement' }] });
    const s = st(c);
    expect(s.revision).toBe(2);
    expect(s.candidate.id).toBe('cand-a');
    expect(nextStep(s)).toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'tag', action: 'git tag v4.0.0' }] });
  });

  // V5-14 #252
  it('decisions and gate verdicts are identical after a cold rebuild of the stored plan fold', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    await recordDecision({ ...P(c), id: 'D1', decision: 'keep yarn', scope: 'tooling' });
    const warm = st(c);
    fs.rmSync(_planFoldFile(c.projectRoot, c.missionId), { force: true });
    const cold = st(c);
    expect(cold.decisions).toEqual(warm.decisions);
    expect(publishDecision(cold, { version: '4.0.0' })).toEqual(publishDecision(warm, { version: '4.0.0' }));
    expect(publishDecision(cold, { version: '4.0.0' }).missing).toEqual(['release-grant']);
  });

  // V5-14 #239
  it('an older or corrupt stored fold snapshot is not trusted and the plan is rebuilt from events', async () => {
    const c = await shipPlan();
    await gatesMet(c);
    st(c);
    const file = _planFoldFile(c.projectRoot, c.missionId);
    const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...snap, v: 1, state: { ...snap.state, objective: 'FORGED', milestones: [] } }));
    const s = st(c);
    expect(s.objective).toBe('ship 4.0.0');
    expect(s.milestones.map((m) => m.id)).toEqual(['impl', 'publish']);
  });
});
