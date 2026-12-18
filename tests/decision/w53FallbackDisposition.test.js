// V5-03 Auto Decision: typed failure dispositions of the decision client and the runtime decider.
// Every transport outcome is stubbed; no network is reached.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDecisionClient } from '../../src/decision/client.js';
import { createRuntimeDecider, createVmClassifyFn } from '../../src/decision/runtimeDecide.js';

const CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: { default: 'unic-decision', english: 'unic-decision', unknownLanguage: 'unic-decision' },
    timeoutMs: 200,
    maxStateTokens: { multilingual: 1024, english: 512 },
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
  },
};
const ENV = { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' };
const QUESTION = { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick the intent kind.', candidates: ['fix', 'feature', 'docs'] };
const batch = () => ({ batchId: 'b-w53', boundary: 'preflight', statePacket: { stateVersion: 1, taskClass: 'fix' }, questions: [QUESTION] });

const toolResp = (calls) => ({
  ok: true,
  status: 200,
  json: async () => ({ model: 'stub-model', choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: calls } }] }),
});
const call = (name, args) => ({ id: `c_${name}`, type: 'function', function: { name, arguments: typeof args === 'string' ? args : JSON.stringify(args) } });
const httpFail = (status) => ({ ok: false, status, json: async () => ({ error: { code: 'x' } }) });
const hang = (url, init) => new Promise((_, reject) => {
  init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
});

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w53-fb-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function client({ transport, env = ENV, config = CONFIG } = {}) {
  return createDecisionClient({ config, transport, projectRoot: tmp, homeDir: tmp, env });
}
function counting(fn) {
  const calls = [];
  const transport = async (url, init) => { calls.push({ url, init }); return fn(url, init, calls.length); };
  return { transport, calls };
}

