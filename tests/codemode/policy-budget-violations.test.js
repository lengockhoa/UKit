// Code Mode budget-violation suspension + tracking/signatures (split from policy-breaker.test.js). Plan: unit, 13 cases, one temp project per case (removed in afterEach).
import './_env.js';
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

const cfgOf = () => ({ breaker: { threshold: 2, cooldownMs: 60_000, maxCooldownMs: 900_000 } });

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
