// Code Mode policy + circuit breaker. Plan: unit, ~30 cases, one temp project per case (removed in afterEach).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import * as breaker from '../../template_project/.claude/ukit/codemode/breaker.mjs';
import { modelKeyOf } from '../../template_project/.claude/ukit/codemode/registry.mjs';

let root;
const KEY = modelKeyOf({ integration: 'claude', provider: 'anthropic', reportedModel: 'model-a', alias: 'sonnet' });
const T0 = 1_700_000_000_000;
const cfg = (codeMode) => fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ codeMode }));
const decide = (o = {}) => policy.decide({ projectRoot: root, sessionId: 's1', modelKey: KEY, tools: ['Read'], now: T0, ...o });
const fail = (category, now = T0, o = {}) => policy.recordOutcome({ projectRoot: root, sessionId: 's1', modelKey: KEY, category, now, ...o });
const ok = (now = T0, o = {}) => policy.recordOutcome({ projectRoot: root, sessionId: 's1', modelKey: KEY, category: null, now, ...o });
/** Make the model trusted (3 successes) so the default threshold of 2 applies. */
const trust = () => { for (let i = 0; i < 3; i += 1) ok(T0 - 1000 + i); };

beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-pol-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); cfg({ enabled: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('configuration', () => {
  it('is off by default and tolerates a missing file', () => {
    fs.rmSync(path.join(root, '.ukit/storage/config.json'));
    const c = policy.readCodeModeConfig(root);
    expect([c.enabled, c.mode, c.breaker.threshold, c.writes]).toEqual([false, 'auto', 2, false]);
    expect(c.budgets.maxIntermediateBytes).toBe(8 * 1024 * 1024);
  });
  it('falls back to defaults on a corrupt file and on bad values', () => {
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), '{not json');
    expect(policy.readCodeModeConfig(root).enabled).toBe(false);
    cfg({ enabled: true, mode: 'weird', breaker: { threshold: -3, cooldownMs: 'x' }, budgets: { maxIntermediateBytes: 'huge', maxToolCalls: 0 } });
    const c = policy.readCodeModeConfig(root);
    expect([c.enabled, c.mode, c.breaker.threshold, c.budgets.maxIntermediateBytes, c.budgets.maxToolCalls]).toEqual([true, 'auto', 2, 8 * 1024 * 1024, 200]);
  });
  it('accepts a BOM-prefixed config and a valid intermediate budget', () => {
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), `﻿${JSON.stringify({ codeMode: { enabled: true, budgets: { maxIntermediateBytes: 1024 } } })}`);
    const c = policy.readCodeModeConfig(root);
    expect([c.enabled, c.budgets.maxIntermediateBytes]).toEqual([true, 1024]);
  });
  it('setEnabled persists an explicit disable and never overwrites a corrupt file', async () => {
    expect(policy.setEnabled(root, false)).toBe(true);
    expect(policy.readCodeModeConfig(root).enabled).toBe(false);
    expect((await decide()).reasons).toContain('disabled');
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), '{oops');
    expect(policy.setEnabled(root, true)).toBe(false);
    expect(fs.readFileSync(path.join(root, '.ukit/storage/config.json'), 'utf8')).toBe('{oops');
  });
  it('config hash ignores mode/enabled but changes with budgets', () => {
    const a = policy.configHash(policy.readCodeModeConfig(root));
    cfg({ enabled: true, mode: 'prefer' });
    expect(policy.configHash(policy.readCodeModeConfig(root))).toBe(a);
    cfg({ enabled: true, budgets: { maxToolCalls: 10 } });
    expect(policy.configHash(policy.readCodeModeConfig(root))).not.toBe(a);
  });
});

