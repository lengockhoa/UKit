// Active capability probes (143-160): authorization, synthetic-only data, cache + config-hash expiry, gateway backoff, bounded overhead.
// The model client and the engine are deterministic fakes: no network, no provider, no binary. ~14 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROBE_CHECKS, PROBE_LIMITS, SYNTHETIC_FILES, backoffDelayMs, isTransientGatewayError, runProbes } from '../../template_project/.claude/ukit/codemode/probe.mjs';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';

let root;
const T0 = 1_800_000_000_000;
const KEY = reg.modelKeyOf({ integration: 'claude', reportedModel: 'model-a', alias: 'sonnet' });
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-probe-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const LIST = "const { entries } = await tools.list({ path: 'nums' });";
const GOOD = {
  'tool-invocation': "return (await tools.read({ path: 'a.txt' })).text;",
  'structured-args': "return (await tools.read({ path: 'a.txt', maxBytes: 3 })).text;",
  'js-syntax': 'return [1, 2, 3].map((n) => n * 2).reduce((a, b) => a + b, 0);',
  'array-processing': `${LIST} let s = 0; for (const e of entries) s += Number((await tools.read({ path: 'nums/' + e })).text); return s;`,
  'bounded-loop': "let n = 0; for (let i = 1; i <= 4; i += 1) { n += 1; const t = (await tools.read({ path: 'pages/p' + i + '.txt' })).text; if (t === 'END') break; } return n;",
  'structured-results': `${LIST} let total = 0; for (const e of entries) total += Number((await tools.read({ path: 'nums/' + e })).text); return { count: entries.length, total };`,
  'partial-failures': "let ok = 0; let failed = 0; for (const p of ['a.txt', 'missing.txt', 'b.txt']) { try { await tools.read({ path: p }); ok += 1; } catch { failed += 1; } } return { ok, failed };",
  'result-filtering': `${LIST} const out = []; for (const e of entries) if (Number((await tools.read({ path: 'nums/' + e })).text) > 15) out.push(e); return out.sort();`,
};

/** Test-only engine: runs the program text as an async function body against the onToolCall bridge. */
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const fakeEngine = () => ({
  id: 'fake', calls: 0, available: async () => ({ ok: true }),
  async execute({ program, tools, onToolCall }) {
    this.calls += 1;
    const api = {}; let seq = 0;
    for (const name of tools) api[name] = async (args) => { const [r] = await onToolCall([{ id: `c${(seq += 1)}`, tool: name, args }], { seq }); if (!r.ok) throw new Error(r.error.message); return r.value; };
    try { return { status: 'ok', value: await new AsyncFunction('tools', program)(api) }; } catch (e) { return { status: 'error', error: { category: e instanceof SyntaxError ? 'syntax' : 'runtime-crash', message: String(e.message) } }; }
  },
});
const client = (programs, log = []) => async ({ checkId, prompt, system }) => { log.push({ checkId, prompt, system }); const p = programs[checkId]; if (p instanceof Error) throw p; return p ?? ''; };
const run = (over = {}) => runProbes({ projectRoot: root, key: KEY, authorizedBillable: true, engine: fakeEngine(), now: T0, ...over });

describe('authorization (144)', () => {
  it('returns blocked owner-authorization-required and never calls the client or writes the registry', async () => {
    const log = [];
    for (const flag of [undefined, false, 'yes', 1]) expect(await run({ modelClient: client(GOOD, log), authorizedBillable: flag })).toMatchObject({ blocked: 'owner-authorization-required', directExecutionAllowed: true });
    expect(log).toHaveLength(0);
    expect(reg.getEntry(root, KEY, { now: T0 })).toBeNull();
  });
  it('a missing model client is blocked, not thrown', async () => {
    expect(await run({ modelClient: null })).toMatchObject({ blocked: 'invalid-probe-request' });
  });
});

