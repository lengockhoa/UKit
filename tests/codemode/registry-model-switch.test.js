// Code Mode capability registry and model-switch scenarios (M01-M08, M20, M25-M28). Unit, deterministic clock, ~28 cases.
import './_env.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';

let root;
const T0 = 1_700_000_000_000;
const DAY = 86_400_000;
const obs = (o) => reg.observeModel({ projectRoot: root, sessionId: 's1', integration: 'claude', now: T0, ...o });
const cfg = (codeMode) => fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ codeMode }));
const key = (o) => reg.modelKeyOf({ integration: 'claude', ...o });
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-reg-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('model-switch scenarios', () => {
  it('M01 first observation: nothing to compare, identity observed', () => {
    const r = obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic' });
    expect(r).toMatchObject({ changed: false, previous: null, uncertain: false, current: { identity: 'observed', reportedModel: 'model-a', alias: 'sonnet' } });
  });
  it('M02 same model, rotated account: no change, same registry entry', () => {
    obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic', source: 'account-1' });
    const r = obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic', source: 'account-2', now: T0 + 1 });
    expect(r.changed).toBe(false);
    expect(reg.listEntries(root, { now: T0 + 2 })).toHaveLength(1);
  });
  it('M03 different model with a different alias: changed and certain', () => {
    obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic' });
    const r = obs({ reportedModel: 'model-b', alias: 'opus', provider: 'anthropic', now: T0 + 1 });
    expect(r).toMatchObject({ changed: true, uncertain: false, previous: { reportedModel: 'model-a' }, current: { reportedModel: 'model-b' } });
  });
  it('M04 provider switched with the model name unchanged: changed', () => {
    obs({ reportedModel: 'model-a', alias: 'x', provider: 'anthropic' });
    expect(obs({ reportedModel: 'model-a', alias: 'x', provider: 'bedrock', now: T0 + 1 }).changed).toBe(true);
  });
  it('M05 alias unchanged but the upstream model changed: changed and uncertain', () => {
    obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic' });
    const r = obs({ reportedModel: 'model-a2', alias: 'sonnet', provider: 'anthropic', now: T0 + 1 });
    expect(r).toMatchObject({ changed: true, uncertain: true });
  });
  it('M06 only the alias is known: alias-only identity, uncertain, never a reported model', () => {
    const r = obs({ alias: 'unic-code' });
    expect(r).toMatchObject({ uncertain: true, current: { identity: 'alias-only', reportedModel: null, alias: 'unic-code' } });
  });
  it('M07 identity disappears mid-session: not a change, but uncertain; the last known model stays as previous', () => {
    obs({ reportedModel: 'model-a', alias: 'sonnet' });
    const r = obs({ now: T0 + 1 });
    expect(r).toMatchObject({ changed: false, uncertain: true, current: { identity: 'unknown' }, previous: { reportedModel: 'model-a' } });
  });
  it('M08 conflicting reports in one observation: uncertain, no model invented', () => {
    const r = obs({ reportedModel: ['model-a', 'model-b'], alias: 'sonnet' });
    expect(r.uncertain).toBe(true);
    expect(r.current.reportedModel).toBeNull();
  });
  it('M20 sessions are isolated: one session switching does not change another', () => {
    obs({ sessionId: 'a', reportedModel: 'model-a', alias: 'x' });
    obs({ sessionId: 'b', reportedModel: 'model-b', alias: 'y' });
    expect(obs({ sessionId: 'a', reportedModel: 'model-a', alias: 'x', now: T0 + 1 }).changed).toBe(false);
  });
  it('M25 a switched-to model starts with no borrowed trust', () => {
    const a = key({ reportedModel: 'model-a', alias: 'a' });
    for (let i = 0; i < 5; i += 1) reg.recordCapability(root, a, { category: null, now: T0 + i });
    obs({ reportedModel: 'model-a', alias: 'a' });
    const b = obs({ reportedModel: 'model-b', alias: 'b', now: T0 + 9 });
    expect(reg.getEntry(root, b.key, { now: T0 + 10 }).counters.execTotal).toBe(0);
    expect(reg.getEntry(root, a, { now: T0 + 10 }).counters.execTotal).toBe(5);
  });
  it('M26 an unknown model is conservative until three successes', () => {
    const k = key({});
    expect(reg.trustOf(root, k, { now: T0 })).toMatchObject({ identity: 'unknown', conservative: true });
    reg.recordCapability(root, k, { category: null, now: T0 }); reg.recordCapability(root, k, { category: null, now: T0 + 1 });
    expect(reg.trustOf(root, k, { now: T0 + 2 }).conservative).toBe(true);
    reg.recordCapability(root, k, { category: null, now: T0 + 3 });
    expect(reg.trustOf(root, k, { now: T0 + 4 }).conservative).toBe(false);
  });
  it('M27 a failure resets the success streak and trust again', () => {
    const k = key({ alias: 'only-alias' });
    for (let i = 0; i < 3; i += 1) reg.recordCapability(root, k, { category: null, now: T0 + i });
    reg.recordCapability(root, k, { category: 'runtime-crash', now: T0 + 5 });
    expect(reg.trustOf(root, k, { now: T0 + 6 }).conservative).toBe(true);
  });
  it('M28 a verified (observed) model is not conservative', () => {
    obs({ reportedModel: 'model-a', alias: 'a', provider: 'p' });
    expect(reg.trustOf(root, key({ provider: 'p', reportedModel: 'model-a', alias: 'a' }), { now: T0 + 1 }).conservative).toBe(false);
  });
});