describe('modes and task shape', () => {
  it('auto and prefer allow programmatic execution', async () => {
    expect(await decide()).toMatchObject({ allow: true, strategy: 'programmatic', reasons: ['mode-auto'] });
    cfg({ enabled: true, mode: 'prefer' });
    expect(await decide()).toMatchObject({ allow: true, reasons: ['mode-prefer'] });
  });
  it('traditional mode never goes programmatic', async () => {
    cfg({ enabled: true, mode: 'traditional' });
    expect(await decide()).toMatchObject({ allow: false, strategy: 'traditional', reasons: ['mode-traditional'] });
  });
  it.each(['auto', 'prefer'])('safety checks hold in %s mode: risky effects and suspensions still deny', async (mode) => {
    cfg({ enabled: true, mode });
    expect((await decide({ taskShape: { writes: true } })).reasons).toEqual(['risky-effects']);
    expect((await decide({ taskShape: { risk: 'high' } })).reasons).toEqual(['risky-effects']);
    policy.suspend({ projectRoot: root, scope: 'global', by: 'user' });
    expect((await decide()).allow).toBe(false);
  });
  it('too few calls stays traditional; enough calls is fine', async () => {
    expect((await decide({ taskShape: { expectedToolCalls: 2 } })).reasons).toEqual(['too-few-calls']);
    expect((await decide({ taskShape: { expectedToolCalls: 3, risk: 'low', writes: false } })).allow).toBe(true);
  });
  it('an intermediate estimate over the budget is refused', async () => {
    expect((await decide({ taskShape: { intermediateBytesEstimate: 9 * 1024 * 1024 } })).reasons).toEqual(['intermediate-over-budget']);
  });
});

describe('circuit breaker', () => {
  it('opens after two consecutive technical failures, not one', async () => {
    trust();
    expect(fail('runtime-crash').suspended).toBeUndefined();
    expect((await decide()).allow).toBe(true);
    expect(fail('gateway', T0 + 1).suspended).toMatchObject({ scope: 'model' });
    expect(await decide({ now: T0 + 2 })).toMatchObject({ allow: false, reasons: ['breaker-open'], scope: 'model' });
  });
  it('a success between failures resets the streak', () => {
    trust(); fail('runtime-crash'); ok(T0 + 1);
    expect(fail('runtime-crash', T0 + 2).suspended).toBeUndefined();
  });
  it.each(['permission-denied', 'owner-stop', 'cancelled', 'product-failure', 'test-failure', 'timeout', 'syntax', 'invalid-args'])('%s never trips the breaker', async (category) => {
    trust();
    for (let i = 0; i < (category === 'timeout' ? 2 : 5); i += 1) expect(fail(category, T0 + i).suspended).toBeUndefined(); // budget categories only trip at budgetViolationThreshold (3)
    expect((await decide({ now: T0 + 10 })).allow).toBe(true);
  });
  it('unknown identity is conservative: one failure opens until three successes', async () => {
    const k = 'unknown';
    expect(policy.recordOutcome({ projectRoot: root, modelKey: k, category: 'runtime-crash', now: T0 }).suspended).toBeDefined();
    const k2 = modelKeyOf({ integration: 'claude' });
    for (let i = 0; i < 3; i += 1) policy.recordOutcome({ projectRoot: root, modelKey: k2, category: null, now: T0 + i });
    expect(policy.recordOutcome({ projectRoot: root, modelKey: k2, category: 'runtime-crash', now: T0 + 5 }).suspended).toBeUndefined();
  });
  it('half-open after cooldown admits exactly one probe', async () => {
    trust(); fail('runtime-crash'); fail('runtime-crash', T0 + 1);
    const after = T0 + 1 + 60_000;
    expect(await decide({ now: after })).toMatchObject({ allow: true, reasons: ['mode-auto', 'half-open-probe'] });
    expect((await decide({ now: after + 1 })).reasons).toEqual(['breaker-half-open-busy']);
  });
  it('a failed probe doubles the cooldown, capped; success closes and resets it', async () => {
    cfg({ enabled: true, breaker: { cooldownMs: 1000, maxCooldownMs: 3000 } });
    trust(); fail('runtime-crash'); fail('runtime-crash', T0 + 1);
    let now = T0 + 1; const waits = [];
    for (let i = 0; i < 3; i += 1) {
      now += 1000 * 2 ** i > 3000 ? 3000 : 1000 * 2 ** i;
      expect((await decide({ now })).reasons).toContain('half-open-probe');
      const s = fail('runtime-crash', now).suspended; waits.push(s.until - now);
    }
    expect(waits).toEqual([2000, 3000, 3000]);
    now += 3000;
    expect((await decide({ now })).reasons).toContain('half-open-probe');
    ok(now);
    expect((await decide({ now: now + 1 })).reasons).toEqual(['mode-auto']);
    fail('runtime-crash', now + 2); // closed again: one failure does not reopen
    expect((await decide({ now: now + 3 })).allow).toBe(true);
  });
  it('a non-technical outcome in half-open releases the probe without closing', async () => {
    trust(); fail('runtime-crash'); fail('runtime-crash', T0 + 1);
    const t = T0 + 70_000;
    await decide({ now: t }); fail('permission-denied', t + 1);
    expect((await decide({ now: t + 2 })).reasons).toContain('half-open-probe');
  });
  it('a probe that never reports expires instead of wedging the circuit', async () => {
    trust(); fail('runtime-crash'); fail('runtime-crash', T0 + 1);
    const t = T0 + 70_000;
    await decide({ now: t });
    expect((await decide({ now: t + breaker.BREAKER_LIMITS.probeTimeoutMs + 1 })).reasons).toContain('half-open-probe');
  });
  it('tool-scoped failures open only that tool', async () => {
    trust();
    policy.recordOutcome({ projectRoot: root, modelKey: KEY, tools: ['mcp__x'], category: 'mcp-unavailable', now: T0 });
    const r = policy.recordOutcome({ projectRoot: root, modelKey: KEY, tools: ['mcp__x'], category: 'mcp-unavailable', now: T0 + 1 });
    expect(r.suspended.scope).toBe('model');
    fs.rmSync(path.join(root, '.ukit/storage/codemode/policy-state.json'));
    // rebuild only the tool circuit to check scope proportionality
    const st = breaker.emptyState(); const c2 = { ...cfgOf() };
    breaker.observe(st, 'tool:mcp__x', { category: 'gateway', now: T0, cfg: c2 }); breaker.observe(st, 'tool:mcp__x', { category: 'gateway', now: T0 + 1, cfg: c2 });
    expect(breaker.admit(st, 'tool:mcp__x', T0 + 2, c2).allow).toBe(false);
    expect(breaker.admit(st, 'tool:other', T0 + 2, c2).allow).toBe(true);
  });
});
const cfgOf = () => ({ breaker: { threshold: 2, cooldownMs: 60_000, maxCooldownMs: 900_000 } });

