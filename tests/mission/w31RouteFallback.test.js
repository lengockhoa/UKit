// Wave 3 (N=1): V5-05 runtime fallback and constraints, proved on the pure decision and the real dispatch path
// (dispatchStep is the hook path; the Codex CLI `ukit mission dispatch start` reaches the same dispatchStart).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { resolveWorkerRoute, classifyRouteFailure, classifyCapacityFailure, observedUnavailable, routeIneligibility } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd, dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const TIERS = { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } };
const cfg = (rf, extra = {}) => ({ orchestration: { modelTiers: TIERS, routeFallback: rf, ...extra } });
const TEXT = { description: 'fix typo in README', prompt: 'Implement the change in app.js and add a unit test' };
const step = (c, id, config, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: TEXT, ...more } });
const post = (c, id, config, response) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: TEXT, tool_response: response } });
const events = (c) => readEvents(c.projectRoot, c.missionId);
const dispatchOf = (c, id) => events(c).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
async function preferredTier(c) { await step(c, 'probe', cfg({})); const t = dispatchOf(c, 'probe').data.tier; await post(c, 'probe', cfg({}), { content: 'ok' }); return t; }

describe('distinct reasons and constraints (pure decision)', () => {
  // V5-05 #202
  it('unavailable provider, capacity, unsupported model and permission denial resolve as distinct reasons', () => {
    const reasons = ['quota', 'capacity', 'missing-model', 'permission-denied'].map((r) => resolveWorkerRoute({ config: cfg({ unavailable: { code: r } }), tier: 'code' }).fallback.reason);
    expect(new Set(reasons).size).toBe(4);
    expect(reasons).toEqual(['quota', 'capacity', 'missing-model', 'permission-denied']);
    expect(classifyCapacityFailure('Error: insufficient_quota for this key')).toBe('quota');
    expect(classifyCapacityFailure('HTTP 529 overloaded_error')).toBe('capacity');
    expect(classifyRouteFailure('{"error":{"type":"model_not_found"}}')).toBe('missing-model');
    expect(classifyRouteFailure('API Error: 403 Forbidden permission_denied')).toBe('permission-denied');
    expect(classifyRouteFailure('EACCES: permission denied, open /tmp/x')).toBeNull();
    expect(resolveWorkerRoute({ config: cfg({ unavailable: { code: 'weird' } }), tier: 'code' }).fallback.reason).toBe('unavailable');
  });
  // V5-05 #205
  it('fallback preserves owner restrictions by tier, model id and omp role', () => {
    for (const p of [['smart', 'lite'], ['claude-opus-5', 'claude-haiku-4-5'], ['slow', 'smol']]) {
      const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, prohibited: p }), tier: 'code' });
      expect(r).toMatchObject({ ok: false, blocked: true, preferred: 'code' });
      expect(r.skipped.map((s) => s.reason)).toEqual(['capacity', 'prohibited', 'prohibited']);
    }
  });
  // V5-05 #405
  it('a prohibited option named as the recommended substitute never becomes the fallback', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'quota' }, prohibited: ['unic-smart'], substitute: { code: 'smart' } }), tier: 'code' });
    expect(r.tier).toBe('lite');
    expect(r.fallback.skipped).toContainEqual({ tier: 'smart', reason: 'prohibited' });
    const allowed = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'quota' }, substitute: { code: 'lite' } }), tier: 'code' });
    expect(allowed.tier).toBe('lite'); // the same recommendation is honoured when it is eligible
  });
  // V5-05 #127
  it('configured prohibited values stay distinct from temporary observed provider limits', () => {
    const now = 1_000_000;
    const observed = observedUnavailable([{ kind: 'route.unavailable', data: { tier: 'code', reason: 'capacity', until: now + 1000 } }], now);
    expect(routeIneligibility(cfg({ prohibited: ['code'] }), 'code', observed)).toBe('prohibited');
    expect(routeIneligibility(cfg({}), 'code', observed)).toBe('capacity');
    const later = observedUnavailable([{ kind: 'route.unavailable', data: { tier: 'code', reason: 'capacity', until: now + 1000 } }], now + 2000);
    expect(routeIneligibility(cfg({}), 'code', later)).toBeNull(); // the temporary limit expires
    expect(routeIneligibility(cfg({ prohibited: ['code'] }), 'code', later)).toBe('prohibited'); // the configured one does not
  });
  // V5-05 #125
  it('a stored previously valid preference whose capability changed is substituted without rewriting the setting', () => {
    const config = cfg({ substitute: { code: 'smart' } });
    const before = JSON.stringify(config);
    const observed = { code: { reason: 'missing-model', until: Date.now() + 60_000 } };
    const r = resolveWorkerRoute({ config, tier: 'code', observed });
    expect(r).toMatchObject({ ok: true, tier: 'smart', preferred: 'code', fallback: { reason: 'missing-model' } });
    expect(JSON.stringify(config)).toBe(before);
  });
  // V5-05 #214
  it('an eligible substitute is chosen for the worker while the Director keeps its route and authority', () => {
    const config = cfg({ unavailable: { smart: 'capacity' } });
    const worker = resolveWorkerRoute({ config, tier: 'smart' });
    const director = resolveWorkerRoute({ config, tier: 'smart', role: 'director' });
    expect(worker).toMatchObject({ ok: true, tier: 'code', substituted: true });
    expect(director).toMatchObject({ ok: true, tier: 'smart', substituted: false, directorRerouted: false });
  });
  // V5-05 #209
  it('fallback ends on an exact condition: cooldown expiry or a later route.available event', () => {
    const evs = [{ kind: 'route.unavailable', data: { tier: 'code', reason: 'quota', until: 5000 } }];
    expect(observedUnavailable(evs, 4999)).toEqual({ code: { reason: 'quota', until: 5000 } });
    expect(observedUnavailable(evs, 5000)).toEqual({});
    expect(observedUnavailable([...evs, { kind: 'route.available', data: { tier: 'code' } }], 1000)).toEqual({});
  });
});

