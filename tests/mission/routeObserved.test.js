// V5-05 observed route availability: quota/capacity failures on dispatch end mark the tier unavailable for a cooldown.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { resolveWorkerRoute, classifyCapacityFailure, observedUnavailable, routeCooldownMs } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

afterEach(() => { vi.useRealTimers(); cleanRoots(); });

describe('classifyCapacityFailure', () => {
  it.each([['HTTP 429 Too Many Requests', 'capacity'], ['API rate limit reached', 'capacity'], ['Overloaded_error', 'capacity'], ['You exceeded your quota', 'quota'], ['usage limit reached', 'quota']])('%s -> %s', (t, r) => {
    expect(classifyCapacityFailure(t)).toBe(r);
  });
  it('ordinary failures are not classified', () => {
    expect(classifyCapacityFailure('TypeError: x is undefined at line 4290')).toBeNull();
    expect(classifyCapacityFailure('')).toBeNull();
  });
});

describe('observed availability (pure)', () => {
  const ev = (kind, data) => ({ kind, data });
  it('unexpired entry makes the tier ineligible; expired one returns the preferred route', () => {
    const events = [ev('route.unavailable', { tier: 'code', reason: 'quota', until: 1000 })];
    expect(resolveWorkerRoute({ tier: 'code', observed: observedUnavailable(events, 500) })).toMatchObject({ tier: 'smart', substituted: true, fallback: { reason: 'quota' } });
    expect(resolveWorkerRoute({ tier: 'code', observed: observedUnavailable(events, 1000) })).toMatchObject({ tier: 'code', substituted: false });
  });
  it('route.available clears; static config merges; prohibited still wins; Director untouched', () => {
    const obs = observedUnavailable([ev('route.unavailable', { tier: 'code', reason: 'capacity', until: 9e12 }), ev('route.available', { tier: 'code' })]);
    expect(obs).toEqual({});
    const live = { code: { reason: 'capacity', until: 9e12 } };
    const cfg = { orchestration: { routeFallback: { unavailable: { smart: 'quota' }, prohibited: ['lite'] } } };
    expect(resolveWorkerRoute({ config: cfg, tier: 'code', observed: live })).toMatchObject({ ok: false, blocked: true });
    expect(resolveWorkerRoute({ tier: 'code', role: 'director', observed: live })).toMatchObject({ tier: 'code', substituted: false });
  });
  it('cooldown default 15 min, configurable', () => {
    expect(routeCooldownMs(null)).toBe(15 * 60 * 1000);
    expect(routeCooldownMs({ orchestration: { routeCooldownMs: 5000 } })).toBe(5000);
  });
});

describe('config validation', () => {
  it('rejects a non-positive routeCooldownMs', () => {
    expect(JSON.stringify(validateRuntimeConfig({ orchestration: { routeCooldownMs: -1 } }))).toContain('orchestration.routeCooldownMs');
  });
});

describe('dispatch wiring (hook path + CLI path)', () => {
  const pre = (c, id) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: 'fix typo in README', prompt: 'Implement the change in app.js and add a unit test' } } });
  const post = (c, id, extra) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ...extra } });
  const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id)?.data;
  const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
  const end = (c, id, status, extra = {}) => dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: id, status, sessionKey: c.sessionKey, force: true, ...extra });

  it('hook path: 429 failure records route.unavailable, next dispatch is substituted', async () => {
    const c = await setup();
    await pre(c, 'a');
    const pref = dispatchOf(c, 'a').tier;
    await post(c, 'a', { hook_event_name: 'PostToolUseFailure', error: 'API Error: 429 rate limit exceeded' });
    const u = kinds(c, 'route.unavailable');
    expect(u).toHaveLength(1);
    expect(u[0].data).toMatchObject({ tier: pref, reason: 'capacity' });
    expect(u[0].data.until).toBeGreaterThan(Date.now() + 14 * 60 * 1000);
    await pre(c, 'b');
    expect(dispatchOf(c, 'b').routeFallback).toMatchObject({ from: pref, reason: 'capacity' });
  });
  it('an ordinary failure records nothing', async () => {
    const c = await setup();
    await pre(c, 'a');
    await post(c, 'a', { hook_event_name: 'PostToolUseFailure', error: 'assertion failed' });
    expect(kinds(c, 'route.unavailable')).toHaveLength(0);
  });
  it('CLI path: cooldown expiry returns to the preferred route', async () => {
    const c = await setup();
    await pre(c, 'a');
    const pref = dispatchOf(c, 'a').tier;
    await end(c, 'a', 'failed', { resultText: 'Your usage limit was reached', cooldownMs: 1500 });
    expect(kinds(c, 'route.unavailable')[0].data).toMatchObject({ tier: pref, reason: 'quota' });
    await pre(c, 'b');
    expect(dispatchOf(c, 'b').tier).not.toBe(pref);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 1600); // past the 1500 ms cooldown without a real wait
    await pre(c, 'c');
    expect(dispatchOf(c, 'c').tier).toBe(pref);
  });
  it('a successful dispatch on the tier clears an unexpired marker', async () => {
    const c = await setup();
    await pre(c, 'a');
    await pre(c, 'y'); // in flight on the same tier before the marker lands
    const pref = dispatchOf(c, 'a').tier;
    expect(dispatchOf(c, 'y').tier).toBe(pref);
    await end(c, 'a', 'failed', { resultText: 'quota exceeded', cooldownMs: 600000 });
    await pre(c, 'b');
    expect(dispatchOf(c, 'b').tier).not.toBe(pref);
    await end(c, 'y', 'completed');
    expect(kinds(c, 'route.available')).toHaveLength(1);
    await pre(c, 'c');
    expect(dispatchOf(c, 'c').tier).toBe(pref);
  });
  it.each([['model_not_found: the model does not exist', 'missing-model'], ['HTTP 403 Forbidden', 'permission-denied']])('%s records route.unavailable %s but opens no quota delay', async (text, reason) => {
    const c = await setup();
    await pre(c, 'a');
    const pref = dispatchOf(c, 'a').tier;
    await end(c, 'a', 'failed', { resultText: text, cooldownMs: 600000 });
    expect(kinds(c, 'route.unavailable')[0].data).toMatchObject({ tier: pref, reason });
    expect(kinds(c, 'delay.start')).toHaveLength(0);
    await pre(c, 'b');
    expect(dispatchOf(c, 'b').routeFallback).toMatchObject({ from: pref, reason });
  });
  it('a quota failure still opens a delay', async () => {
    const c = await setup();
    await pre(c, 'a');
    await end(c, 'a', 'failed', { resultText: 'quota exceeded', cooldownMs: 600000 });
    expect(readEvents(c.projectRoot, c.missionId).some((e) => /delay/.test(e.kind))).toBe(true);
  });
});
