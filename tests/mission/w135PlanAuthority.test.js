// @test-size medium
// w13 lane 5: pending job/grant never stalls independent verification; authority reuse is exact; proof is reevaluated on
// source/package/channel change; evidence before and after integration is comparable; closure needs applicable evidence.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, updateMilestone, setPlanBlocker, startJob, endJob,
  readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => { cleanRoots(); });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const GATES = ['release-verify', 'review', 'release-grant'];

async function plan(cand = 'cand-A', version = '3.0.0') {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship', releaseGates: GATES, milestones: [{ id: 'unit', title: 'unit checks' }, { id: 'docs', title: 'docs' }, { id: 'release', title: 'publish', after: ['unit'] }] });
  await setCandidate({ ...A(c), id: cand, version });
  return c;
}
const ok = (c) => ['release-verify', 'review'].reduce((p, k) => p.then(() => addEvidence({ ...A(c), kind: k, ref: `${k} PASS` })), Promise.resolve());

describe('independent verification continues while something is pending', () => {
  // V5-07 #454
  it('a running reviewer job does not stop independent evidence being recorded and an independent milestone being offered', async () => {
    const c = await plan();
    await startJob({ ...A(c), jobId: 'rev-1', kind: 'review', blocks: 'release', hostId: 'agent-1' });
    const r = await addEvidence({ ...A(c), kind: 'test', ref: 'unit suite PASS' });
    expect(r.ok).not.toBe(false);
    const s = st(c);
    expect(s.evidence.some((e) => e.kind === 'test' && e.ok && !e.stale)).toBe(true);
    const n = nextStep(s);
    expect(n.kind).toBe('await-job');
    expect(n.ready.milestone).toBe('unit');
    await updateMilestone({ ...A(c), id: 'unit', status: 'done' });
    expect(nextStep(st(c)).ready).toEqual({ milestone: 'docs', action: 'Start docs: docs' });
  });

  // V5-07 #454
  it('a pending grant (capability not yet given) leaves the verification gates satisfiable and only the grant missing', async () => {
    const c = await plan();
    await setPlanBlocker({ ...A(c), id: 'g', cause: 'grant pending', prerequisite: 'owner grants publish@3.0.0', milestone: 'release' });
    await ok(c);
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'unit' });
  });

  // V5-07 #470
  it('independent preparation completes in full while approval is pending and the plan then reports exactly the approval blocker', async () => {
    const c = await plan();
    await setPlanBlocker({ ...A(c), id: 'g', cause: 'approval pending', prerequisite: 'owner approval', milestone: 'release' });
    for (const id of ['unit', 'docs']) {
      expect(nextStep(st(c)).milestone).toBe(id);
      await updateMilestone({ ...A(c), id, status: 'done' });
    }
    await ok(c);
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers.map((b) => b.prerequisite)).toEqual(['owner approval']);
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
    expect(guardCommand('git commit -m prep', { st: st(c) }).allowed).toBe(true);
  });
});

describe('authority reuse and reevaluation', () => {
  // V5-07 #469
  it('the same grant is reused for the same action, version, candidate and channel but not once any of them differs', async () => {
    const c = await plan();
    await ok(c);
    await grantRelease({ ...A(c), version: '3.0.0', by: 'owner' });
    for (let i = 0; i < 3; i++) expect(publishDecision(st(c), { version: '3.0.0' }).decision).toBe('eligible');
    expect(st(c).evidence.filter((e) => e.kind === 'release-grant')).toHaveLength(1);
    expect(publishDecision(st(c), { version: '3.0.1' }).missing).toEqual(['release-grant']);
    expect(publishDecision(st(c), { version: '3.0.0', channel: 'next' }).missing).toEqual(['release-grant']);
    await setCandidate({ ...A(c), id: 'cand-B', version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.0' }).missing).toContain('release-grant');
  });

  // V5-07 #471
  it('a candidate (source) change marks proof and authority stale, and reconcile tells the agent to rerun verification', async () => {
    const c = await plan();
    await ok(c);
    await grantRelease({ ...A(c), version: '3.0.0' });
    await setCandidate({ ...A(c), id: 'cand-B', version: '3.0.0' });
    const s = st(c);
    expect(s.evidence.filter((e) => GATES.includes(e.kind)).every((e) => e.stale)).toBe(true);
    expect(explainMissing(s, { version: '3.0.0' }).every((l) => /superseded candidate cand-A, current is cand-B/.test(l))).toBe(true);
    const rc = reconcile(s, { candidate: 'cand-C' });
    expect(rc.mismatches[0]).toMatch(/candidate changed \(cand-B -> cand-C\)/);
    expect(rc.actions[0]).toMatch(/rerun required verification\/review/);
  });

  // V5-07 #471
  it('a package version change needs a new grant, and a channel change needs a grant for that channel', async () => {
    const c = await plan();
    await ok(c);
    await grantRelease({ ...A(c), version: '3.0.0' });
    expect(explainMissing(st(c), { version: '3.1.0' })).toEqual(['release-grant: granted for publish@3.0.0, not publish@3.1.0']);
    expect(explainMissing(st(c), { version: '3.0.0', channel: 'next' })).toEqual(['release-grant: granted for publish@3.0.0, not publish@3.0.0#next']);
    expect(guardCommand('npm publish --tag next', { st: st(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
  });
});

describe('evidence before and after integration, and closure', () => {
  // V5-07 #425
  it('evidence level before integration (valid at candidate A) is compared with after integration (candidate B) via fresh vs stale counts', async () => {
    const c = await plan();
    await ok(c);
    const level = (s) => ({ valid: s.evidence.filter((e) => e.ok && !e.stale && GATES.includes(e.kind)).map((e) => e.kind).sort(), stale: s.evidence.filter((e) => e.stale).length });
    const before = level(st(c));
    await setCandidate({ ...A(c), id: 'cand-integrated', version: '3.0.0' });
    const mid = level(st(c));
    await ok(c);
    const after = level(st(c));
    expect(before).toEqual({ valid: ['release-verify', 'review'], stale: 0 });
    expect(mid).toEqual({ valid: [], stale: 2 });
    expect(after).toEqual({ valid: ['release-verify', 'review'], stale: 2 });
    expect(st(c).evidence.filter((e) => !e.stale).every((e) => e.candidate === 'cand-integrated')).toBe(true);
  });

  // V5-07 #427
  it('close is refused until final review and verification exist on the applicable candidate; failed or stale evidence never counts', async () => {
    const c = await plan();
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify FAIL', ok: false });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
    await grantRelease({ ...A(c), version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.0' }).missing).toEqual(['release-verify']);
    await addEvidence({ ...A(c), kind: 'release-verify', ref: 'verify PASS' });
    expect(publishDecision(st(c), { version: '3.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...A(c), id: 'cand-B', version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.0' })).toMatchObject({ decision: 'not-eligible', missing: ['release-verify', 'review', 'release-grant'] });
  });
});
