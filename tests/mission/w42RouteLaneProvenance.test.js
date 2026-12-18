// Wave 4 (N=2): V5-05 per-assignment lanes, escalation and route provenance on the real dispatch path
// (dispatchStep is the Claude Code / omp hook path; `ukit mission dispatch start|end` is the Codex CLI path).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchAsync, dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { resolveStepEffort } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const CFG = { orchestration: {} };
const IMPL = 'Implement the change in app.js and add a unit test';
const READ = 'Explain how the router reads the config; read-only, do not edit anything';
const RISKY = 'Design the auth migration for the database schema and rotate credentials';
const pre = (c, id, input, more = {}, config = CFG) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, ...more } });
const fail = (c, id, input, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, error: 'tests failed', ...more } });
const post = (c, id, input, response) => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, tool_response: response } });
const events = (c) => readEvents(c.projectRoot, c.missionId);
const dispatchOf = (c, id) => events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const endOf = (c, id) => events(c).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);
const cli = async (c, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };

describe('per-assignment workload characterization', () => {
  // V5-05 #146
  it('each assignment carries its own lane, tier, effort, reason and declared write scope', async () => {
    const c = await setup();
    await pre(c, 'w', { description: 'impl', prompt: IMPL, files: ['src/app.js', 'tests/app.test.js'] });
    await pre(c, 'r', { description: 'read', prompt: READ });
    const w = dispatchOf(c, 'w').data; const r = dispatchOf(c, 'r').data;
    expect(w).toMatchObject({ lane: 'local-build', tier: 'code', effort: 'medium', files: ['src/app.js', 'tests/app.test.js'] });
    expect(r).toMatchObject({ lane: 'informational', tier: 'lite', laneReason: 'read-only' });
    expect(r.files).toBeUndefined(); // a read assignment is granted no write scope
  });
  // V5-05 #152
  it('records the trigger, the requested model input and the resulting lane for read, implementation and deep work', async () => {
    const c = await setup();
    const res = await pre(c, 'deep', { description: 'deep', prompt: RISKY, model: 'haiku' });
    const d = dispatchOf(c, 'deep').data;
    expect(d).toMatchObject({ lane: 'shared-edit', tier: 'smart', effort: 'high', requestedTier: 'lite', model: 'haiku' });
    expect(d.laneReason).toMatch(/^high-risk: .*security-sensitive/);
    // the return value names the mismatch between the requested model and the deep lane (side effect: advisory only)
    expect(res.verdict.additionalContext).toContain('routes to shared-edit (smart tier, effort high) but the subagent model is lite tier');
    expect(res.verdict.permissionDecision).toBeUndefined();
  });
  // V5-05 #154
  it('the lane decision is bound to the current task id and revision', async () => {
    const c = await setup();
    await feed(c, 'Add a CSV export to the reports page.');
    await pre(c, 'b1', { description: 'impl', prompt: IMPL });
    expect(dispatchOf(c, 'b1').data).toMatchObject({ lane: 'local-build', taskId: 'T-1', taskRevision: 1 });
  });
  // V5-05 #156
  it('an assignment whose shape the adapter cannot read is recorded as unknown-shape with no invented lane', async () => {
    const c = await setup();
    const r = await pre(c, 'odd', { weird: 1 });
    expect(r.ok).toBe(true);
    const d = dispatchOf(c, 'odd').data;
    expect(d.subagentType).toBe('unknown-shape');
    expect(d.lane).toBeUndefined();
    expect(d.tier).toBeUndefined();
  });
  // V5-05 #149
  it('a host failure event and an is_error result both end the assignment as failed', async () => {
    const c = await setup();
    await pre(c, 'f1', { description: 'impl', prompt: IMPL });
    await fail(c, 'f1', { description: 'impl', prompt: IMPL });
    await pre(c, 'f2', { description: 'impl', prompt: IMPL });
    await post(c, 'f2', { description: 'impl', prompt: IMPL }, { is_error: true, content: 'boom' });
    await pre(c, 'ok', { description: 'impl', prompt: IMPL });
    await post(c, 'ok', { description: 'impl', prompt: IMPL }, { content: 'done' });
    expect(['f1', 'f2', 'ok'].map((id) => endOf(c, id).data.status)).toEqual(['failed', 'failed', 'completed']);
  });
});