describe('fields, counters and probes', () => {
  it('keeps alias, reported model and verified capability separate', () => {
    obs({ reportedModel: 'model-a', alias: 'sonnet', provider: 'anthropic' });
    const k = key({ provider: 'anthropic', reportedModel: 'model-a', alias: 'sonnet' });
    reg.recordCapability(root, k, { category: null, durationMs: 40, now: T0 + 1 });
    const e = reg.getEntry(root, k, { now: T0 + 2 });
    expect([e.alias, e.reportedModel, e.identity, e.counters.execOk, e.counters.syntaxTotal]).toEqual(['sonnet', 'model-a', 'observed', 1, 1]);
    expect(reg.summarize(e)).toMatchObject({ execRate: 1, latencyP50: 40 });
  });
  it('counts syntax, args and exec separately and ignores infrastructure errors', () => {
    const k = key({ reportedModel: 'm', alias: 'a' });
    reg.recordCapability(root, k, { category: 'syntax', now: T0 });
    reg.recordCapability(root, k, { category: 'invalid-args', now: T0 + 1 });
    reg.recordCapability(root, k, { category: 'gateway', now: T0 + 2 });
    reg.recordCapability(root, k, { category: 'runtime-crash', fallback: true, now: T0 + 3 });
    const c = reg.getEntry(root, k, { now: T0 + 4 }).counters;
    expect(c).toMatchObject({ syntaxTotal: 3, syntaxOk: 2, argsTotal: 2, argsOk: 1, execTotal: 1, execOk: 0, fallbacks: 1 });
  });
  it('entries expire after the TTL (default 7 days) and a touch extends it', () => {
    obs({ reportedModel: 'model-a', alias: 'a' });
    const k = key({ reportedModel: 'model-a', alias: 'a' });
    expect(reg.getEntry(root, k, { now: T0 + 6 * DAY })).not.toBeNull();
    expect(reg.getEntry(root, k, { now: T0 + 7 * DAY + 1 })).toBeNull();
    reg.recordCapability(root, k, { category: null, now: T0 + 6 * DAY });
    expect(reg.getEntry(root, k, { now: T0 + 12 * DAY })).not.toBeNull();
  });
  it('a material config change invalidates the evidence; mode/enabled changes do not', () => {
    cfg({ enabled: true });
    obs({ reportedModel: 'model-a', alias: 'a' });
    cfg({ enabled: false, mode: 'prefer' });
    expect(reg.listEntries(root, { now: T0 + 1 })).toHaveLength(1);
    cfg({ enabled: true, budgets: { maxToolCalls: 50 } });
    expect(reg.listEntries(root, { now: T0 + 2 })).toHaveLength(0);
  });
  it('is bounded to 200 entries and evicts the least recently used', () => {
    for (let i = 0; i < 205; i += 1) reg.recordCapability(root, key({ reportedModel: `m${i}`, alias: 'a' }), { category: null, now: T0 + i });
    const all = reg.listEntries(root, { now: T0 + 300 });
    expect(all).toHaveLength(200);
    expect(all.some((e) => e.key.includes('|m0|'))).toBe(false);
    expect(all.some((e) => e.key.includes('|m204|'))).toBe(true);
  });
  it('needsProbe is advice only: it creates nothing and clears once evidence exists', () => {
    const k = key({});
    expect(reg.needsProbe(root, k, { now: T0 })).toMatchObject({ needed: true, reason: 'no-evidence', billable: true, requiresOwnerAuthorization: true });
    expect(reg.listEntries(root, { now: T0 })).toHaveLength(0);
    const k2 = key({ reportedModel: 'm', alias: 'a' });
    for (let i = 0; i < 3; i += 1) reg.recordCapability(root, k2, { category: null, now: T0 + i });
    expect(reg.needsProbe(root, k2, { now: T0 + 5 }).needed).toBe(false);
  });
  it('parseModelKey treats a free-form key as an alias, never as a verified model', () => {
    expect(reg.parseModelKey('unic-code')).toMatchObject({ identity: 'alias-only', reportedModel: null, alias: 'unic-code' });
    expect(reg.parseModelKey('unknown').identity).toBe('unknown');
  });
});

describe('credentials never stored', () => {
  // built at run time so no credential-shaped literal sits in the source file
  const bad = () => [
    `sk-${'ant-api03-'}${'abcdefghijklmnopqrstuvwxyz'}`, `${'Bearer'} abcdef`, `ghp_${'abcdefghijklmnopqrstuvwxyz0123456789'}`, `${'eyJ'}hbGciOiJIUzI1NiJ9`,
    'model?key=abc', 'https://user:pw@host/model', 'a'.repeat(36),
  ];
  it('drops credential-looking identity strings and never writes them to disk', () => {
    for (const value of bad()) {
      expect(reg.sanitizeIdentityField(value)).toBeNull();
      const r = obs({ reportedModel: value, alias: 'a', provider: value });
      expect(r.current.reportedModel).toBeNull();
      expect(r.current.provider).toBeNull();
    }
    const disk = fs.readFileSync(path.join(root, '.ukit/storage/codemode/registry.json'), 'utf8');
    for (const value of bad()) expect(disk).not.toContain(value);
  });
  it('keeps ordinary model names', () => {
    for (const v of ['claude-sonnet-4-5-20250929', 'gpt-5.1-codex', 'anthropic/claude-3.5-sonnet']) expect(reg.sanitizeIdentityField(v)).toBe(v);
  });
  it('an unknown model reaches decide but trips on its first technical failure', async () => {
    cfg({ enabled: true });
    expect((await policy.decide({ projectRoot: root, sessionId: 's', modelKey: 'unknown', now: T0 })).allow).toBe(true);
    policy.recordOutcome({ projectRoot: root, modelKey: 'unknown', category: 'runtime-crash', now: T0 });
    expect((await policy.decide({ projectRoot: root, sessionId: 's', modelKey: 'unknown', now: T0 + 1 })).allow).toBe(false);
  });
});