describe('dispatch path (hook and Codex share dispatchStart)', () => {
  // V5-05 #345
  it('an unavailable lane takes an eligible alternate route or stays precisely blocked', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'alt', cfg({ unavailable: { [pref]: 'capacity' } }));
    const alt = dispatchOf(c, 'alt').data;
    expect(alt.tier).not.toBe(pref);
    expect(alt.routeFallback).toEqual({ from: pref, to: alt.tier, reason: 'capacity' });
    const res = await step(c, 'none', cfg({ unavailable: { lite: 'quota', code: 'quota', smart: 'quota' } }));
    expect(res.verdict.permissionDecision).toBe('deny');
    expect(dispatchOf(c, 'none').data.routeBlocked).toEqual({ preferred: pref, reason: 'quota' });
  });
  // V5-05 #402
  it('removing one configured worker route in a disposable fixture reroutes the next dispatch', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'removed', cfg({ prohibited: [TIERS[pref].genericModel] }));
    const d = dispatchOf(c, 'removed').data;
    expect(d.routeFallback).toMatchObject({ from: pref, reason: 'prohibited' });
    expect(d.tier).not.toBe(pref);
    expect(d.laneReason).toContain(`route-fallback ${pref}->${d.tier} (prohibited)`);
  });
  // V5-05 #346
  it('a substituted route does not expand the concurrency cap', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const config = cfg({ unavailable: { [pref]: 'capacity' } }, { maxConcurrentSubagents: 1 });
    const first = await step(c, 'a', config);
    expect(first.verdict?.permissionDecision).not.toBe('deny');
    const second = await step(c, 'b', config);
    expect(second.verdict.permissionDecision).toBe('deny');
    expect(dispatchOf(c, 'b').data).toMatchObject({ cap: 1, routeFallback: { from: pref } });
    expect(events(c).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'b').data.reason).toBe('over-cap');
  });
  // V5-05 #206
  it('a route-blocked assignment holds no slot, so independent assignments continue', async () => {
    const c = await setup();
    const blocked = cfg({ unavailable: { lite: 'quota', code: 'quota', smart: 'quota' } }, { maxConcurrentSubagents: 1 });
    expect((await step(c, 'blocked', blocked)).verdict.permissionDecision).toBe('deny');
    const other = await step(c, 'independent', cfg({}, { maxConcurrentSubagents: 1 }));
    expect(other.verdict?.permissionDecision).not.toBe('deny');
    const st = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(st.dispatches.find((x) => x.toolUseId === 'blocked').status).toBe('killed');
    expect(st.dispatches.find((x) => x.toolUseId === 'independent').status).toBe('running');
  });
  // V5-05 #147
  it('preferred and substituted dispatches share one Goal id and one worker count', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'p1', cfg({}, { maxConcurrentSubagents: 3 }));
    await step(c, 's1', cfg({ unavailable: { [pref]: 'quota' } }, { maxConcurrentSubagents: 3 }));
    await step(c, 'p2', cfg({}, { maxConcurrentSubagents: 3 }));
    const r = await step(c, 'over', cfg({ unavailable: { [pref]: 'quota' } }, { maxConcurrentSubagents: 3 }));
    expect(r.verdict.permissionDecision).toBe('deny');
    const ds = ['p1', 's1', 'p2'].map((id) => dispatchOf(c, id).data);
    expect(new Set(ds.map((d) => d.goalId)).size).toBe(1);
    expect(new Set(ds.map((d) => d.tier)).size).toBe(2);
  });
  // V5-05 #207
  it('a re-route is bound to the originally scoped task revision and the current Goal', async () => {
    const c = await setup();
    await feed(c, 'Add a CSV export to the reports page.');
    const pref = await preferredTier(c);
    await step(c, 'rr', cfg({ unavailable: { [pref]: 'capacity' } }));
    const d = dispatchOf(c, 'rr').data;
    expect(d.routeFallback.from).toBe(pref);
    expect(d).toMatchObject({ taskId: 'T-1', taskRevision: 1 });
    expect(d.goalId).toBe(goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId);
  });
  // V5-05 #212
  it('an in-flight substituted dispatch stays attributable to its session, engine and operation', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'own', cfg({ unavailable: { [pref]: 'capacity' } }), { ukit_harness: 'codex' });
    const ev = dispatchOf(c, 'own');
    expect(ev).toMatchObject({ sessionKey: c.sessionKey, engine: 'codex' });
    expect(ev.data.toolUseId).toBe('own');
    const foreign = await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'own', sessionKey: 'other-session', status: 'completed' });
    expect(foreign).toMatchObject({ ok: false, reason: 'unknown-dispatch' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'own').status).toBe('running');
  });
  // V5-05 #213
  it('records trigger, input, return value and side effects of observed fallback', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'f1', cfg({}));
    await dispatchStep({ projectRoot: c.projectRoot, config: cfg({}), payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'f1', session_id: c.sessionKey, tool_input: TEXT, error: 'API Error: 429 rate_limit_error' } });
    const un = events(c).find((e) => e.kind === 'route.unavailable');
    expect(un.data).toMatchObject({ tier: pref, reason: 'capacity', toolUseId: 'f1' });
    expect(un.data.until).toBeGreaterThan(Date.now());
    await step(c, 'f2', cfg({}));
    expect(dispatchOf(c, 'f2').data.routeFallback).toMatchObject({ from: pref, reason: 'capacity' });
    await post(c, 'f2', cfg({}), { content: 'done' });
    expect(events(c).some((e) => e.kind === 'route.available')).toBe(false); // success on the substitute does not clear pref
  });
  // V5-05 #148
  it('a success on the affected lane is the recovery condition that clears observed unavailability', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'x1', cfg({}));
    await dispatchStep({ projectRoot: c.projectRoot, config: cfg({}), payload: { hook_event_name: 'PostToolUseFailure', tool_name: 'Agent', tool_use_id: 'x1', session_id: c.sessionKey, tool_input: TEXT, error: 'insufficient_quota' } });
    await step(c, 'x2', cfg({}));
    expect(dispatchOf(c, 'x2').data.tier).not.toBe(pref); // substituted while the observation stands
    // a run that did reach the affected tier (direct dispatchStart, as the Codex CLI records it) completes
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'x3', tier: pref, description: 'probe' });
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'x3', sessionKey: c.sessionKey, status: 'completed' });
    expect(events(c).filter((e) => e.kind === 'route.available').map((e) => e.data.tier)).toEqual([pref]);
    await step(c, 'x4', cfg({}));
    expect(dispatchOf(c, 'x4').data.tier).toBe(pref);
    expect(dispatchOf(c, 'x4').data.routeFallback).toBeUndefined();
  });
  // V5-05 #406
  it('route provenance survives a rejoin that rebuilds state from the journal', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    await step(c, 'inflight', cfg({ unavailable: { [pref]: 'permission-denied' } }));
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), { force: true });
    const d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'inflight');
    expect(d.status).toBe('running');
    expect(d.routeFallback).toMatchObject({ from: pref, reason: 'permission-denied' });
    expect(d.tier).toBe(d.routeFallback.to);
  });
  // V5-05 #105
  it('the stored preference stays raw while the per-assignment fallback lives only on the dispatch', async () => {
    const c = await setup();
    const pref = await preferredTier(c);
    const stored = cfg({ substitute: { [pref]: pref === 'smart' ? 'code' : 'smart' } });
    fs.mkdirSync(path.join(c.projectRoot, '.ukit', 'storage'), { recursive: true });
    const file = path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
    fs.writeFileSync(file, JSON.stringify(stored));
    const before = fs.readFileSync(file, 'utf8');
    await step(c, 'tmp', { ...stored, orchestration: { ...stored.orchestration, routeFallback: { ...stored.orchestration.routeFallback, unavailable: { [pref]: 'quota' } } } });
    expect(dispatchOf(c, 'tmp').data.routeFallback.from).toBe(pref);
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    await step(c, 'next', stored);
    expect(dispatchOf(c, 'next').data.tier).toBe(pref);
  });
});
