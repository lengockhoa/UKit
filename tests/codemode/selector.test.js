// Code Mode selector (policy.decide): real prefer mode, hybrid strategy, task-shape / load / deadline / authorization inputs,
// suspension scopes and refusal reasons in telemetry. One temp project + isolated HOME per case. ~24 cases.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import { modelKeyOf } from '../../template_project/.claude/ukit/codemode/registry.mjs';
import { readTelemetry } from '../../template_project/.claude/ukit/codemode/telemetry.mjs';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { cleanTemp, mkProject, writeSettings } from './_helpers.js';

afterEach(cleanTemp);

const T0 = 1_700_000_000_000;
function project(codeMode = {}) {
  const p = mkProject({ '.ukit/storage/config.json': JSON.stringify({ codeMode: { enabled: true, ...codeMode } }) });
  const decide = (o = {}) => policy.decide({ projectRoot: p.root, sessionId: 's1', tools: ['read'], now: T0, env: p.env, ...o });
  return { ...p, decide };
}
const reasons = async (p, o) => (await p.decide(o)).reasons;

describe('auto versus prefer', () => {
  it('auto refuses 2 expected calls; prefer admits them', async () => {
    const auto = project({ mode: 'auto' }); const prefer = project({ mode: 'prefer' });
    expect(await reasons(auto, { taskShape: { expectedToolCalls: 2 } })).toEqual(['too-few-calls']);
    expect(await prefer.decide({ taskShape: { expectedToolCalls: 2 } })).toMatchObject({ allow: true, reasons: ['mode-prefer'] });
  });
  it('prefer still refuses a single call', async () => {
    expect(await reasons(project({ mode: 'prefer' }), { taskShape: { expectedToolCalls: 1 } })).toEqual(['too-few-calls']);
  });
  it.each([['auto'], ['prefer']])('%s: high risk and plain writes are refused as risky-effects', async (mode) => {
    const p = project({ mode });
    expect(await reasons(p, { taskShape: { risk: 'high', expectedToolCalls: 9 } })).toEqual(['risky-effects']);
    expect(await reasons(p, { taskShape: { writes: true, expectedToolCalls: 9 } })).toEqual(['risky-effects']);
  });
  it('auto defers to a native alternative (for example query-index); prefer does not', async () => {
    const shape = { nativeAlternative: 'query-index', expectedToolCalls: 6 };
    expect(await reasons(project({ mode: 'auto' }), { taskShape: shape })).toEqual(['native-alternative']);
    expect((await project({ mode: 'prefer' }).decide({ taskShape: shape })).allow).toBe(true);
  });
  it('traditional mode never selects a program', async () => {
    expect(await reasons(project({ mode: 'traditional' }), { taskShape: { expectedToolCalls: 50 } })).toEqual(['mode-traditional']);
  });
});

describe('hybrid strategy', () => {
  it('a task mixing reads and writes runs as hybrid (reads in a program, writes ordinary)', async () => {
    const d = await project({ mode: 'auto' }).decide({ taskShape: { reads: true, writes: true, expectedToolCalls: 5 } });
    expect(d).toMatchObject({ allow: true, strategy: 'hybrid' });
    expect(d.reasons).toContain('hybrid-writes-outside-program');
  });
  it('a read-only task stays programmatic', async () => {
    expect((await project().decide({ taskShape: { reads: true, expectedToolCalls: 5 } })).strategy).toBe('programmatic');
  });
  it('high risk is never hybrid', async () => {
    expect(await reasons(project(), { taskShape: { reads: true, writes: true, risk: 'high', expectedToolCalls: 5 } })).toEqual(['risky-effects']);
  });
});