describe('engine provenance and attribution', () => {
  // V5-05 #130
  it('claude, codex and omp dispatches keep distinct engine provenance on the dispatch event', async () => {
    const c = await setup();
    await pre(c, 'cl', { description: 'a', prompt: IMPL });
    await pre(c, 'cx', { description: 'b', prompt: IMPL }, { ukit_harness: 'codex' });
    await pre(c, 'om', { description: 'c', prompt: IMPL }, { ukit_harness: 'omp' });
    await pre(c, 'xx', { description: 'd', prompt: IMPL }, { ukit_harness: 'something-else' });
    expect(['cl', 'cx', 'om', 'xx'].map((id) => dispatchOf(c, id).engine)).toEqual(['claude', 'codex', 'omp', 'claude']);
  });
  // V5-05 #69
  it('the end event inherits the engine of the dispatch that produced the result', async () => {
    const c = await setup();
    await pre(c, 'om', { description: 'c', prompt: IMPL }, { ukit_harness: 'omp' });
    await post(c, 'om', { description: 'c', prompt: IMPL }, { content: 'ok' });
    expect(endOf(c, 'om').engine).toBe('omp');
  });
  // V5-05 #151
  it('an async launch ack from a foreign session cannot claim another session dispatch', async () => {
    const c = await setup();
    await pre(c, 'mine', { description: 'impl', prompt: IMPL });
    const foreign = await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'mine', sessionKey: 'intruder' });
    expect(foreign).toMatchObject({ ok: false, reason: 'foreign-dispatch' });
    expect(events(c).some((e) => e.kind === 'dispatch.async')).toBe(false);
  });
  // V5-05 #77
  it('a result reported under a mismatched session is not applied to the dispatch', async () => {
    const c = await setup();
    await pre(c, 'own', { description: 'impl', prompt: IMPL }, { ukit_harness: 'omp' });
    const r = await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'own', sessionKey: 'other', status: 'failed' });
    expect(r).toMatchObject({ reason: 'foreign-dispatch', ownerSession: c.sessionKey });
    expect(endOf(c, 'own')).toBeUndefined();
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === 'own').status).toBe('running');
  });
});

describe('effort and justified escalation', () => {
  const I = { description: 'impl', prompt: IMPL };
  // V5-05 #165
  it('failed attempts on the same assignment are carried into the next dispatch and escalate it one tier', async () => {
    const c = await setup();
    await pre(c, 'a1', I); await fail(c, 'a1', I);
    await pre(c, 'a2', I);
    expect(dispatchOf(c, 'a2').data.tier).toBe('code'); // one failure is below debugLoopThreshold
    await fail(c, 'a2', I);
    await pre(c, 'a3', I);
    const d = dispatchOf(c, 'a3').data;
    expect(d).toMatchObject({ tier: 'smart', escalatedFrom: 'code', effort: 'high' });
    expect(d.laneReason).toBe('escalated: repeat-count=2 threshold=2 failed=2');
  });
  // V5-05 #168
  it('failures of a different assignment are not counted toward this assignment escalation', async () => {
    const c = await setup();
    const other = { description: 'x', prompt: 'Implement the parser change in lib/parse.js with tests' };
    await pre(c, 'o1', other); await fail(c, 'o1', other);
    await pre(c, 'o2', other); await fail(c, 'o2', other);
    await pre(c, 'mine', I);
    const d = dispatchOf(c, 'mine').data;
    expect(d.tier).toBe('code');
    expect(d.escalatedFrom).toBeUndefined();
    expect(dispatchOf(c, 'mine').data.key).not.toBe(dispatchOf(c, 'o1').data.key);
  });
  // V5-05 #179
  it('escalation is capped at the smart tier however many failures accumulate', async () => {
    const c = await setup();
    for (const id of ['e1', 'e2', 'e3', 'e4']) { await pre(c, id, I); await fail(c, id, I); }
    await pre(c, 'e5', I);
    expect(dispatchOf(c, 'e5').data).toMatchObject({ tier: 'smart', escalatedFrom: 'code' });
    expect(dispatchOf(c, 'e5').data.laneReason).toContain('failed=4');
  });
  // V5-05 #171
  it('a configured debugLoopThreshold in the real config schema changes when escalation starts', async () => {
    const c = await setup();
    const cfg3 = { orchestration: { escalation: { debugLoopThreshold: 3 } } };
    const cfgPre = (id) => pre(c, id, I, {}, cfg3);
    await cfgPre('t1'); await fail(c, 't1', I);
    await cfgPre('t2'); await fail(c, 't2', I);
    await cfgPre('t3');
    const at2 = dispatchOf(c, 't3').data.tier;
    await pre(c, 't4', I); // default threshold 2
    expect(dispatchOf(c, 't4').data.tier).toBe('smart');
    expect(at2).toBe('code');
  });
  // V5-05 #367
  it('requested and observed model are compared only when the host reports one; effort is suppressed where the host has no binding', async () => {
    const c = await setup();
    await pre(c, 'm1', { ...I, model: 'sonnet' }); await post(c, 'm1', I, { content: 'ok', model: 'claude-opus-5' });
    await pre(c, 'm2', { ...I, model: 'sonnet' }); await post(c, 'm2', I, { content: 'ok' });
    expect(endOf(c, 'm1').data).toMatchObject({ observedModel: 'claude-opus-5', requestedModel: 'sonnet' });
    expect(endOf(c, 'm2').data.observedModel).toBeUndefined();
    expect(endOf(c, 'm2').data.requestedModel).toBeUndefined();
    expect(resolveStepEffort({ complexity: 'high' }, { host: 'codex' })).toEqual({ effort: 'medium', binding: 'none', justified: true, suppressed: true });
    expect(resolveStepEffort({ complexity: 'high' }, { host: 'omp' })).toMatchObject({ effort: 'high', suppressed: false });
  });
  // V5-05 #170
  it('the Codex CLI dispatch start and end path reaches the same escalation with engine codex', async () => {
    const c = await setup('codex-esc');
    await cli(c, 'capture', 'Add a CSV export to the reports page.');
    for (const id of ['k1', 'k2']) {
      expect((await cli(c, 'dispatch', 'start', id, IMPL)).code).toBe(0);
      await cli(c, 'dispatch', 'end', id, 'failed', 'unit tests failed');
    }
    await cli(c, 'dispatch', 'start', 'k3', IMPL);
    const d = dispatchOf(c, 'k3');
    expect(d.engine).toBe('codex');
    expect(d.data).toMatchObject({ tier: 'smart', escalatedFrom: 'code' });
  });
});