const STALL = { action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'ambiguous_stall:stalled' };
const RETRY = { action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', reason: 'unknown_event_type:x' };
const WAKE = { action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'unparseable_payload' };

describe('V5-03 provider failure classes stay distinct', () => {
  // V5-03 #202
  it('auth denial, provider outage, timeout, invalid body and missing key each get a separate typed code', async () => {
    const denied = await client({ transport: async () => httpFail(403) }).requestBatch(batch());
    const outage = await client({ transport: async () => httpFail(503) }).requestBatch(batch());
    const timeout = await client({ transport: hang, config: { decisionPlane: { ...CONFIG.decisionPlane, timeoutMs: 20 } } }).requestBatch(batch());
    const badBody = await client({ transport: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }) }).requestBatch(batch());
    const noKey = await client({ transport: async () => toolResp([]), env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test' } }).requestBatch(batch());

    expect(denied).toMatchObject({ status: 'unavailable', fallbackCode: 'auth-rejected', httpStatus: 403 });
    expect(outage).toMatchObject({ status: 'unavailable', fallbackCode: 'gateway-error', httpStatus: 503 });
    expect(timeout).toMatchObject({ status: 'timeout', fallbackCode: 'deadline-exceeded' });
    expect(badBody).toMatchObject({ status: 'invalid', fallbackCode: 'malformed-response' });
    expect(noKey).toMatchObject({ status: 'unavailable', fallbackCode: 'decision-key-unconfigured' });
    const codes = [denied, outage, timeout, badBody, noKey].map((r) => r.fallbackCode);
    expect(new Set(codes).size).toBe(codes.length);
  });

  // V5-03 #202
  it('an answer missing from an otherwise valid response is a missing-answer, not an outage', async () => {
    const r = await client({ transport: async () => toolResp([call('other.key.v1', { value: 'fix' })]) }).requestBatch(batch());
    expect(r.status).toBe('invalid');
    const own = r.answers.find((a) => a.decisionKey === QUESTION.decisionKey);
    expect(own).toMatchObject({ validationStatus: 'invalid', fallbackCode: 'missing-answer' });
    // an unknown call name is surfaced as data, never run
    expect(r.answers.find((a) => a.decisionKey === 'other.key.v1')).toMatchObject({ fallbackCode: 'unknown-answer' });
  });

  // V5-03 #202 #58
  it('a model that declines every option is abstained, distinct from an invalid response', async () => {
    const abstained = await client({ transport: async () => toolResp([]) }).requestBatch(batch());
    const invalid = await client({ transport: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'hi' } }] }) }) }).requestBatch(batch());
    expect(abstained.status).toBe('abstained');
    expect(invalid.status).toBe('invalid');
    expect(invalid.answers[0].fallbackCode).toBe('malformed-response');
  });

  // V5-03 #88 #58
  it('malformed input never reaches the transport and returns a typed invalid or unsupported outcome', async () => {
    const { transport, calls } = counting(async () => toolResp([]));
    const c = client({ transport });
    expect(await c.requestBatch({ ...batch(), questions: [] })).toMatchObject({ status: 'invalid', fallbackCode: 'empty-batch' });
    expect(await c.requestBatch({ ...batch(), questions: [{ decisionKey: 'x' }] })).toMatchObject({ status: 'invalid', fallbackCode: 'malformed-question' });
    expect(await c.requestBatch({ ...batch(), questions: [QUESTION, QUESTION] })).toMatchObject({ status: 'invalid', fallbackCode: 'duplicate-question' });
    expect(calls).toHaveLength(0);
  });

  // V5-03 #88
  it('oversize decision state is refused as state-too-large and never silently truncated', async () => {
    const { transport, calls } = counting(async () => toolResp([]));
    const big = { stateVersion: 1, summary: 'word '.repeat(50), evidenceCodes: Array.from({ length: 24 }, (_, i) => `code-${i}-${'z'.repeat(50)}`) };
    const tiny = { decisionPlane: { ...CONFIG.decisionPlane, maxStateTokens: { multilingual: 8, english: 8 } } };
    const r = await client({ transport, config: tiny }).requestBatch({ ...batch(), statePacket: big });
    expect(r).toMatchObject({ status: 'invalid', fallbackCode: 'state-too-large' });
    expect(calls).toHaveLength(0);
  });

  // V5-03 #413
  it('a disabled plane and a missing adapter transport are named distinctly from an outage', async () => {
    const off = await client({ transport: async () => toolResp([]), config: { decisionPlane: { ...CONFIG.decisionPlane, enabled: false } } }).requestBatch(batch());
    const noTransport = await createDecisionClient({ config: CONFIG, transport: null, projectRoot: tmp, homeDir: tmp, env: ENV }).requestBatch(batch());
    expect(off).toMatchObject({ status: 'unavailable', fallbackCode: 'decision-plane-disabled' });
    expect(noTransport).toMatchObject({ status: 'unsupported', fallbackCode: 'no-transport' });
  });

  // V5-03 #413 #180
  it('endpoint rejection is unsupported and does not open the breaker, while repeated outage opens it', async () => {
    const rejected = counting(async () => httpFail(422));
    const c1 = client({ transport: rejected.transport });
    for (let i = 0; i < 4; i += 1) {
      expect(await c1.requestBatch(batch())).toMatchObject({ status: 'unsupported', fallbackCode: 'endpoint-rejected' });
    }
    expect(c1.circuitState()).toBe('closed');
    const outage = counting(async () => httpFail(503));
    const c2 = client({ transport: outage.transport });
    for (let i = 0; i < 3; i += 1) await c2.requestBatch(batch());
    expect(c2.circuitState()).toBe('open');
    const sent = outage.calls.length;
    expect(await c2.requestBatch(batch())).toMatchObject({ status: 'unavailable', fallbackCode: 'circuit-open' });
    expect(outage.calls.length).toBe(sent);
  });

  // V5-03 #58
  it('a transient 5xx is retried once and the second success is accepted', async () => {
    const t = counting(async (u, i, n) => (n === 1 ? httpFail(502) : toolResp([call('decide', { 'route.intent-kind.v1': 'fix' })])));
    const r = await client({ transport: t.transport }).requestBatch(batch());
    expect(t.calls).toHaveLength(2);
    expect(r.status).toBe('accepted');
    expect(r.answers[0].value).toBe('fix');
  });
});

