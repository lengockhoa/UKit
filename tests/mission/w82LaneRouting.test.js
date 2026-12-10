// Wave 8 (N=2) V5-03 lane and dependency selection plus verification and release decisions, on the real dispatch path
// (dispatchStep = Claude Code / omp hook path; `ukit mission` CLI = Codex path) and the plan fold.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { resolveWorkerRoute } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  setPlan, setCandidate, addEvidence, readPlan, publishDecision, explainMissing, guardCommand, reconcile, startJob, endJob, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const TIERS = { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } };
const cfg = (rf = {}, extra = {}) => ({ orchestration: { modelTiers: TIERS, routeFallback: rf, ...extra } });
const IMPL = { description: 'impl', prompt: 'Implement the change in app.js and add a unit test' };
const pre = (c, id, input = IMPL, config = cfg()) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input } });
const post = (c, id, input = IMPL, config = cfg()) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, tool_response: { status: 'completed' } } });
const failed = (c, id, input = IMPL, error = 'tests failed') => dispatchStep({ projectRoot: c.projectRoot, config: cfg(), payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, error } });
const events = (c) => readEvents(c.projectRoot, c.missionId);
const dispatchOf = (c, id) => events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;
const endOf = (c, id) => events(c).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data;
const denyReason = (r) => (r?.verdict?.permissionDecision === 'deny' ? r.verdict.permissionDecisionReason : null);
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); const code = process.exitCode || 0; process.exitCode = 0; return { out: out.join('\n'), code }; };
async function preferredTier(c) { await pre(c, 'probe'); const t = dispatchOf(c, 'probe').tier; await post(c, 'probe'); return t; }

describe('route limits: valid fallback or an exact wait', () => {
  // V5-03 #344 #349
  it('a temporarily limited route takes a recorded substitute and the preferred route returns once it is available again', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await pre(c, 'w1');
    await failed(c, 'w1', IMPL, 'API Error: 429 rate_limit_error');
    expect(events(c).some((e) => e.kind === 'route.unavailable' && e.data.tier === pref)).toBe(true);
    await pre(c, 'w2');
    const sub = dispatchOf(c, 'w2');
    expect(sub.tier).not.toBe(pref);
    expect(sub.routeFallback).toMatchObject({ from: pref, to: sub.tier });
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'w3', tier: pref, description: 'probe' });
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w3', sessionKey: c.sessionKey, status: 'completed' });
    await pre(c, 'w4');
    expect(dispatchOf(c, 'w4').tier).toBe(pref);
    expect(dispatchOf(c, 'w4').routeFallback).toBeUndefined();
  });

  // V5-03 #344 #334
  it('with every route limited the dispatch is denied with an exact wait rationale and holds no slot', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const r = await pre(c, 'blk', IMPL, cfg({ unavailable: { lite: 'quota', code: 'quota', smart: 'quota' } }, { maxConcurrentSubagents: 1 }));
    const reason = denyReason(r);
    expect(reason.startsWith(`No eligible worker route: ${pref} tier is quota and every substitute tier is unavailable or prohibited. Do not retry; run it inline or wait for capacity. Next safe condition: the owner clears orchestration.routeFallback.unavailable for `)).toBe(true);
    // the configured-unavailable tiers are named in route order (preferred first), each exactly once
    const tiers = reason.match(/unavailable for ([a-z/]+)\.$/)[1].split('/');
    expect(tiers[0]).toBe(pref);
    expect([...tiers].sort()).toEqual(['code', 'lite', 'smart']);
    expect(endOf(c, 'blk')).toMatchObject({ status: 'killed', reason: 'route-blocked' });
    const next = await pre(c, 'ok1', IMPL, cfg({}, { maxConcurrentSubagents: 1 }));
    expect(denyReason(next)).toBeNull();
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'ok1').status).toBe('running');
  });

  // V5-03 #147
  it('a limited smart tier reroutes a worker but never the Director', () => {
    const config = cfg({ unavailable: { smart: 'capacity' } });
    expect(resolveWorkerRoute({ config, tier: 'smart' })).toMatchObject({ ok: true, tier: 'code', substituted: true, fallback: { reason: 'capacity' } });
    expect(resolveWorkerRoute({ config, tier: 'smart', role: 'director' })).toMatchObject({ ok: true, tier: 'smart', substituted: false, directorRerouted: false });
  });
});

