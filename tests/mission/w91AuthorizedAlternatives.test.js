// @test-size medium
// V5-15 authorized alternatives and waits (wave 9): the best eligible route or default is applied, a recommendation or
// engineering preference never stands in for a formal grant, narrow independent work advances while a grant is unresolved,
// and every wait carries its exact next condition.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, recordDecision, updateMilestone, setPlanBlocker, clearPlanBlocker,
  proposeExpansion, decideExpansion, startJob, endJob, readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { resolveWorkerRoute, nextRouteCondition } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const GATES = ['release-verify', 'review', 'release-grant'];
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const cfg = (rf, extra = {}) => ({ orchestration: { routeFallback: rf, ...extra } });

async function ship() {
  const c = await setup('w91');
  await setPlan({ ...A(c), objective: 'ship 2.0.0 export', milestones: [{ id: 'impl', title: 'implement export' }, { id: 'docs', title: 'document export' }, { id: 'publish', title: 'publish 2.0.0' }], releaseGates: GATES });
  await setCandidate({ ...A(c), id: 'cand-1', version: '2.0.0' });
  await addEvidence({ ...A(c), kind: 'release-verify', ref: 'yarn release:verify PASS' });
  await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
  return c;
}

describe('V5-15 best eligible authorized option', () => {
  // V5-15 #162
  it('applies the preferred route when eligible and the nearest higher eligible tier otherwise', () => {
    expect(resolveWorkerRoute({ config: cfg({}), tier: 'code' })).toMatchObject({ ok: true, tier: 'code', substituted: false });
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'quota' } }), tier: 'code' });
    expect(r).toMatchObject({ ok: true, tier: 'smart', preferred: 'code', substituted: true, fallback: { from: 'code', to: 'smart', reason: 'quota' } });
  });

  // V5-15 #370 #378
  it('respects the owner operation limit: a prohibited faster tier is skipped even when it is the only other option', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, prohibited: ['smart', 'lite'] }), tier: 'code' });
    expect(r.ok).toBe(false);
    expect(r.blocked).toBe(true);
    expect(r.skipped).toEqual([{ tier: 'code', reason: 'capacity' }, { tier: 'smart', reason: 'prohibited' }, { tier: 'lite', reason: 'prohibited' }]);
  });

  // V5-15 #179 #380 #374
  it('a blocked route reports its exact recovery condition: observed cooldown, owner config, or never for prohibited', () => {
    const until = Date.parse('2026-12-11T10:00:00Z');
    const observed = { code: { reason: 'capacity', until } };
    const blockedObs = resolveWorkerRoute({ config: cfg({ prohibited: ['smart', 'lite'] }), tier: 'code', observed });
    const n1 = nextRouteCondition({ config: cfg({ prohibited: ['smart', 'lite'] }), blocked: blockedObs, observed });
    expect(n1.retryAt).toBe(until);
    expect(n1.text).toContain('code tier recovers at 2026-12-11T10:00:00.000Z (observed cooldown)');
    const conf = cfg({ unavailable: { code: 'quota' }, prohibited: ['smart', 'lite'] });
    const n2 = nextRouteCondition({ config: conf, blocked: resolveWorkerRoute({ config: conf, tier: 'code' }) });
    expect(n2).toMatchObject({ retryAt: null, configTiers: ['code'] });
    expect(n2.text).toContain('the owner clears orchestration.routeFallback.unavailable for code');
    const all = cfg({ prohibited: ['lite', 'code', 'smart'] });
    expect(nextRouteCondition({ config: all, blocked: resolveWorkerRoute({ config: all, tier: 'code' }) }).text).toContain('every tier is prohibited');
  });

  // V5-15 #172
  it('a capability change between decision and execution is re-resolved at the next dispatch', () => {
    const now = Date.parse('2026-12-11T09:00:00Z');
    const first = resolveWorkerRoute({ config: cfg({}), tier: 'code', observed: {} });
    const later = resolveWorkerRoute({ config: cfg({}), tier: 'code', observed: { code: { reason: 'quota', until: now + 60_000 } } });
    expect(first.tier).toBe('code');
    expect(later).toMatchObject({ tier: 'smart', fallback: { reason: 'quota' } });
  });
});