describe('probe checks (147-154)', () => {
  it('has one check per requirement 147-154', () => {
    expect(PROBE_CHECKS.map((c) => c.req)).toEqual([147, 148, 149, 150, 151, 152, 153, 154]);
  });
  it('a capable model passes every check and is cached as capable', async () => {
    const r = await run({ modelClient: client(GOOD) });
    expect(r).toMatchObject({ ran: 8, passed: 8, total: 8, verdict: 'capable', strategy: 'programmatic', directExecutionAllowed: true });
    expect(reg.getProbe(root, KEY, { now: T0 + 1 })).toMatchObject({ verdict: 'capable', passed: 8, total: 8, at: T0 });
  });
  it.each([['tool-invocation'], ['structured-args'], ['js-syntax'], ['array-processing'], ['bounded-loop'], ['structured-results'], ['partial-failures'], ['result-filtering']])('a wrong answer for %s fails exactly that check', async (id) => {
    const bad = { ...GOOD, [id]: 'return 42;' };
    const r = await run({ modelClient: client(bad) });
    expect(r).toMatchObject({ passed: 7, total: 8, verdict: 'partial', strategy: 'traditional', directExecutionAllowed: true });
    expect(r.results[id]).toEqual({ ok: false, reason: 'wrong-result' });
  });
  it('fenced/prose output, syntax errors and empty replies fail without stopping the run; direct execution stays allowed (159)', async () => {
    const r = await run({ modelClient: client({ 'tool-invocation': '```js\nreturn 1\n```', 'structured-args': 'return (;', 'js-syntax': '' }) });
    expect(r).toMatchObject({ passed: 0, total: 8, verdict: 'incapable', strategy: 'traditional', directExecutionAllowed: true });
    expect(r.results['tool-invocation'].reason).toBe('model-output');
    expect(r.results['structured-args'].reason).toBe('syntax');
    expect(reg.getProbe(root, KEY, { now: T0 + 1 }).verdict).toBe('incapable');
  });
});

describe('synthetic data only (145, 146)', () => {
  it('prompts mention nothing from the project: no path, no file content', async () => {
    fs.writeFileSync(path.join(root, 'secret.js'), 'const PROJECT_SOURCE_MARKER = 1;');
    const log = [];
    await run({ modelClient: client(GOOD, log) });
    const all = log.map((l) => `${l.system}\n${l.prompt}`).join('\n');
    expect(log).toHaveLength(8);
    expect(all).not.toContain('PROJECT_SOURCE_MARKER');
    expect(all).not.toContain(root);
    expect(Object.keys(SYNTHETIC_FILES).every((f) => /^(?:a|b)\.txt$|^(?:nums|pages)\/[a-z0-9]+\.txt$/.test(f))).toBe(true);
  });
  it('the module contains no network client or provider import (the model client is injected)', () => {
    const src = fs.readFileSync(path.resolve('template_project/.claude/ukit/codemode/probe.mjs'), 'utf8');
    expect(/\bfetch\s*\(|node:https?|node:net\b|node:dgram|XMLHttpRequest|WebSocket|undici|openai|anthropic/i.test(src)).toBe(false);
  });
});

describe('cache and expiry (155, 156)', () => {
  it('a fresh result is reused without new model calls; force re-probes', async () => {
    const log = [];
    await run({ modelClient: client(GOOD, log) });
    const again = await run({ modelClient: client(GOOD, log), now: T0 + 1000 });
    expect(again).toMatchObject({ cached: true, verdict: 'capable', estTokens: 0, probes: 0 });
    expect(log).toHaveLength(8);
    await run({ modelClient: client(GOOD, log), now: T0 + 2000, force: true });
    expect(log).toHaveLength(16);
  });
  it('expires after the TTL', async () => {
    const log = [];
    await run({ modelClient: client(GOOD, log) });
    await run({ modelClient: client(GOOD, log), now: T0 + PROBE_LIMITS.cacheTtlMs + 1 });
    expect(log).toHaveLength(16);
  });
  it('a material configuration change discards the cached probe', async () => {
    const log = [];
    await run({ modelClient: client(GOOD, log) });
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { breaker: { threshold: 5 } } }));
    expect(reg.getProbe(root, KEY, { now: T0 + 5 })).toBeNull();
    await run({ modelClient: client(GOOD, log), now: T0 + 5 });
    expect(log).toHaveLength(16);
  });
});