describe('selector inputs', () => {
  it('refuses a low-reduction task (result about as big as the inputs)', async () => {
    const p = project();
    expect(await reasons(p, { taskShape: { intermediateBytesEstimate: 1000, expectedResultBytes: 900, expectedToolCalls: 5 } })).toEqual(['low-reduction']);
    expect((await p.decide({ taskShape: { intermediateBytesEstimate: 100000, expectedResultBytes: 900, expectedToolCalls: 5 } })).allow).toBe(true);
  });
  it('refuses a deeply dependent program', async () => {
    expect(await reasons(project(), { taskShape: { dependsOnDepth: 7, expectedToolCalls: 5 } })).toEqual(['dependency-complexity']);
  });
  it('refuses when too little of the deadline remains', async () => {
    expect(await reasons(project(), { deadlineAt: T0 + 100 })).toEqual(['deadline-too-close']);
    expect((await project().decide({ deadlineAt: T0 + 60_000 })).allow).toBe(true);
  });
  it('refuses on a loaded host and reports when to retry', async () => {
    const d = await project().decide({ loadavg: 50, cpus: 4 });
    expect(d).toMatchObject({ allow: false, reasons: ['host-overloaded'] });
    expect(d.retryAfterMs).toBeGreaterThan(0);
    expect((await project().decide({ loadavg: 3, cpus: 4 })).allow).toBe(true);
  });
  it('refuses when settings deny or ask for every tool of the program; a narrow rule does not', async () => {
    const blanket = project(); writeSettings(blanket.root, { permissions: { deny: ['Read'] } });
    expect(await reasons(blanket, {})).toEqual(['authorization-required']);
    const asks = project(); writeSettings(asks.root, { permissions: { ask: ['Read(*)'] } });
    expect(await reasons(asks, {})).toEqual(['authorization-required']);
    const narrow = project(); writeSettings(narrow.root, { permissions: { deny: ['Read(./.env)'] } });
    expect((await narrow.decide({})).allow).toBe(true);
  });
  it('unreadable settings refuse up front (the broker would deny every call anyway)', async () => {
    const p = project(); writeSettings(p.root, '{not json');
    expect(await reasons(p, {})).toEqual(['authorization-required']);
  });
});

describe('suspensions and refusal reasons', () => {
  const KEY = (model, provider) => modelKeyOf({ integration: 'claude', provider, reportedModel: model, alias: 'a' });
  it('a session suspension affects only that session', async () => {
    const p = project();
    policy.suspend({ projectRoot: p.root, scope: 'session', key: 's1', by: 'user', now: T0 });
    expect((await p.decide({ sessionId: 's1' })).allow).toBe(false);
    expect((await p.decide({ sessionId: 's2' })).allow).toBe(true);
  });
  it('a provider suspension covers every model of that provider and no other', async () => {
    const p = project();
    policy.suspend({ projectRoot: p.root, scope: 'provider', key: 'anthropic', by: 'user', now: T0 });
    expect((await p.decide({ modelKey: KEY('m1', 'anthropic') })).allow).toBe(false);
    expect((await p.decide({ modelKey: KEY('m2', 'anthropic') })).allow).toBe(false);
    expect((await p.decide({ modelKey: KEY('m3', 'openai') })).allow).toBe(true);
  });
  it('a refusal records its reason codes in telemetry', async () => {
    const p = project({ mode: 'auto' });
    const engine = { id: 'double', available: async () => ({ ok: true }), execute: async () => { throw new Error('must not run'); } };
    const r = await executeProgram({ program: 'return 1', projectRoot: p.root, sessionId: 's1', taskShape: { expectedToolCalls: 1 } }, { engine, scheduler: null, journalApi: null, env: p.env, repairs: new Map() });
    expect(r).toMatchObject({ status: 'fallback', reasons: ['too-few-calls'] });
    expect(readTelemetry(p.root).at(-1)).toMatchObject({ strategy: 'traditional', reasonCodes: ['too-few-calls'] });
  });
  it('a refusal leaves the config file untouched', async () => {
    const p = project();
    const before = fs.readFileSync(`${p.root}/.ukit/storage/config.json`, 'utf8');
    await p.decide({ taskShape: { expectedToolCalls: 1 } });
    expect(fs.readFileSync(`${p.root}/.ukit/storage/config.json`, 'utf8')).toBe(before);
  });
});
