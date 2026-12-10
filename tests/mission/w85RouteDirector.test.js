// Wave 8 (N=5): V5-05 worker routing vs Director binding on the real dispatch path (Claude hook, omp batch, Codex CLI).
// Every case runs in its own temp project; config is passed explicitly or read from .ukit/storage/config.json.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph } from './_wp3-helpers.js';
import { resolveWorkerRoute, observedUnavailable, nextRouteCondition } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, appendEvent } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setCandidate, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { resolveDirector, validateRuntimeConfig, buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { resolveMainTier } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const TIERS = { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } };
const cfg = (rf = {}, extra = {}) => ({ orchestration: { modelTiers: TIERS, routeFallback: rf, ...extra } });
const ALL_DOWN = { lite: 'quota', code: 'quota', smart: 'quota' };
const TEXT = { description: 'fix typo in README', prompt: 'Implement the change in app.js and add a unit test' };
const pay = (c, id, more = {}) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: TEXT, ...more });
const step = (c, id, config, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: pay(c, id, more) });
const post = (c, id, config, response, event = 'PostToolUse', more = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: event, tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: TEXT, tool_response: response, ...more } });
const events = (c) => readEvents(c.projectRoot, c.missionId);
const dispatchOf = (c, id) => events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const statusOf = (c, id) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === id);
const writeCfg = (dir, obj) => { fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(obj)); };
async function preferredTier(c, config = cfg()) { await step(c, 'probe', config); const t = dispatchOf(c, 'probe').data.tier; await post(c, 'probe', config, { content: 'ok' }); return t; }
const plan = (c) => setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'ship', milestones: [{ id: 'M1', title: 'ship' }] });
const other = (t) => (t === 'smart' ? 'code' : 'smart');

describe('exact next safe condition for a blocked worker route', () => {
  // V5-05 #459
  it('a route blocked by observed limits names the earliest recovery time and records it on the dispatch', async () => {
    const c = await setup();
    const now = Date.now();
    const until = { lite: now + 300_000, code: now + 120_000, smart: now + 600_000 };
    for (const t of Object.keys(until)) await appendEvent(c.projectRoot, c.missionId, { kind: 'route.unavailable', dedupeKey: `u-${t}`, sessionKey: c.sessionKey, data: { tier: t, reason: 'capacity', until: until[t] } });
    const r = await step(c, 'b1', cfg());
    expect(r.verdict.permissionDecision).toBe('deny');
    expect(r.verdict.permissionDecisionReason).toContain(`Next safe condition: code tier recovers at ${new Date(until.code).toISOString()} (observed cooldown) or after a successful dispatch on it.`);
    expect(dispatchOf(c, 'b1').data.routeBlocked).toMatchObject({ reason: 'capacity', retryAt: until.code });
  });
  // V5-05 #459
  it('a route blocked by owner config names the config key to clear and never invents a retry time', async () => {
    const c = await setup();
    const r = await step(c, 'b2', cfg({ unavailable: ALL_DOWN }));
    expect(r.verdict.permissionDecisionReason).toMatch(/Next safe condition: the owner clears orchestration\.routeFallback\.unavailable for (lite|code|smart)\/(lite|code|smart)\/(lite|code|smart)\./);
    expect(dispatchOf(c, 'b2').data.routeBlocked.retryAt).toBeUndefined();
  });
  // V5-05 #459
  it('prohibited tiers never appear as a recoverable condition; a mix names both the observed and the configured exit', () => {
    const now = 1_000_000;
    const config = cfg({ prohibited: ['smart'], unavailable: { code: 'quota' } });
    const observed = observedUnavailable([{ kind: 'route.unavailable', data: { tier: 'lite', reason: 'capacity', until: now + 5000 } }], now);
    const blocked = resolveWorkerRoute({ config, tier: 'code', observed });
    expect(blocked).toMatchObject({ ok: false, blocked: true });
    const n = nextRouteCondition({ config, blocked, observed });
    expect(n).toMatchObject({ retryAt: now + 5000, configTiers: ['code'] });
    expect(n.text).toContain('lite tier recovers at');
    expect(n.text).toContain('clears orchestration.routeFallback.unavailable for code');
    expect(n.text).not.toMatch(/smart/);
    const allProhibited = resolveWorkerRoute({ config: cfg({ prohibited: ['lite', 'code', 'smart'] }), tier: 'code' });
    expect(nextRouteCondition({ config: cfg({ prohibited: ['lite', 'code', 'smart'] }), blocked: allProhibited }).text).toMatch(/owner changes orchestration\.routeFallback\.prohibited/);
  });
  // V5-05 #108 #78
  it('the Codex CLI hands a blocked dispatch back as REFUSED with the exact prerequisite and a failing exit code', async () => {
    const c = await setup('codex');
    writeCfg(c.projectRoot, cfg({ unavailable: ALL_DOWN }));
    const lines = [];
    await runMission({ projectRoot: c.projectRoot, argv: ['dispatch', 'start', 'cx1', 'Implement the change in app.js and add a unit test'], log: (l) => lines.push(l) });
    const out = lines.join('\n');
    expect(out).toMatch(/dispatch cx1 REFUSED - No eligible worker route: .* Next safe condition: the owner clears orchestration\.routeFallback\.unavailable/);
    expect(out).toMatch(/Do not spawn it\./);
    expect(process.exitCode).toBe(1);
    expect(dispatchOf(c, 'cx1')).toMatchObject({ engine: 'codex', data: { routeBlocked: { reason: 'quota' } } });
  });
});