describe('V5-03 runtime decider fallback and reuse', () => {
  const decider = (requestBatch, opts = {}) => {
    const calls = [];
    const d = createRuntimeDecider({ client: { requestBatch: async (b) => { calls.push(b); return requestBatch(b); } }, ...opts });
    return { d, calls };
  };
  const accepted = (key, value, confidence) => ({ status: 'accepted', batchId: 'b', checkpoint: 'cp', answers: [{ decisionKey: key, value, confidence, validationStatus: 'valid', kind: 'choice' }] });

  // V5-03 #103
  it('the model is invoked only for a registered ambiguous item and never for a known signal', async () => {
    const { d, calls } = decider(async () => accepted('runtime.stall_action.v1', 'request_nudge', 0.9));
    const known = { action: 'continue_observe', reason: 'heartbeat' };
    expect(await d.decide(known)).toBe(known);
    expect(calls).toHaveLength(0);
    const r = await d.decide(STALL);
    expect(calls).toHaveLength(1);
    expect(r).toMatchObject({ decidedBy: 'model', action: 'request_nudge' });
  });

  // V5-03 #118 #218
  it('each failure keeps an exact conservative action per decision key', async () => {
    for (const status of ['timeout', 'unavailable', 'unsupported', 'invalid', 'blocked-sensitive', 'abstained']) {
      const { d } = decider(async () => ({ status, answers: [] }));
      const stall = await d.decide(STALL);
      const retry = await d.decide(RETRY);
      const wake = await d.decide(WAKE);
      expect(stall).toMatchObject({ decidedBy: 'fallback', action: 'continue_observe' });
      expect(retry).toMatchObject({ decidedBy: 'fallback', action: 'no_retry' });
      expect(wake).toMatchObject({ decidedBy: 'fallback', action: 'escalate' });
    }
  });

  // V5-03 #202 #217
  it('the fallback code keeps timeout, unavailable, invalid and abstained apart', async () => {
    const codeFor = async (status) => (await decider(async () => ({ status, answers: [] })).d.decide(STALL)).code;
    expect(await codeFor('timeout')).toBe('timeout');
    expect(await codeFor('unavailable')).toBe('unavailable');
    expect(await codeFor('unsupported')).toBe('unavailable');
    expect(await codeFor('invalid')).toBe('invalid');
    expect(await codeFor('abstained')).toBe('abstained');
  });

  // V5-03 #218 #105
  it('an answer is validated before it becomes the action: invalid or low confidence answers fall back', async () => {
    const { d: invalid } = decider(async () => ({ status: 'partial', answers: [{ decisionKey: 'runtime.safe_retry.v1', value: 'retry', validationStatus: 'invalid' }] }));
    expect(await invalid.decide(RETRY)).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'no_retry' });
    const { d: low } = decider(async () => accepted('runtime.safe_retry.v1', 'retry', 0.3));
    expect(await low.decide(RETRY)).toMatchObject({ decidedBy: 'fallback', code: 'low_confidence', action: 'no_retry' });
    const { d: perKey } = decider(async () => accepted('runtime.safe_retry.v1', 'retry', 0.7), { confidenceFloor: { 'runtime.safe_retry.v1': 0.9 } });
    expect((await perKey.decide(RETRY)).code).toBe('low_confidence');
    const { d: ok } = decider(async () => accepted('runtime.safe_retry.v1', 'retry', 0.95));
    expect(await ok.decide(RETRY)).toMatchObject({ decidedBy: 'model', action: 'retry', confidence: 0.95 });
  });

  // V5-03 #119 #58
  it('an unregistered key or a throwing client never reaches the gateway effect and never throws', async () => {
    const { d, calls } = decider(async () => accepted('x', 'y', 1));
    expect(await d.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v1' })).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    expect(calls).toHaveLength(0);
    const thrower = createRuntimeDecider({ client: { requestBatch: async () => { throw new Error('boom'); } } });
    expect(await thrower.decide(STALL)).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'continue_observe' });
    expect(await d.decide(null)).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
  });

  // V5-03 #267
  it('a model decision carries the checkpoint, batch and request fingerprint that produced it', async () => {
    const { d } = decider(async () => ({ ...accepted('runtime.stall_action.v1', 'escalate', 0.88), checkpoint: 'unic-decision', batchId: 'b-7', requestFingerprint: 'fp-1' }));
    expect(await d.decide(STALL)).toMatchObject({ decidedBy: 'model', decisionKey: 'runtime.stall_action.v1', checkpoint: 'unic-decision', batchId: 'b-7', requestFingerprint: 'fp-1' });
  });

  // V5-03 #85
  it('the request state packet carries only the bounded decision fields, not the raw event payload', async () => {
    const { d, calls } = decider(async () => accepted('runtime.stall_action.v1', 'escalate', 0.9));
    await d.decide({ ...STALL, event: { eventType: 'op.stalled', secretPayload: 'tok-123' }, nodeId: 'n1', planInstanceId: 'p1' });
    const packet = calls[0].statePacket;
    expect(Object.keys(packet).sort()).toEqual(['decisionKey', 'eventType', 'nodeId', 'planInstanceId', 'reason', 'stateVersion']);
    expect(JSON.stringify(calls[0])).not.toContain('tok-123');
    expect(calls[0].questions[0].candidates).toEqual(['continue_observe', 'request_nudge', 'escalate']);
  });

  // V5-03 #149 #95
  it('the VM classify adapter escalates with a visible code whenever it cannot observe a decision', async () => {
    expect(await createVmClassifyFn({})({ eventType: 'x' }, {})).toEqual({ action: 'escalate', fallbackCode: 'unavailable' });
    const vm = createVmClassifyFn({ client: { requestBatch: async () => ({ status: 'timeout', answers: [] }) } });
    expect(await vm({ eventType: 'x' }, {})).toEqual({ action: 'escalate', fallbackCode: 'timeout' });
    expect(await vm({ eventType: 'x' }, { node: { question: { decisionKey: 'runtime.stall_action.v1' } } })).toEqual({ action: 'escalate', fallbackCode: 'unregistered-key' });
    expect(await vm({ eventType: 'x' }, { node: { question: { candidates: [] } } })).toEqual({ action: 'escalate', fallbackCode: 'malformed-question' });
    const good = createVmClassifyFn({ client: { requestBatch: async () => accepted('runtime.node_route.v1', 'completed', 0.9) } });
    expect(await good({ eventType: 'x' }, {})).toEqual({ action: 'route', outcome: 'completed', decisionKey: 'runtime.node_route.v1' });
  });
});