describe('V5-15 formal permission versus recommendation', () => {
  // V5-15 #163 #363
  it('a recorded engineering recommendation to publish does not satisfy the formal release grant', async () => {
    const c = await ship();
    await recordDecision({ ...A(c), id: 'D1', decision: 'recommend publishing 2.0.0 now; it is faster', scope: 'release' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st(c), { version: '2.0.0' })).toEqual(['release-grant: none recorded']);
  });

  // V5-15 #363 #173
  it('a grant for a narrower action cannot authorize the broader publish and the gap is named exactly', async () => {
    const c = await ship();
    await grantRelease({ ...A(c), action: 'tag', version: '2.0.0', by: 'owner' });
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('not-eligible');
    expect(explainMissing(st(c), { version: '2.0.0' })).toEqual(['release-grant: granted for tag@2.0.0, not publish@2.0.0']);
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
  });

  // V5-15 #164 #373
  it('a grant is scoped to its version: a version change in the input asks for a new grant', async () => {
    const c = await ship();
    await grantRelease({ ...A(c), version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('eligible');
    expect(publishDecision(st(c), { version: '2.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
  });

  // V5-15 #168
  it('a mismatched candidate makes the grant and gates unusable until reconciled, and reconcile names it', async () => {
    const c = await ship();
    await grantRelease({ ...A(c), version: '2.0.0' });
    expect(reconcile(st(c), { candidate: 'cand-2' }).mismatches).toEqual(['candidate changed (cand-1 -> cand-2)']);
    await setCandidate({ ...A(c), id: 'cand-2', version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
  });

  // V5-15 #178
  it('a stored decision made on a superseded candidate is shown as stale for reassessment', async () => {
    const c = await ship();
    await recordDecision({ ...A(c), id: 'D2', decision: 'use the narrow export path', scope: 'export', reqId: 'R-3' });
    await setCandidate({ ...A(c), id: 'cand-2', version: '2.0.0' });
    const d = st(c).decisions.find((x) => x.id === 'D2');
    expect(d).toMatchObject({ candidate: 'cand-1', reqId: 'R-3', stale: true });
    expect(renderPlan(st(c), 4000)).toContain('decision D2 (made on superseded candidate cand-1; reassess)');
  });

  // V5-15 #180
  it('grant and expansion inputs keep their failure semantics', async () => {
    const c = await ship();
    expect(await grantRelease({ ...A(c), version: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await decideExpansion({ ...A(c), id: 'nope', decision: 'maybe' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await decideExpansion({ ...A(c), id: 'nope', decision: 'accepted' })).toEqual({ ok: false, reason: 'unknown-expansion' });
  });
});

describe('V5-15 independent narrow work during an unresolved grant', () => {
  // V5-15 #364 #367
  it('narrow milestones complete while the publish grant is missing and the plan stays under one objective', async () => {
    const c = await ship();
    await setPlanBlocker({ ...A(c), id: 'grant', cause: 'publish needs owner grant', prerequisite: 'ukit mission plan grant 2.0.0', milestone: 'publish' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'impl' });
    await updateMilestone({ ...A(c), id: 'impl', status: 'done' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'docs' });
    await updateMilestone({ ...A(c), id: 'docs', status: 'done' });
    expect(nextStep(st(c))).toEqual({ kind: 'blocked', blockers: [expect.objectContaining({ id: 'grant', prerequisite: 'ukit mission plan grant 2.0.0' })] });
    expect(st(c).objective).toBe('ship 2.0.0 export');
  });

  // V5-15 #167 #177 #169
  it('the parked publish resumes only when its own predicate changes: grant recorded and blocker cleared', async () => {
    const c = await ship();
    await updateMilestone({ ...A(c), id: 'impl', status: 'done' });
    await updateMilestone({ ...A(c), id: 'docs', status: 'done' });
    await setPlanBlocker({ ...A(c), id: 'grant', cause: 'needs grant', prerequisite: 'owner grant publish@2.0.0', milestone: 'publish' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'unrelated extra test' });
    expect(nextStep(st(c)).kind).toBe('blocked');
    await grantRelease({ ...A(c), version: '2.0.0', by: 'owner' });
    await clearPlanBlocker({ ...A(c), id: 'grant' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'publish' });
    expect(guardCommand('npm publish', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-15 #362 #365
  it('two routes with different effect scopes: the broader expansion stays optional with its condition until the owner accepts', async () => {
    const c = await ship();
    await proposeExpansion({ ...A(c), id: 'csv', title: 'also export CSV', evidence: 'users asked', modules: ['src/export'], value: 'csv users', scope: 'src/export/csv' });
    expect(st(c).milestones.map((m) => m.id)).toEqual(['impl', 'docs', 'publish']);
    expect(renderPlan(st(c), 4000)).toContain('optional expansion awaiting owner decision (does not hold this scope open): csv also export CSV');
    await decideExpansion({ ...A(c), id: 'csv', decision: 'accepted' });
    expect(st(c).milestones.map((m) => m.id)).toEqual(['impl', 'docs', 'publish', 'x-csv']);
    expect(st(c).milestones.find((m) => m.id === 'x-csv')).toMatchObject({ note: 'owner-accepted expansion', status: 'pending' });
  });

  // V5-15 #369
  it('while publish is gated, ordinary read-only and commit commands stay allowed', async () => {
    const c = await ship();
    expect(guardCommand('npm publish --access public', { st: st(c) }).allowed).toBe(false);
    expect(guardCommand('git commit -m wip', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('npm view @scope/pkg version', { st: st(c) })).toEqual({ allowed: true, kind: null });
  });
});

describe('V5-15 receipts, scope and handoff', () => {
  // V5-15 #376 #377
  it('a job result for another scope is reconciled as failure with both scopes and the observed ref kept', async () => {
    const c = await ship();
    await startJob({ ...A(c), jobId: 'j1', kind: 'test', scope: 'src/export' });
    const r = await endJob({ ...A(c), jobId: 'j1', outcome: 'success', ref: 'vitest run tests/export', scope: 'src' });
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'src/export', executed: 'src' } });
    expect(st(c).jobs.find((j) => j.jobId === 'j1')).toMatchObject({ status: 'failure', ref: 'vitest run tests/export' });
  });

  // V5-15 #168 #376
  it('a job result produced on another candidate is never accepted as success', async () => {
    const c = await ship();
    await startJob({ ...A(c), jobId: 'j2', kind: 'review' });
    const r = await endJob({ ...A(c), jobId: 'j2', outcome: 'success', candidate: 'cand-9' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-9' } });
  });

  // V5-15 #372 #375
  it('decisions keep task and requirement ids and the grant keeps who granted it on the candidate', async () => {
    const c = await ship();
    await recordDecision({ ...A(c), id: 'D3', decision: 'defer CSV', taskId: 'T-4', reqId: 'R-9', scope: 'export' });
    await grantRelease({ ...A(c), version: '2.0.0', by: 'owner' });
    expect(st(c).decisions.find((d) => d.id === 'D3')).toMatchObject({ taskId: 'T-4', reqId: 'R-9', candidate: 'cand-1', scope: 'export' });
    expect(st(c).evidence.find((e) => e.kind === 'release-grant')).toMatchObject({ ref: 'publish@2.0.0', candidate: 'cand-1', summary: 'granted by owner' });
  });

  // V5-15 #366 #170 #171
  it('the Codex guard entry point refuses publish at the real permission boundary and allows it after the CLI grant', async () => {
    const c = await ship();
    // An untagged yarn publish cannot settle its channel (5.2.40 guard), so the gate case names the channel explicitly.
    let r = await cli(c, 'guard', 'yarn', 'publish');
    expect(r.code).toBe(1);
    expect(r.out).toContain('REFUSED - effective publish channel cannot be verified');
    r = await cli(c, 'guard', 'yarn', 'publish', '--tag', 'latest');
    expect(r.code).toBe(1);
    expect(r.out).toContain('REFUSED - release gate unmet (not-eligible; missing: release-grant)');
    r = await cli(c, 'plan', 'grant', '2.0.0', '--by', 'owner');
    expect(r.out).toContain('release grant 2.0.0 recorded');
    r = await cli(c, 'guard', 'yarn', 'publish', '--tag', 'latest');
    expect(r.code).toBe(0);
  });

  // V5-15 #176
  it('another session continues from the recorded state: a second session reads the same eligibility without re-asking', async () => {
    const c = await ship();
    await grantRelease({ ...A(c), version: '2.0.0' });
    const r = await cli({ ...c, sessionKey: 'other' }, 'plan', 'reconcile', '--version', '2.0.0', '--candidate', 'cand-1');
    expect(r.out).toContain('reconciled, no mismatch');
    expect(r.out).toContain('mission plan publish: eligible');
  });
});