describe('distinct outcomes in the existing task state', () => {
  // V5-05 #453
  it('running, failed, completed, route-blocked and over-cap dispatches stay distinct in the goal status', async () => {
    const c = await setup();
    const base = cfg({}, { maxConcurrentSubagents: 2 });
    await step(c, 'run', base);
    await step(c, 'fail', base);
    await post(c, 'fail', base, null, 'PostToolUseFailure', { error: 'tool crashed' });
    await step(c, 'done', base);
    await post(c, 'done', base, { content: 'ok' });
    await step(c, 'blk', cfg({ unavailable: ALL_DOWN }, { maxConcurrentSubagents: 2 }));
    await step(c, 'run2', base);
    const over = await step(c, 'over', base);
    expect(over.verdict.permissionDecision).toBe('deny');
    const s = Object.fromEntries(['run', 'fail', 'done', 'blk', 'run2', 'over'].map((id) => [id, [statusOf(c, id).status, statusOf(c, id).endReason ?? null]]));
    expect(s).toEqual({ run: ['running', null], fail: ['failed', null], done: ['completed', null], blk: ['killed', 'route-blocked'], run2: ['running', null], over: ['killed', 'over-cap'] });
  });
  // V5-05 #240
  it('a capacity failure leaves an exact recovery time on the journal and the preferred route returns once it passes', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const config = cfg({}, { routeCooldownMs: 60_000 });
    await step(c, 'q1', config);
    const before = Date.now();
    await post(c, 'q1', config, null, 'PostToolUseFailure', { error: 'API Error: 429 rate_limit_error' });
    const un = events(c).find((e) => e.kind === 'route.unavailable');
    expect(un.data).toMatchObject({ tier: pref, reason: 'capacity' });
    expect(un.data.until).toBeGreaterThanOrEqual(before + 60_000);
    expect(un.data.until).toBeLessThan(before + 70_000);
    const evs = events(c);
    expect(resolveWorkerRoute({ config, tier: pref, observed: observedUnavailable(evs, un.data.until - 1) }).substituted).toBe(true);
    expect(resolveWorkerRoute({ config, tier: pref, observed: observedUnavailable(evs, un.data.until) })).toMatchObject({ tier: pref, substituted: false });
  });
});