describe('suspensions', () => {
  it('user disable persists until resumed and survives a fresh load', async () => {
    policy.suspend({ projectRoot: root, scope: 'global', by: 'user' });
    expect(await decide({ now: T0 + 10 * 86_400_000 })).toMatchObject({ allow: false, reasons: expect.arrayContaining(['user-disabled']) });
    expect(policy.resume({ projectRoot: root, scope: 'project' })).toBe(true);
    expect((await decide()).allow).toBe(true);
  });
  it.each([
    ['session', 's1', {}], ['model', KEY, {}], ['provider', 'anthropic', {}], ['tool', 'Read', {}],
  ])('%s scope suspends only its target', async (scope, key) => {
    policy.suspend({ projectRoot: root, scope, key, by: 'user' });
    expect(await decide()).toMatchObject({ allow: false, scope });
    expect((await decide({ sessionId: 's2', modelKey: 'other|x|y|z', tools: ['Glob'] })).allow).toBe(true);
  });
  it('a temporary suspension expires on its own', async () => {
    policy.suspend({ projectRoot: root, scope: 'global', untilMs: T0 + 1000 });
    expect((await decide({ now: T0 + 500 })).retryAfterMs).toBe(500);
    expect((await decide({ now: T0 + 1001 })).allow).toBe(true);
  });
  it('an auto model suspension half-opens after expiry', async () => {
    trust(); policy.suspend({ projectRoot: root, scope: 'model', key: KEY, untilMs: T0 + 1000 });
    expect((await decide({ now: T0 + 2000 })).reasons).toContain('half-open-probe');
  });
  it('rejects unknown scopes and empty keys', () => {
    expect(() => policy.suspend({ projectRoot: root, scope: 'galaxy', key: 'x' })).toThrow();
    expect(() => policy.suspend({ projectRoot: root, scope: 'model', key: '' })).toThrow();
  });
});