describe('runtime fallback status and validation point', () => {
  const ALL = { orchestration: { routeFallback: { unavailable: { lite: 'quota', code: 'quota', smart: 'quota' } } } };
  // V5-05 #217
  it('a route-blocked assignment ends with an explicit route-blocked status and job reason', async () => {
    const c = await setup();
    const r = await pre(c, 'blk', { description: 'impl', prompt: IMPL }, {}, ALL);
    expect(r).toMatchObject({ routeBlocked: true, jobStarted: false, jobReason: 'route-blocked' });
    expect(endOf(c, 'blk').data).toMatchObject({ status: 'killed', reason: 'route-blocked' });
    expect(r.verdict.permissionDecisionReason).toMatch(/^No eligible worker route: code tier is quota/);
  });
  // V5-05 #218
  it('route eligibility is validated before the background job side effect is created', async () => {
    const c = await setup();
    const r = await pre(c, 'bg', { description: 'impl', prompt: IMPL, run_in_background: true }, {}, ALL);
    expect(r.jobStarted).toBe(false);
    const ok = await pre(c, 'bg2', { description: 'impl', prompt: IMPL, run_in_background: true });
    expect(ok.jobStarted).toBe(true);
    const jobs = events(c).filter((e) => e.kind === 'job.start').map((e) => e.data.jobId);
    expect(jobs).toEqual(['dispatch-bg2']); // the blocked one never created a job
  });
  // V5-05 #210
  it('a local permission error does not mark the provider route unavailable while a provider denial does', async () => {
    const c = await setup();
    await pre(c, 'p1', { description: 'impl', prompt: IMPL });
    await fail(c, 'p1', { description: 'impl', prompt: IMPL }, { error: 'EACCES: permission denied, open /tmp/x' });
    expect(events(c).some((e) => e.kind === 'route.unavailable')).toBe(false);
    await pre(c, 'p2', { description: 'impl', prompt: IMPL });
    await fail(c, 'p2', { description: 'impl', prompt: IMPL }, { error: 'API Error: 403 Forbidden permission_denied' });
    expect(events(c).find((e) => e.kind === 'route.unavailable').data).toMatchObject({ tier: 'code', reason: 'permission-denied', toolUseId: 'p2' });
  });
});