describe('Director is never reassigned by worker routing', () => {
  // V5-05 #488 #76
  it('with every worker tier down the Director keeps its tier and binding while workers are blocked', () => {
    const config = { ...cfg({ unavailable: ALL_DOWN }), orchestration: { ...cfg({ unavailable: ALL_DOWN }).orchestration, director: { engine: 'omp', model: 'unic-smart' } } };
    const full = buildDefaultRuntimeConfig();
    Object.assign(full.orchestration, { modelTiers: { ...full.orchestration.modelTiers, ...TIERS }, routeFallback: { unavailable: ALL_DOWN }, director: { engine: 'omp', model: 'unic-smart' } });
    expect(validateRuntimeConfig(full).errors).toEqual([]);
    expect(resolveWorkerRoute({ config, tier: 'smart' })).toMatchObject({ ok: false, blocked: true });
    expect(resolveWorkerRoute({ config, tier: 'smart', role: 'director' })).toEqual({ ok: true, tier: 'smart', preferred: 'smart', substituted: false, directorRerouted: false });
    expect(resolveDirector(config)).toEqual({ engine: 'omp', model: 'unic-smart' });
    expect(resolveDirector({ orchestration: { director: { engine: 'omp', model: 'unic-smart' } } })).toEqual(resolveDirector(config));
  });
  // V5-05 #76 #228
  it('an environment change reroutes the next worker while the earlier dispatch keeps its recorded route', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'w1', cfg());
    await step(c, 'w2', cfg({ unavailable: { [pref]: 'missing-model' } }));
    await step(c, 'w3', cfg());
    expect(dispatchOf(c, 'w1').data.tier).toBe(pref);
    expect(dispatchOf(c, 'w1').data.routeFallback).toBeUndefined();
    expect(dispatchOf(c, 'w2').data.routeFallback).toMatchObject({ from: pref, reason: 'missing-model' });
    expect(dispatchOf(c, 'w2').data.tier).not.toBe(pref);
    expect(dispatchOf(c, 'w3').data.tier).toBe(pref);
    expect(statusOf(c, 'w1')).toMatchObject({ status: 'running', tier: pref });
  });
  // V5-05 #72
  it('known host differences stay: Codex main tier is unknown, omp needs its own session record, Claude reads the host model', () => {
    const c = cfg();
    const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'w85-main-'));
    try {
      expect(resolveMainTier({ rootDir: dir, config: c, env: { UKIT_HARNESS: 'codex', ANTHROPIC_MODEL: 'claude-opus-5' } })).toEqual({ tier: null, source: 'unknown' });
      expect(resolveMainTier({ rootDir: dir, config: c, env: { ANTHROPIC_MODEL: 'claude-opus-5' } })).toEqual({ tier: 'smart', source: 'env:ANTHROPIC_MODEL' });
      fs.mkdirSync(path.join(dir, '.ukit/storage/cache'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.ukit/storage/cache/session-main-model.json'), JSON.stringify({ harness: 'omp', session: 'omp-A', role: 'smol' }));
      expect(resolveMainTier({ rootDir: dir, config: c, env: { UKIT_HARNESS: 'omp' }, sessionId: 'omp-A' })).toEqual({ tier: 'lite', source: 'omp-session' });
      expect(resolveMainTier({ rootDir: dir, config: c, env: { UKIT_HARNESS: 'omp', ANTHROPIC_MODEL: 'claude-opus-5' }, sessionId: 'omp-B' })).toEqual({ tier: null, source: 'unknown' });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('saved lane settings and capability changes between decision and execution', () => {
  // V5-05 #111
  it('a saved project route setting changed on disk between two dispatches applies to the next one only', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    writeCfg(c.projectRoot, cfg());
    await dispatchStep({ projectRoot: c.projectRoot, payload: pay(c, 's1') });
    writeCfg(c.projectRoot, cfg({ substitute: { [pref]: other(pref) }, unavailable: { [pref]: 'permission-denied' } }));
    await dispatchStep({ projectRoot: c.projectRoot, payload: pay(c, 's2') });
    expect(dispatchOf(c, 's1').data.tier).toBe(pref);
    expect(dispatchOf(c, 's2').data).toMatchObject({ tier: other(pref), routeFallback: { from: pref, to: other(pref), reason: 'permission-denied' } });
  });
  // V5-05 #233
  it('a capability lost after a dispatch was admitted does not rewrite it; only later dispatches take the substitute', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'early', cfg());
    await step(c, 'probe2', cfg());
    await post(c, 'probe2', cfg(), null, 'PostToolUseFailure', { error: '{"error":{"type":"model_not_found"}}' });
    await step(c, 'late', cfg());
    expect(statusOf(c, 'early')).toMatchObject({ status: 'running', tier: pref });
    expect(statusOf(c, 'early').routeFallback).toBeUndefined();
    expect(dispatchOf(c, 'late').data.routeFallback).toMatchObject({ from: pref, reason: 'missing-model' });
  });
  // V5-05 #136
  it('parallel substituted dispatches resolve through the mission lock: the cap admits exactly two and each keeps its provenance', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const config = cfg({ unavailable: { [pref]: 'capacity' } }, { maxConcurrentSubagents: 2 });
    const rs = await Promise.all(['p0', 'p1', 'p2', 'p3', 'p4'].map((id) => step(c, id, config)));
    expect(rs.filter((r) => r?.overCap)).toHaveLength(3);
    const admitted = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running');
    expect(admitted).toHaveLength(2);
    for (const d of admitted) expect(d.routeFallback).toMatchObject({ from: pref, reason: 'capacity' });
    expect(events(c).filter((e) => e.kind === 'dispatch' && /^p\d$/.test(e.data.toolUseId))).toHaveLength(5);
  });
});