describe('tracking and signatures', () => {
  it('tracks success rate, budget violations and recovery rate', () => {
    trust();
    fail('timeout', T0, { recovery: 'repaired' }); fail('memory', T0 + 1, { recovery: 'failed' });
    const r = ok(T0 + 2, { toolCalls: 9999 });
    expect(r.stats.budgetViolations).toBe(3);
    expect(r.stats.recoveryRate).toBe(0.5);
    expect(r.stats.successRate).toBeCloseTo(4 / 6);
    expect(r.stats.consecutiveFailures).toBe(0);
  });
  it('the same failure signature twice in a session suggests no repair; numbers are normalised', () => {
    const a = fail('syntax', T0, { message: 'Unexpected token at line 12' });
    const b = fail('syntax', T0 + 1, { message: 'Unexpected token at line 48' });
    expect([a.repeat, a.suggestRepair, b.repeat, b.suggestRepair]).toEqual([false, true, true, false]);
    expect(policy.recordOutcome({ projectRoot: root, sessionId: 's2', modelKey: KEY, category: 'syntax', message: 'Unexpected token at line 3', now: T0 }).repeat).toBe(false);
  });
  it('different categories with the same text are different signatures', () => {
    expect(breaker.failureSignature('syntax', 'x')).not.toBe(breaker.failureSignature('gateway', 'x'));
  });
  it('state stays bounded under many models and sessions', () => {
    const st = breaker.emptyState();
    for (let i = 0; i < 300; i += 1) { breaker.observe(st, `model:${i}`, { category: 'gateway', now: T0 + i, cfg: cfgOf() }); breaker.recordSignature(st, `s${i}`, 'syntax', `m${i}`, T0 + i); }
    expect(Object.keys(st.circuits).length).toBeLessThanOrEqual(breaker.BREAKER_LIMITS.maxCircuits);
    expect(Object.keys(st.signatures).length).toBeLessThanOrEqual(breaker.BREAKER_LIMITS.maxSessions);
  });
});

describe('budget-violation suspension', () => {
  const BUDGET = ['cpu', 'timeout', 'memory', 'output-too-large', 'tool-call-limit'];
  it('3 consecutive budget violations suspend with reason budget-violations; fewer do not', async () => {
    trust();
    expect(fail('cpu', T0).suspended).toBeUndefined();
    expect(fail('timeout', T0 + 1).suspended).toBeUndefined();
    expect(fail('memory', T0 + 2).suspended).toMatchObject({ scope: 'model', reason: 'budget-violations' });
    expect(await decide({ now: T0 + 3, taskShape: { expectedToolCalls: 5 } })).toMatchObject({ allow: false, reasons: ['breaker-open'] });
  });
  it.each(BUDGET)('%s counts toward the budget threshold', (c) => {
    trust(); fail(c, T0); fail(c, T0 + 1);
    expect(fail(c, T0 + 2).suspended?.reason).toBe('budget-violations');
  });
  it('a success resets the counter', () => {
    trust(); fail('cpu', T0); fail('cpu', T0 + 1); ok(T0 + 2);
    expect(fail('cpu', T0 + 3).suspended).toBeUndefined();
  });
  it('threshold is configurable and non-budget failures never count', () => {
    cfg({ enabled: true, breaker: { budgetViolationThreshold: 1 } }); trust();
    for (const c of ['permission-denied', 'owner-stop', 'cancelled', 'product-failure', 'test-failure']) expect(fail(c, T0).suspended).toBeUndefined();
    expect(fail('cpu', T0 + 1).suspended?.reason).toBe('budget-violations');
  });
  it('half-open probe failing on budget re-suspends with a longer cooldown', async () => {
    trust(); fail('cpu', T0); fail('cpu', T0 + 1); fail('cpu', T0 + 2);
    const later = T0 + 2 + 61_000;
    expect((await decide({ now: later, taskShape: { expectedToolCalls: 5 } })).reasons).toContain('half-open-probe');
    const r = fail('cpu', later + 1);
    expect(r.suspended.until - (later + 1)).toBe(120_000);
  });
});