describe('lane selection carries prior findings and binds to the current inputs', () => {
  // V5-03 #146
  it('two failures of the same assignment escalate the next dispatch one tier and record why', async () => {
    const c = await setup();
    await pre(c, 'a1'); await failed(c, 'a1');
    await pre(c, 'a2');
    expect(dispatchOf(c, 'a2').tier).toBe('code');
    await failed(c, 'a2');
    await pre(c, 'a3');
    expect(dispatchOf(c, 'a3')).toMatchObject({ tier: 'smart', escalatedFrom: 'code', effort: 'high' });
    expect(dispatchOf(c, 'a3').laneReason).toContain('failed=2');
    expect(dispatchOf(c, 'a3').key).toBe(dispatchOf(c, 'a1').key);
  });

  // V5-03 #154 #220
  it('each dispatch is bound to the plan candidate current at its start', async () => {
    const c = await setup();
    await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] }));
    await setCandidate(A(c, { id: 'cand-1', version: '1.0.0' }));
    await pre(c, 'd1');
    await setCandidate(A(c, { id: 'cand-2', version: '1.0.0' }));
    await pre(c, 'd2');
    expect(dispatchOf(c, 'd1').candidate).toBe('cand-1');
    expect(dispatchOf(c, 'd2').candidate).toBe('cand-2');
  });

  // V5-03 #347 #400
  it('a dispatch records its input, lane and requested tier and its end records the observed model and effective tier', async () => {
    const c = await setup();
    await pre(c, 'o1');
    const d = dispatchOf(c, 'o1');
    expect(d).toMatchObject({ description: 'impl', lane: expect.any(String), tier: 'code' });
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'o1', sessionKey: c.sessionKey, status: 'completed', observedModel: 'claude-opus-5' });
    expect(endOf(c, 'o1')).toMatchObject({ observedModel: 'claude-opus-5', observedTier: 'smart' });
    const view = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'o1');
    expect(view).toMatchObject({ effectiveTier: 'smart', routeTransformed: true });
  });

  // V5-03 #280 #409
  it('a replayed start of the same dispatch records one dispatch and one goal, not two', async () => {
    const c = await setup();
    await pre(c, 'r1');
    await pre(c, 'r1');
    expect(events(c).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'r1')).toHaveLength(1);
    expect(events(c).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
  });
});

describe('scheduling order follows declared write scopes and the heavy budget', () => {
  // V5-03 #153 #341
  it('disjoint files run in parallel while an overlapping write waits for its owner and then proceeds', async () => {
    const c = await setup();
    expect(denyReason(await pre(c, 'f1', { description: 'edit x', files: ['src/x.js'] }))).toBeNull();
    expect(denyReason(await pre(c, 'f2', { description: 'edit y', files: ['src/y.js'] }))).toBeNull();
    expect(denyReason(await pre(c, 'f3', { description: 'edit x again', files: ['src/x.js'] }))).toBe('File src/x.js is being written by running dispatch f1; wait for it to finish (edits to one file are serialized) or assign disjoint files.');
    expect(endOf(c, 'f3')).toMatchObject({ reason: 'file-conflict', owner: 'f1', file: 'src/x.js' });
    await post(c, 'f1', { description: 'edit x', files: ['src/x.js'] });
    expect(denyReason(await pre(c, 'f4', { description: 'edit x again', files: ['src/x.js'] }))).toBeNull();
  });

  // V5-03 #353
  it('a second heavy job is denied naming the running owner and only one heavy job is admitted', async () => {
    const c = await setup();
    expect(denyReason(await pre(c, 'h1', { description: 'run yarn release:verify' }))).toBeNull();
    const r = await pre(c, 'h2', { description: 'run the full test suite' });
    expect(denyReason(r)).toMatch(/^1 heavy job\(s\) already running \(heavyJobCap 1, owner dispatch h1\)/);
    expect(endOf(c, 'h2')).toMatchObject({ status: 'killed', reason: 'heavy-cap', owner: 'h1' });
    const running = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((x) => x.status === 'running' && x.heavy);
    expect(running.map((x) => x.toolUseId)).toEqual(['h1']);
  });
});