describe('route decisions bound to task, requirement and candidate', () => {
  // V5-05 #215 #128
  it('a substituted dispatch carries the task revision, the plan candidate and the exact requirement excerpt', async () => {
    const c = await setup();
    await feed(c, 'Add a CSV export to the reports page.');
    await plan(c);
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-A' });
    const pref = await preferredTier(c);
    const r = await step(c, 'bound', cfg({ unavailable: { [pref]: 'quota' } }), { tool_input: { ...TEXT, task_id: 'T-1' } });
    expect(dispatchOf(c, 'bound').data).toMatchObject({ taskId: 'T-1', taskRevision: 1, candidate: 'cand-A', routeFallback: { from: pref, reason: 'quota' } });
    expect(r.verdict.additionalContext).toMatch(/\[mission\] T-1 r1 applicable requirement excerpts[\s\S]*R-1 \(P-1[^)]*\): Add a CSV export to the reports page\n/);
  });
  // V5-05 #138 #448
  it('after a candidate change the earlier dispatch keeps its own candidate, so a mismatch with the current one is visible', async () => {
    const c = await setup();
    await plan(c);
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-1' });
    await step(c, 'old', cfg());
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-2' });
    await step(c, 'new', cfg());
    expect(statusOf(c, 'old').candidate).toBe('cand-1');
    expect(statusOf(c, 'new').candidate).toBe('cand-2');
    const { readPlan } = await import('../../template_project/.claude/ukit/runtime/mission/plan.mjs');
    expect(readPlan(c.projectRoot, c.missionId).candidate.id).toBe('cand-2');
  });
});