describe('gateway instability backoff (157)', () => {
  const gw = () => Object.assign(new Error('502 bad gateway'), { status: 502 });
  it('classifies transient gateway errors', () => {
    expect(isTransientGatewayError(gw())).toBe(true);
    expect(isTransientGatewayError({ category: 'gateway' })).toBe(true);
    expect(isTransientGatewayError({ code: 'ECONNRESET' })).toBe(true);
    expect(isTransientGatewayError(new Error('model said no'))).toBe(false);
    expect(isTransientGatewayError(null)).toBe(false);
  });
  it('a transient error stops the run, records no verdict, and blocks re-probing until the backoff passes; delays grow exponentially', async () => {
    const log = [];
    const flaky = client({ ...GOOD, 'structured-args': gw() }, log);
    const r1 = await run({ modelClient: flaky });
    expect(r1).toMatchObject({ blocked: 'gateway-unstable', failures: 1, retryAfterMs: backoffDelayMs(1), directExecutionAllowed: true });
    expect(log).toHaveLength(2); // stopped at the failing call
    expect(reg.getProbe(root, KEY, { now: T0 + 1 })).toMatchObject({ verdict: null, gateway: { failures: 1 } });
    const n = log.length;
    expect(await run({ modelClient: flaky, now: T0 + 1000 })).toMatchObject({ blocked: 'gateway-backoff', failures: 1 });
    expect(log).toHaveLength(n); // no call during backoff
    const t2 = T0 + backoffDelayMs(1) + 1;
    expect(await run({ modelClient: flaky, now: t2 })).toMatchObject({ blocked: 'gateway-unstable', failures: 2, retryAfterMs: backoffDelayMs(2) });
    expect(backoffDelayMs(2)).toBe(2 * backoffDelayMs(1));
    expect(backoffDelayMs(50)).toBe(PROBE_LIMITS.backoffMaxMs);
  });
  it('recovery after the backoff clears the failure counter', async () => {
    await run({ modelClient: client({ ...GOOD, 'tool-invocation': gw() }) });
    const r = await run({ modelClient: client(GOOD), now: T0 + backoffDelayMs(1) + 1 });
    expect(r.verdict).toBe('capable');
    expect(reg.getProbe(root, KEY, { now: T0 + backoffDelayMs(1) + 2 }).gateway).toEqual({ failures: 0, nextAllowedAt: 0 });
  });
  it('a non-transient model error fails only that check', async () => {
    const r = await run({ modelClient: client({ ...GOOD, 'js-syntax': new Error('refused') }) });
    expect(r.results['js-syntax']).toEqual({ ok: false, reason: 'model-call-failed' });
    expect(r).toMatchObject({ ran: 8, passed: 7 });
  });
});

describe('bounded overhead (143, 160)', () => {
  it('maxProbes caps the number of model calls and the rest is reported skipped (never a capable verdict)', async () => {
    const log = [];
    const r = await run({ modelClient: client(GOOD, log), maxProbes: 3 });
    expect(log).toHaveLength(3);
    expect(r.skipped).toHaveLength(5);
    expect(r.verdict).toBe('partial');
  });
  it('a token budget stops probing before it is exceeded', async () => {
    const log = [];
    const r = await run({ modelClient: client(GOOD, log), maxTokens: 900 });
    expect(r.estTokens).toBeLessThanOrEqual(900);
    expect(log.length).toBeGreaterThan(0);
    expect(log.length).toBeLessThan(8);
    expect(r.skipped.every((s) => s.reason === 'token-budget')).toBe(true);
  });
  it('the default budget covers all checks with proportionate token use', async () => {
    const r = await run({ modelClient: client(GOOD) });
    expect(r.probes).toBe(8);
    expect(r.estTokens).toBeLessThan(PROBE_LIMITS.maxTokensEstimate);
  });
  it('a slow client is cut off by the timeout and treated as gateway instability', async () => {
    const slow = () => new Promise(() => {});
    expect(await run({ modelClient: slow, limits: { clientTimeoutMs: 20 } })).toMatchObject({ blocked: 'gateway-unstable' });
  });
});

describe('unknown engine', () => {
  it('an unavailable engine blocks the probe without calling the client', async () => {
    const log = [];
    const r = await run({ modelClient: client(GOOD, log), engine: { available: async () => ({ ok: false }), execute: async () => ({}) } });
    expect(r).toMatchObject({ blocked: 'engine-unavailable', directExecutionAllowed: true });
    expect(log).toHaveLength(0);
  });
});
