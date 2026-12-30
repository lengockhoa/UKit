// Wave 8 (N=6) V5-09: permission and effect scope (grants bound to action, version and candidate; advice is not a gate),
// true release blocker (publish stays open on a genuine prerequisite) and development-only applicability.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, grantRelease, recordRelease, intendMutation, confirmMutation, recordDecision,
  readPlan, nextStep, publishDecision, explainMissing, guardCommand, reconcile, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readActive, readEvents, appendEvent } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });

async function shipPlan(gates = ['release-verify', 'review', 'release-grant']) {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship export', milestones: [{ id: 'M1', title: 'impl' }], releaseGates: gates });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}
async function gated(c) {
  await addEvidence({ ...A(c), kind: 'release-verify', ref: 'yarn release:verify PASS' });
  await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
}
async function mission(text) {
  const c = await setup('s1');
  await say(c, text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}
async function verifyAll(c) {
  const g = await loadGraph(c);
  for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
  await persistGraph(g, c);
}

describe('permission and effect scope', () => {
  // V5-09 #166
  it('worker claims, advisor notes and provider recommendations are not gate evidence; only the gate kinds on the candidate count', async () => {
    const c = await shipPlan(['release-verify', 'review']);
    await startJob({ ...A(c), jobId: 'w', kind: 'release-verify' });
    await endJob({ ...A(c), jobId: 'w', outcome: 'success', ref: 'worker says verify passed' });
    await addEvidence({ ...A(c), kind: 'sol-advice', ref: 'Sol: looks good' });
    await recordDecision({ ...A(c), id: 'd1', decision: 'Unic Decision recommends publishing' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    await gated(c);
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
  });

  // V5-09 #177
  // V5-09 #394
  it('publish is ready exactly when every gate holds on the current candidate and the grant names publish at that version', async () => {
    const c = await shipPlan();
    await gated(c);
    await grantRelease({ ...A(c), version: '1.0.0', action: 'tag' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(guardCommand('npm publish', { st: plan(c) })).toEqual({ allowed: true, kind: 'publish' });
    await setCandidate({ ...A(c), id: 'c1b', version: '1.0.1' });
    expect(guardCommand('npm publish', { st: plan(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review', 'release-grant'] });
  });

  // V5-09 #179
  // V5-09 #169
  it('a grant for another version is explained with the exact recovery: what was granted and what is needed', async () => {
    const c = await shipPlan();
    await gated(c);
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(explainMissing(plan(c), { version: '1.0.1' })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
    expect(explainMissing(plan(c), { version: '1.0.0' })).toEqual([]);
    const c2 = await shipPlan();
    expect(explainMissing(plan(c2), { version: '1.0.0' })).toEqual(['release-verify: none recorded', 'review: none recorded', 'release-grant: none recorded']);
  });

  // V5-09 #180
  it('grant inputs keep their failure semantics: no version is invalid and a plan-less mission refuses a grant', async () => {
    const c = await shipPlan();
    expect(await grantRelease({ ...A(c) })).toEqual({ ok: false, reason: 'invalid' });
    const bare = await setup('s9');
    expect(await grantRelease({ projectRoot: bare.projectRoot, missionId: bare.missionId, version: '1.0.0' })).toEqual({ ok: false, reason: 'no-plan' });
    expect(readEvents(bare.projectRoot, bare.missionId).some((e) => e.kind === 'evidence.add')).toBe(false);
  });

  // V5-09 #170
  // V5-09 #171
  it('the Codex CLI path records the grant and the guard command applies the same gate before npm publish', async () => {
    const c = await shipPlan();
    await gated(c);
    let r = await cli(c, 'guard', 'npm', 'publish');
    expect(r.code).toBe(1);
    expect(r.out).toContain('REFUSED - release gate unmet (not-eligible; missing: release-grant)');
    r = await cli(c, 'plan', 'grant', '1.0.0', '--by', 'owner');
    expect(r.out).toContain('release grant 1.0.0 recorded');
    expect(plan(c).evidence.find((e) => e.kind === 'release-grant')).toMatchObject({ ref: 'publish@1.0.0', candidate: 'c1', summary: 'granted by owner' });
    r = await cli(c, 'guard', 'npm', 'publish');
    expect(r.code).toBe(0);
    expect(r.out).toContain('allowed (publish command; no STOP, gates met)');
  });

  // V5-09 #176
  it('another session continues from the exact recorded grant, gates and candidate without re-asking', async () => {
    const c = await shipPlan();
    await gated(c);
    await grantRelease({ ...A(c), version: '1.0.0', by: 'owner' });
    const other = { ...c, sessionKey: 's2' };
    const r = await cli(other, 'plan', 'reconcile', '--version', '1.0.0', '--candidate', 'c1');
    expect(r.out).toContain('reconciled, no mismatch');
    expect(r.out).toContain('mission plan publish: eligible');
  });

  // V5-09 #178
  it('an older plan without release gates uses the default gates and a later revision keeps the stored gates', async () => {
    const c = await setup('s1');
    await appendEvent(c.projectRoot, c.missionId, { kind: 'plan.set', data: { objective: 'legacy', milestones: [{ id: 'M1', title: 'x' }] } });
    await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
    expect(plan(c).releaseGates).toEqual(['release-verify', 'review']);
    await setPlan({ ...A(c), objective: 'v2', milestones: [{ id: 'M1', title: 'x' }], releaseGates: ['release-verify'] });
    await setPlan({ ...A(c), objective: 'v3', milestones: [{ id: 'M1', title: 'x' }] });
    expect(plan(c).releaseGates).toEqual(['release-verify']);
  });

  // V5-09 #197
  it('a second session cannot record a grant or evidence while another session holds the controller lease', async () => {
    const c = await shipPlan();
    expect((await acquireController({ ...A(c), sessionKey: 's1' })).ok).toBe(true);
    expect(await grantRelease({ ...A(c), version: '1.0.0', sessionKey: 's2' })).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(await addEvidence({ ...A(c), kind: 'review', ref: 'x', sessionKey: 's2' })).toMatchObject({ ok: false, controllerHeld: true });
    expect(plan(c).evidence).toEqual([]);
    expect((await grantRelease({ ...A(c), version: '1.0.0', sessionKey: 's1' })).ok).toBe(true);
  });

  // V5-09 #189
  it('decisions keep their explicit scope reference and show it in the rendered plan', async () => {
    const c = await shipPlan();
    await recordDecision({ ...A(c), id: 'D1', decision: 'ship the CSV export only', scope: 'REQ-1 reports page' });
    await recordDecision({ ...A(c), id: 'D2', decision: 'add PDF export', rejected: true });
    const st = plan(c);
    expect(st.decisions.find((d) => d.id === 'D1')).toMatchObject({ scope: 'REQ-1 reports page', rejected: false });
    expect(renderPlan(st)).toContain('decision D1: ship the CSV export only [scope: REQ-1 reports page]');
    expect(renderPlan(st)).toContain('decision D2 (rejected): add PDF export');
  });
});

describe('true release blocker', () => {
  // V5-09 #185
  // V5-09 #188
  it('verified work carries forward across a plan revision and an unchanged candidate re-set; only a new candidate stales it', async () => {
    const c = await shipPlan();
    await gated(c);
    await grantRelease({ ...A(c), version: '1.0.0' });
    await setPlan({ ...A(c), objective: 'ship export v2', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
    await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
    expect(plan(c).evidence.every((e) => !e.stale)).toBe(true);
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0' }).decision).toBe('not-eligible');
  });

  // V5-09 #192
  it('an unreceipted publish intent must be reconciled before any second publish intent or other work', async () => {
    const c = await shipPlan();
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish', target: 'pkg@1.0.0' });
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(nextStep(plan(c)).kind).toBe('reconcile-mutation');
    await confirmMutation({ ...A(c), id: 'pub', outcome: 'success', ref: 'npm view pkg@1.0.0' });
    expect(await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
    expect(nextStep(plan(c)).kind).toBe('milestone');
  });

  // V5-09 #194
  // V5-09 #196
  // V5-09 #392
  // V5-09 #369
  it('the guard recognises npm, yarn and pnpm publish forms and git with -C, while read-only commands and commits stay allowed', async () => {
    const c = await shipPlan();
    const st = plan(c);
    for (const cmd of ['npm publish', 'yarn publish --access public', 'pnpm --filter pkg publish', 'npm --tag next publish']) expect(guardCommand(cmd, { st }), cmd).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate' });
    for (const cmd of ['npm view pkg version', 'git status', 'git log -1', 'yarn test']) expect(guardCommand(cmd, { st }).allowed, cmd).toBe(true);
    expect(guardCommand('git -C sub commit -m x', { st })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('git -C sub push', { st, stop: true })).toMatchObject({ allowed: false, kind: 'git', reason: 'owner-stop' });
  });

  // V5-09 #373
  // V5-09 #396
  it('a registry that already serves the version changes the decision to published-unverified and reconcile asks for a record, never a republish', async () => {
    const c = await shipPlan();
    await gated(c);
    await grantRelease({ ...A(c), version: '1.0.0' });
    expect(publishDecision(plan(c), { version: '1.0.0', registryVersion: '0.9.0' }).decision).toBe('eligible');
    expect(publishDecision(plan(c), { version: '1.0.0', registryVersion: '1.0.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    const r = reconcile(plan(c), { version: '1.0.0', registryVersion: '1.0.0' });
    expect(r.mismatches).toEqual(['registry already serves 1.0.0 but the plan has no release record']);
    expect(r.actions).toEqual(['ukit mission plan release 1.0.0 --verified-ref <post-publish evidence> after post-publish verification; never republish']);
  });

  // V5-09 #376
  it('receipts reconcile against the recorded intent: a receipt without intent or a conflicting receipt is refused', async () => {
    const c = await shipPlan();
    expect(await confirmMutation({ ...A(c), id: 'ghost', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' });
    await confirmMutation({ ...A(c), id: 'pub', outcome: 'absent', ref: 'npm view: 404' });
    expect(await confirmMutation({ ...A(c), id: 'pub', outcome: 'success' })).toEqual({ ok: false, reason: 'already-absent' });
    expect(await confirmMutation({ ...A(c), id: 'pub', outcome: 'absent' })).toEqual({ ok: true, duplicate: true });
    expect(plan(c).mutations[0]).toMatchObject({ status: 'absent', ref: 'npm view: 404' });
  });

  // V5-09 #395
  // V5-09 #334
  it('a publish requirement stays open naming its requirement id and the unreceipted intent with the reconcile step', async () => {
    const c = await mission('Fix the rounding bug in src/totals.js and publish the fix to npm.');
    await verifyAll(c);
    await setPlan({ ...A(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }] });
    await intendMutation({ ...A(c), id: 'pub1', action: 'npm publish', target: 'pkg@1.0.1' });
    const r = await check(c);
    const pubReq = Object.values((await loadGraph(c)).state.reqs).find((q) => /publish/.test(q.text));
    expect(r.release).toEqual({ code: 'release-receipt-missing', requirement: pubReq.id, unreceipted: 'pub1' });
    expect(r.items).toContain('release-receipt-missing: publish intent pub1 is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt pub1 success|absent before any retry');
  });

  // V5-09 #330
  // V5-09 #335
  it('each proof step moves the publish obligation to the next missing proof instead of reusing an earlier verdict', async () => {
    const c = await mission('Fix the rounding bug and publish the fix to npm, then run a consumer install test.');
    await verifyAll(c);
    await setPlan({ ...A(c), objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }] });
    expect((await check(c)).release.code).toBe('release-receipt-missing');
    await intendMutation({ ...A(c), id: 'pub', action: 'npm publish' });
    await confirmMutation({ ...A(c), id: 'pub', outcome: 'success', ref: 'publish exit 0' });
    expect((await check(c)).release).toMatchObject({ code: 'release-registry-proof-missing', missing: ['registry'] });
    await recordRelease({ ...A(c), version: '1.0.1', verifiedRef: 'npm view 1.0.1' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    await recordRelease({ ...A(c), version: '1.0.1', consumerRef: 'clean install ok' });
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
});

describe('development-only applicability', () => {
  const DEV_NEG = 'Fix the rounding bug in src/totals.js. Do not publish to npm.';

  // V5-09 #122
  // V5-09 #321
  // V5-09 #336
  it('a negated publish instruction carries no release obligation, so repeated Stop callbacks cannot loop on it', async () => {
    const c = await mission(DEV_NEG);
    await verifyAll(c);
    for (let i = 0; i < 3; i += 1) {
      const o = await hook(c, { hook_event_name: 'Stop' });
      expect(String(o?.stdout || '')).not.toMatch(/publish|release/i);
    }
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });

  // V5-09 #331
  // V5-09 #340
  // V5-09 #374
  // V5-09 #397
  it('the Codex close-check reports a historic release as not applicable naming its requirement, in text and json', async () => {
    const c = await mission('Bản 1.4.0 đã phát hành lên npm tuần trước. Fix the rounding bug in src/totals.js.');
    await verifyAll(c);
    const g = await loadGraph(c);
    const hist = Object.values(g.state.reqs).find((q) => /npm/.test(q.text));
    let r = await cli(c, 'close-check');
    expect(r.code).toBe(0);
    expect(r.out).toContain(`release: not applicable (historic-release-mention, ${hist.id})`);
    r = await cli(c, 'close-check', '--json');
    expect(JSON.parse(r.out).releaseScope).toEqual({ applicable: false, requirement: hist.id, reason: 'historic-release-mention' });
  });

  // V5-09 #133
  // V5-09 #135
  it('the hook and Codex capture paths derive the same release obligation; a real publish request stays open on both', async () => {
    const SHIP = 'Fix the rounding bug in src/totals.js and publish the fix to npm.';
    const viaHook = await mission(SHIP);
    const viaCli = await setup('s1');
    await cli(viaCli, 'capture', SHIP);
    viaCli.missionId = readActive(viaCli.projectRoot).sessions.s1.missionId;
    for (const c of [viaHook, viaCli]) {
      await verifyAll(c);
      const r = await check(c);
      expect(r.verdict).toBe('not-closable');
      expect(r.release.code).toBe('release-receipt-missing');
    }
  });
});