describe('seeded preset dispatches on every adapter', () => {
  // V5-05 #64
  it('an omp batch routes each assignment separately with its own role model and fallback provenance', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const config = cfg({ unavailable: { [pref]: 'capacity' } });
    await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'ob', session_id: c.sessionKey, ukit_harness: 'omp', tool_input: { tasks: [{ agent: 'feature-implementer', name: 'impl', task: TEXT.prompt, model: 'smol' }, { agent: 'bug-debugger', name: 'impl2', task: TEXT.prompt, model: 'slow' }] } } });
    const a = dispatchOf(c, 'ob:0'); const b = dispatchOf(c, 'ob:1');
    expect(a).toMatchObject({ engine: 'omp', data: { subagentType: 'feature-implementer', model: 'smol', requestedTier: 'lite', routeFallback: { from: pref, reason: 'capacity' } } });
    expect(b).toMatchObject({ engine: 'omp', data: { subagentType: 'bug-debugger', model: 'slow', requestedTier: 'smart', routeFallback: { from: pref, reason: 'capacity' } } });
  });
  // V5-05 #90
  it('a preset dispatch is attributed to the controller lease that admitted it and a foreign session is refused', async () => {
    const c = await setup('lead');
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'lead' });
    expect(lease).toMatchObject({ ok: true, generation: 1 });
    await step(c, 'own', cfg(), { tool_input: { ...TEXT, subagent_type: 'code-reviewer' } });
    expect(dispatchOf(c, 'own').data).toMatchObject({ subagentType: 'code-reviewer', controllerGeneration: 1 });
    const foreign = await dispatchStep({ projectRoot: c.projectRoot, config: cfg(), payload: { ...pay(c, 'foreign'), session_id: 'intruder', tool_input: { ...TEXT, subagent_type: 'code-reviewer' } } });
    expect(foreign.verdict.permissionDecisionReason).toMatch(/Another session holds the controller lease/);
    expect(events(c).some((e) => e.kind === 'dispatch' && e.data.toolUseId === 'foreign')).toBe(false);
  });
  // V5-05 #91
  it('a preset dispatch records its trigger input, the host return model and the slot side effect', async () => {
    const c = await setup();
    await step(c, 'rec', cfg(), { tool_input: { ...TEXT, subagent_type: 'feature-implementer', model: 'claude-sonnet-5' } });
    expect(dispatchOf(c, 'rec').data).toMatchObject({ description: 'fix typo in README', subagentType: 'feature-implementer', model: 'claude-sonnet-5', requestedTier: 'code' });
    expect(statusOf(c, 'rec').status).toBe('running');
    await post(c, 'rec', cfg(), { content: 'ok', model: 'claude-haiku-4-5' });
    expect(statusOf(c, 'rec')).toMatchObject({ status: 'completed', observedModel: 'claude-haiku-4-5', effectiveTier: 'lite' });
  });
  // V5-05 #88
  it('host failure shapes keep their meaning: a failure event or an error result ends failed, a plain result completes', async () => {
    const c = await setup();
    for (const id of ['f1', 'f2', 'f3', 'ok']) await step(c, id, cfg(), { tool_input: { ...TEXT, subagent_type: 'bug-debugger' } });
    await post(c, 'f1', cfg(), null, 'PostToolUseFailure', { error: 'boom' });
    await post(c, 'f2', cfg(), { is_error: true, content: 'x' });
    await post(c, 'f3', cfg(), { status: 'failed' });
    await post(c, 'ok', cfg(), { content: 'fine' });
    expect(['f1', 'f2', 'f3', 'ok'].map((id) => statusOf(c, id).status)).toEqual(['failed', 'failed', 'failed', 'completed']);
  });
  // V5-05 #95
  it('a payload shape the adapter cannot read is recorded as unknown-shape instead of a guessed preset', async () => {
    const c = await setup();
    await dispatchStep({ projectRoot: c.projectRoot, config: cfg(), payload: { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'odd', session_id: c.sessionKey, ukit_harness: 'omp', tool_input: { weird: 1 } } });
    expect(dispatchOf(c, 'odd')).toMatchObject({ engine: 'omp', data: { subagentType: 'unknown-shape' } });
    expect(dispatchOf(c, 'odd').data.lane).toBeUndefined();
  });
});
