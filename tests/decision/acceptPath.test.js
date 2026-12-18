// v4 M3 S3: accept path — pure policy + router wiring with a fake transport.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as src from '../../src/decision/accept.js';
import * as shipped from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const policy = { enabled: true, threshold: 0.8 };
const res = (over = {}, ans = {}) => ({
  status: 'accepted', contractVersion: 'decision-contract-1', observedModel: 'gpt-6-luna',
  answers: [{ decisionKey: 'route.intent-kind.v1', value: 'review', confidence: 0.95, validationStatus: 'valid', ...ans }],
  ...over,
});
const run = (result, extra = {}) => src.decideAcceptance({
  decisionKey: 'route.intent-kind.v1', deterministicValue: 'mutation', candidates: CANDS, result, policy, ...extra,
});

describe('decideAcceptance', () => {
  it('applies a confident valid answer with a full receipt', () => {
    const o = run(res());
    expect(o).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(o.receipt).toMatchObject({
      previousValue: 'mutation', appliedValue: 'review', contractVersion: 'decision-contract-1',
      observedModel: 'gpt-6-luna', confidence: 0.95, threshold: 0.8,
    });
  });
  it.each([
    ['disabled policy', res(), { policy: { enabled: false, threshold: 0.8 } }, 'accept-disabled'],
    ['null result', null, {}, 'unavailable'],
    ['unavailable status', res({ status: 'unavailable' }), {}, 'unavailable'],
    ['partial status', res({ status: 'partial' }), {}, 'not-accepted'],
    ['missing answer', res({ answers: [] }), {}, 'no-answer'],
    ['invalid answer', res({}, { validationStatus: 'invalid' }), {}, 'invalid-answer'],
    ['off-candidate', res({}, { value: 'bogus' }), {}, 'off-candidate'],
    ['no confidence', res({}, { confidence: null }), {}, 'no-confidence'],
    ['low confidence', res({}, { confidence: 0.5 }), {}, 'low-confidence'],
    ['guard blocked', res(), { guard: () => false }, 'guard-blocked'],
    ['no baseline', res(), { deterministicValue: null }, 'no-baseline'],
  ])('falls back on %s', (_n, result, extra, reason) => {
    const o = run(result, extra);
    expect(o.applied).toBe(false);
    expect(o.reason).toBe(reason);
    expect(o.value).toBe(extra.deterministicValue === null ? null : 'mutation');
    expect(src.ACCEPT_FALLBACK_REASONS).toContain(reason);
  });
  it('threshold boundary is inclusive', () => {
    expect(run(res({}, { confidence: 0.8 })).applied).toBe(true);
  });
  it('receipt marks UNKNOWN when the result lacks version/model', () => {
    const o = run(res({ contractVersion: undefined, observedModel: undefined }, { confidence: 0.1 }));
    expect(o.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN', appliedValue: 'mutation' });
  });
  it('falls back to the selected probability when confidence is absent', () => {
    expect(run(res({}, { confidence: null, probabilities: { review: 0.9 } })).applied).toBe(true);
  });
  it('src re-exports the shipped module', () => {
    expect(src.decideAcceptance).toBe(shipped.decideAcceptance);
  });
});

describe('resolveAcceptPolicy', () => {
  const cfg = (accept, stage = 'default') => ({ decisionPlane: { stage, accept } });
  it('is off by default and under shadow/off stages', () => {
    expect(src.resolveAcceptPolicy({ decisionPlane: { stage: 'default' } }, 'default').enabled).toBe(false);
    expect(src.resolveAcceptPolicy(cfg({ enabled: true }, 'shadow'), 'shadow').enabled).toBe(false);
    expect(src.resolveAcceptPolicy(cfg({ enabled: true }, 'off'), 'off').enabled).toBe(false);
    expect(src.resolveAcceptPolicy(null, 'default').enabled).toBe(false);
  });
  it('enables on canary/default with a bounded threshold', () => {
    expect(src.resolveAcceptPolicy(cfg({ enabled: true }, 'canary'), 'canary')).toMatchObject({ enabled: true, threshold: 0.8 });
    expect(src.resolveAcceptPolicy(cfg({ enabled: true, confidenceThreshold: 0.9 }), 'default').threshold).toBe(0.9);
    expect(src.resolveAcceptPolicy(cfg({ enabled: true, confidenceThreshold: 7 }), 'default').threshold).toBe(0.8);
  });
});

describe('router wiring (fake transport)', () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

  const transport = (value, confidence) => async () => ({
    ok: true, status: 200,
    json: async () => ({
      model: 'gpt-6-luna',
      choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'route.intent-kind.v1', arguments: JSON.stringify({ value, confidence, probabilities: { [value]: confidence } }) } }] } }],
    }),
  });
  const base = { stage: 'default', enabled: true, timeoutMs: 500, checkpoints: { default: 'm', english: 'e', unknownLanguage: 'a' }, maxStateTokens: { multilingual: 1024, english: 512 }, circuitBreaker: { failureThreshold: 3, cooldownMs: 30000 } };
  const route = (accept, t) => deriveTaskRoute({
    rootDir: tmp, promptText: 'fix the typo in the readme', homeDir: tmp,
    runtimeConfig: { routing: { routeSchema: { stage: 'default' } }, decisionPlane: { ...base, ...(accept ? { accept } : {}) } },
    decisionPlaneOptions: { transport: t, env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' } },
  });

  it('default config never applies', async () => {
    const r = await route(null, transport('review', 0.99));
    expect(r.routeSummary.decisionPlane?.accept).toBeUndefined();
  });
  it('opt-in applies and records the receipt', async () => {
    const r = await route({ enabled: true }, transport('review', 0.99));
    const a = r.routeSummary.decisionPlane.accept;
    expect(a.applied).toBe(true);
    expect(a.observedModel).toBe('gpt-6-luna');
    expect(a.previousValue).not.toBe('review');
    expect(r.routeSummary.intent.kind).toBe('review');
  });
  it('route schema off: no baseline, no gateway call, typed receipt', async () => {
    let calls = 0;
    const t = async () => { calls += 1; return transport('review', 0.99)(); };
    const r = await deriveTaskRoute({
      rootDir: tmp, promptText: 'fix the typo in the readme', homeDir: tmp,
      runtimeConfig: { decisionPlane: { ...base, accept: { enabled: true } } },
      decisionPlaneOptions: { transport: t, env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' } },
    });
    expect(r.routeSummary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'no-baseline' });
    expect(r.routeSummary.intent).toBeFalsy();
  });
  it('low confidence keeps the deterministic value with a typed reason', async () => {
    const r = await route({ enabled: true }, transport('review', 0.3));
    expect(r.routeSummary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence' });
  });
});