async function gated(c, cand = 'c1') {
  await setPlan(A(c, { objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] }));
  await setCandidate(A(c, { id: cand, version: '3.0.0' }));
}

describe('current evidence controls verification and release obligations', () => {
  // V5-03 #361 #372
  it('publish is eligible only with release verify and review bound to the current candidate', async () => {
    const c = await setup();
    await gated(c);
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    await addEvidence(A(c, { kind: 'release-verify', ref: 'rv-1' }));
    expect(publishDecision(st(c), { version: '3.0.0' }).missing).toEqual(['review']);
    await addEvidence(A(c, { kind: 'review', ref: 'rev-1' }));
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'eligible', missing: [] });
  });

  // V5-03 #326 #426
  it('a changed candidate makes earlier proof stale and names the superseded candidate', async () => {
    const c = await setup();
    await gated(c);
    await addEvidence(A(c, { kind: 'release-verify', ref: 'rv-1' }));
    await addEvidence(A(c, { kind: 'review', ref: 'rev-1' }));
    await setCandidate(A(c, { id: 'c2', version: '3.0.0' }));
    expect(st(c).evidence.every((x) => x.stale)).toBe(true);
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
    expect(explainMissing(st(c), { version: '3.0.0' })).toEqual([
      'release-verify: bound to superseded candidate c1, current is c2',
      'review: bound to superseded candidate c1, current is c2',
    ]);
  });

  // V5-03 #170 #377 #175
  it('the Codex guard refuses npm publish with the exact missing gates and allows it once current proof exists', async () => {
    const c = await setup();
    await gated(c);
    await addEvidence(A(c, { kind: 'release-verify', ref: 'rv-1' }));
    const refused = await cli(c, 'guard', 'npm', 'publish');
    expect(refused.code).toBe(1);
    expect(refused.out).toContain('REFUSED - release gate unmet (not-eligible; missing: review). Do not publish.');
    await addEvidence(A(c, { kind: 'review', ref: 'rev-1' }));
    const allowed = await cli(c, 'guard', 'npm', 'publish');
    expect(allowed.code).toBe(0);
    expect(allowed.out).toContain('mission guard: allowed (publish command');
  });

  // V5-03 #369
  it('the release gate blocks publish only, leaving commits and read commands allowed', async () => {
    const c = await setup();
    await gated(c);
    expect(guardCommand('npm publish --access public', { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review'] });
    expect(guardCommand('git commit -m wip', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('npx vitest run tests/a.test.js', { st: st(c) })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git commit -m wip', { st: st(c), stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });

  // V5-03 #376
  it('a job result whose executed scope differs from the requested scope is recorded as a failure with both scopes', async () => {
    const c = await setup();
    await gated(c);
    await startJob(A(c, { jobId: 'j1', kind: 'test-suite', scope: 'tests/mission' }));
    const r = await endJob(A(c, { jobId: 'j1', outcome: 'success', scope: 'tests/cli' }));
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests/cli' } });
    const job = st(c).jobs.find((j) => j.jobId === 'j1');
    expect(job).toMatchObject({ status: 'failure', scopeMismatch: { requested: 'tests/mission', executed: 'tests/cli' } });
    expect(jobRecovery(st(c), job)).toBe('retry');
  });

  // V5-03 #414 #197
  it('reconcile reports a candidate change and a recorded running job that is not live before any reuse', async () => {
    const c = await setup();
    await gated(c);
    await startJob(A(c, { jobId: 'j2', kind: 'release-verify', hostId: 'bg-7' }));
    const r = reconcile(st(c), { candidate: 'c9', liveJobIds: [] });
    expect(r.mismatches).toEqual(['candidate changed (c1 -> c9)', 'job j2 (release-verify) recorded running but not live in this host']);
    expect(r.actions[0]).toMatch(/become stale; rerun required verification\/review/);
    expect(reconcile(st(c), { candidate: 'c1', liveJobIds: ['bg-7'] }).mismatches).toEqual([]);
  });
});
