// V5-05 runtime fallback: pure decision + dispatch wiring (hook path shared by the Codex CLI `ukit mission dispatch start`).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { resolveWorkerRoute, classifyRouteFailure, classifyCapacityFailure } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const cfg = (rf) => ({ orchestration: { modelTiers: { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } }, routeFallback: rf } });

describe('resolveWorkerRoute (pure)', () => {
  it('available preferred route is kept', () => {
    expect(resolveWorkerRoute({ config: cfg({}), tier: 'code' })).toMatchObject({ ok: true, tier: 'code', substituted: false });
  });
  it.each(['capacity', 'quota', 'missing-model', 'permission-denied'])('unavailable (%s) -> nearest higher substitute with provenance', (reason) => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: reason } }), tier: 'code' });
    expect(r).toMatchObject({ ok: true, tier: 'smart', substituted: true, fallback: { from: 'code', to: 'smart', reason } });
  });
  it('falls to a lower tier when higher ones are out', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { smart: 'quota' } }), tier: 'smart' });
    expect(r).toMatchObject({ tier: 'code', substituted: true });
  });
  it('a prohibited route is never chosen (by tier, model id or omp role)', () => {
    for (const p of ['smart', 'claude-opus-5', 'unic-smart', 'slow']) {
      const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, prohibited: [p] }), tier: 'code' });
      expect(r.tier).toBe('lite');
      expect(r.fallback.skipped.find((s) => s.tier === 'smart').reason).toBe('prohibited');
    }
  });
  it('a prohibited preferred route is substituted, reason prohibited', () => {
    expect(resolveWorkerRoute({ config: cfg({ prohibited: ['code'] }), tier: 'code' }).fallback).toMatchObject({ from: 'code', reason: 'prohibited' });
  });
  it('the Director is never rerouted', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { smart: 'capacity' }, prohibited: ['smart'] }), tier: 'smart', role: 'director' });
    expect(r).toMatchObject({ ok: true, tier: 'smart', substituted: false, directorRerouted: false });
  });
  it('restored capacity returns to the preferred route (stateless)', () => {
    const down = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' } }), tier: 'code' });
    const up = resolveWorkerRoute({ config: cfg({ unavailable: {} }), tier: 'code' });
    expect([down.tier, up.tier]).toEqual(['smart', 'code']);
  });
  it('no eligible route -> explicit blocked result', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { lite: 'quota', code: 'capacity' }, prohibited: ['smart'] }), tier: 'code' });
    expect(r).toMatchObject({ ok: false, blocked: true, preferred: 'code', reason: 'capacity' });
    expect(r.tier).toBeUndefined();
  });
});

describe('dispatch wiring', () => {
  const step = (c, id, config) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: 'fix typo in README', prompt: 'Implement the change in app.js and add a unit test' } } });
  const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;

  it('records substitute provenance, later dispatch returns to preferred, in-flight keeps provenance', async () => {
    const c = await setup();
    await step(c, 'base', cfg({}));
    const pref = dispatchOf(c, 'base').tier;
    expect(pref).toBeTruthy();
    expect(dispatchOf(c, 'base').routeFallback).toBeUndefined();
    await step(c, 'down', cfg({ unavailable: { [pref]: 'capacity' } }));
    const d = dispatchOf(c, 'down');
    expect(d.routeFallback).toMatchObject({ from: pref, reason: 'capacity' });
    expect(d.tier).toBe(d.routeFallback.to);
    expect(d.tier).not.toBe(pref);
    await step(c, 'up', cfg({}));
    expect(dispatchOf(c, 'up').tier).toBe(pref);
    expect(dispatchOf(c, 'down').routeFallback.from).toBe(pref); // earlier dispatch keeps its provenance
  });
  it('no eligible route denies the dispatch, records it closed, never silently picks', async () => {
    const c = await setup();
    await step(c, 'base', cfg({}));
    const pref = dispatchOf(c, 'base').tier;
    const all = Object.fromEntries(['lite', 'code', 'smart'].map((t) => [t, 'quota']));
    const res = await step(c, 'blocked', cfg({ unavailable: all }));
    expect(res.verdict.permissionDecision).toBe('deny');
    expect(res.verdict.permissionDecisionReason).toContain('No eligible worker route');
    expect(dispatchOf(c, 'blocked').routeBlocked).toMatchObject({ preferred: pref, reason: 'quota' });
    const end = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'blocked');
    expect(end.data.reason).toBe('route-blocked');
  });
});

describe('classifyRouteFailure', () => {
  it.each([
    ['{"error":{"code":"model_not_found"}}', 'missing-model'],
    ['The model claude-x does not exist', 'missing-model'],
    ['model gpt-9 not found', 'missing-model'],
    ['HTTP 403 Forbidden', 'permission-denied'],
    ['permission denied for this deployment', 'permission-denied'],
    ['You are not allowed to use this tier', 'permission-denied'],
  ])('%s -> %s', (t, r) => { expect(classifyRouteFailure(t)).toBe(r); });
  it('ordinary or local failures are not classified; capacity stays with the capacity classifier', () => {
    expect(classifyRouteFailure('')).toBeNull();
    expect(classifyRouteFailure('EACCES: permission denied, open /tmp/x')).toBeNull();
    expect(classifyRouteFailure('TypeError: x is undefined at line 4030')).toBeNull();
    expect(classifyRouteFailure('429 rate limit')).toBeNull();
    expect(classifyCapacityFailure('model_not_found')).toBeNull();
  });
  it.each([
    'Error at src/app.js:403:12',
    'test failed: expected 403 got 200',
    'Write not allowed outside the worktree',
    'the model output is unavailable',
    'bash: ./run.sh: Permission denied',
    'AssertionError: expected status 403 but received 200',
    'expected response code 403',
    'HTTP 403 (test expects 200)',
  ])('ordinary text is never a route failure: %s', (t) => { expect(classifyRouteFailure(t)).toBeNull(); });
});
