// Wave 8 (N=2) V5-03 Auto Decision seam: where a model recommendation becomes a validated action,
// what each failure falls back to, and when the deterministic value stays in force. Pure modules, stub client, no network.
import { describe, it, expect } from 'vitest';
import { createRuntimeDecider, createVmClassifyFn } from '../../src/decision/runtimeDecide.js';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { buildPreflightBatch, validatePreflightAnswers, applyPreflight, buildFallbackPreflight } from '../../src/decision/preflight.js';
import { createLease, consumeLease, invalidateLease, isLeaseActive, createCacheEpoch, applyEpochChange, LEASE_INVALIDATION_CODES } from '../../src/decision/lease.js';

const STALL = { action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'ambiguous_stall:stalled', batchId: 'b-1' };
const WAKE = { action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'unparseable_payload' };
const RETRY = { action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', reason: 'unknown_event_type:x' };

function stubClient(reply) {
  const calls = [];
  return { calls, requestBatch: async (req) => { calls.push(req); return typeof reply === 'function' ? reply(req) : reply; } };
}
const okReply = (decisionKey, value, extra = {}) => ({
  status: 'accepted', checkpoint: 'unic-decision/laya', batchId: 'b-1', requestFingerprint: 'fp-9',
  answers: [{ decisionKey, value, validationStatus: 'valid', ...extra }],
});

describe('runtime decider: one bounded request per ambiguous item, none for known signals', () => {
  // V5-03 #87 #258
  it('a known local signal is returned unchanged with zero provider calls', async () => {
    const client = stubClient(okReply('runtime.stall_action.v1', 'escalate'));
    const d = createRuntimeDecider({ client });
    const known = { action: 'continue_observe', reason: 'heartbeat' };
    expect(await d.decide(known)).toBe(known);
    expect(client.calls).toHaveLength(0);
  });

  // V5-03 #44 #109
  it('an ambiguous item sends exactly one bounded question with the registered candidates and becomes a model action', async () => {
    const client = stubClient(okReply('runtime.stall_action.v1', 'request_nudge'));
    const r = await createRuntimeDecider({ client }).decide(STALL);
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].boundary).toBe('runtime');
    expect(client.calls[0].questions).toHaveLength(1);
    expect(client.calls[0].questions[0].candidates).toEqual(['continue_observe', 'request_nudge', 'escalate']);
    expect(r).toMatchObject({ decidedBy: 'model', decisionKey: 'runtime.stall_action.v1', action: 'request_nudge' });
  });

  // V5-03 #253 #276
  it('a model result carries the checkpoint, batch id and request fingerprint of the observed call', async () => {
    const r = await createRuntimeDecider({ client: stubClient(okReply('runtime.stall_action.v1', 'escalate')) }).decide(STALL);
    expect(r).toMatchObject({ checkpoint: 'unic-decision/laya', batchId: 'b-1', requestFingerprint: 'fp-9' });
  });

  // V5-03 #214 #419
  it('each failure status yields a precise code and the conservative action for its key', async () => {
    const cases = [['timeout', 'timeout'], ['invalid', 'invalid'], ['abstained', 'abstained'], ['unavailable', 'unavailable'], ['unsupported', 'unavailable'], ['blocked-sensitive', 'invalid']];
    for (const [status, code] of cases) {
      const d = createRuntimeDecider({ client: stubClient({ status }) });
      expect(await d.decide(STALL)).toEqual({ decidedBy: 'fallback', code, action: 'continue_observe' });
      expect(await d.decide(WAKE)).toEqual({ decidedBy: 'fallback', code, action: 'escalate' });
      expect(await d.decide(RETRY)).toEqual({ decidedBy: 'fallback', code, action: 'no_retry' });
    }
  });

  // V5-03 #408 #410
  it('a throwing client or an answer for another key falls back instead of using the reply', async () => {
    const boom = { calls: [], requestBatch: async () => { throw new Error('socket hang up'); } };
    expect(await createRuntimeDecider({ client: boom }).decide(RETRY)).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'no_retry' });
    const wrongKey = stubClient(okReply('runtime.wake_needed.v1', 'escalate'));
    expect(await createRuntimeDecider({ client: wrongKey }).decide(STALL)).toMatchObject({ decidedBy: 'fallback', code: 'invalid' });
    const invalid = stubClient({ status: 'accepted', answers: [{ decisionKey: 'runtime.stall_action.v1', value: 'kill', validationStatus: 'invalid' }] });
    expect(await createRuntimeDecider({ client: invalid }).decide(STALL)).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'continue_observe' });
  });

  // V5-03 #320
  it('the confidence floor gates only a reported confidence and honours a per key floor', async () => {
    const low = stubClient(okReply('runtime.stall_action.v1', 'escalate', { confidence: 0.4 }));
    expect(await createRuntimeDecider({ client: low }).decide(STALL)).toMatchObject({ decidedBy: 'fallback', code: 'low_confidence' });
    const none = stubClient(okReply('runtime.stall_action.v1', 'escalate'));
    expect(await createRuntimeDecider({ client: none }).decide(STALL)).toMatchObject({ decidedBy: 'model', action: 'escalate' });
    const perKey = { 'runtime.stall_action.v1': 0.3 };
    expect(await createRuntimeDecider({ client: low, confidenceFloor: perKey }).decide(STALL)).toMatchObject({ decidedBy: 'model' });
  });

  // V5-03 #46
  it('an unregistered decision key never reaches the provider', async () => {
    const client = stubClient(okReply('runtime.bogus.v1', 'x'));
    const r = await createRuntimeDecider({ client }).decide({ action: 'model_decision', decisionKey: 'runtime.bogus.v1' });
    expect(r).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    expect(client.calls).toHaveLength(0);
  });
});

describe('VM decision node adapter', () => {
  // V5-03 #116 #294
  it('no client means escalation with code unavailable and no call; a malformed node question is rejected whole', async () => {
    expect(await createVmClassifyFn({})({ eventType: 'x' }, {})).toEqual({ action: 'escalate', fallbackCode: 'unavailable' });
    const client = stubClient(okReply('runtime.node_route.v1', 'completed'));
    const fn = createVmClassifyFn({ client });
    expect(await fn({ eventType: 'x' }, { node: { question: { candidates: [] } } })).toEqual({ action: 'escalate', fallbackCode: 'malformed-question' });
    expect(await fn({ eventType: 'x' }, { node: { question: { decisionKey: 'runtime.other.v1' } } })).toEqual({ action: 'escalate', fallbackCode: 'unregistered-key' });
    expect(client.calls).toHaveLength(0);
    expect(await fn({ eventType: 'x' }, {})).toEqual({ action: 'route', outcome: 'completed', decisionKey: 'runtime.node_route.v1' });
    expect(client.calls).toHaveLength(1);
  });
});

const CANDS = ['informational', 'mutation', 'review'];
const KEY = 'route.intent.v1';
const CFG = (accept = {}, stage = 'default') => ({ cfg: { decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } }, stage });
const accepted = (value, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', answers: [{ decisionKey: KEY, value, validationStatus: 'valid', confidence: 0.95, ...extra }] });
const accept = (result, { conf = CFG(), guard = null, ownerPreference } = {}) => decideAcceptance({
  decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result, policy: resolveAcceptPolicy(conf.cfg, conf.stage), guard, ownerPreference,
});

describe('accept: where a recommendation becomes the applied value', () => {
  // V5-03 #269 #292
  it('shadow stage or accept disabled never applies even a confident valid answer', () => {
    expect(accept(accepted('review'), { conf: CFG({}, 'shadow') })).toMatchObject({ applied: false, value: 'mutation', reason: 'accept-disabled' });
    expect(accept(accepted('review'), { conf: CFG({ enabled: false }) })).toMatchObject({ applied: false, reason: 'accept-disabled' });
    expect(accept(accepted('review'))).toMatchObject({ applied: true, value: 'review' });
  });

  // V5-03 #45 #66
  it('a guard refusal keeps the deterministic value and records why', () => {
    const o = accept(accepted('review'), { guard: (v) => v !== 'review' });
    expect(o).toMatchObject({ applied: false, value: 'mutation', reason: 'guard-blocked' });
    expect(o.receipt).toMatchObject({ applied: false, previousValue: 'mutation', appliedValue: 'mutation', confidence: 0.95 });
  });

  // V5-03 #273
  it('a receipt without an observed model records UNKNOWN rather than a guessed model', () => {
    const o = accept(accepted('review'));
    expect(o.receipt).toMatchObject({ previousValue: 'mutation', appliedValue: 'review', threshold: 0.8, contractVersion: 'c1', observedModel: 'UNKNOWN' });
  });

  // V5-03 #104 #185
  it('genuinely equivalent options become one simple choice with a recommended option and the material difference', () => {
    const o = accept(accepted('informational', { confidence: undefined, probabilities: { informational: 0.48, mutation: 0.46, review: 0.06 } }), { ownerPreference: true });
    expect(o).toMatchObject({ applied: false, value: 'mutation', reason: 'equivalent-options' });
    expect(o.choice).toEqual({
      kind: 'simple-choice', recommended: 'informational',
      difference: { gap: 0.02, scores: { informational: 0.48, mutation: 0.46 } },
      options: [{ value: 'informational', recommended: true }, { value: 'mutation', recommended: false }],
    });
  });

  // V5-03 #229 #138
  it('an answer outside the current candidate set or marked uncalibrated is not applied', () => {
    expect(accept(accepted('delivery'))).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    expect(accept(accepted('review', { calibration: 'uncalibrated', probabilities: { review: 0.99 } }))).toMatchObject({ applied: false, reason: 'uncalibrated' });
    expect(accept({ status: 'timeout' })).toMatchObject({ applied: false, reason: 'unavailable' });
  });
});

const HOST = {
  fingerprint: 'host-fp-1', lanes: ['local-fix', 'shared-edit'], modelRoles: ['lite', 'code'],
  modelIds: { lite: 'm-lite', code: 'm-code' }, modelEfforts: { lite: ['low'], code: ['low', 'medium', 'high'] },
  verificationDepths: ['sanity', 'targeted', 'impact', 'full'],
};
const ROUTE = { intent: { kind: 'mutation' }, execution: { mode: 'local-fix', riskFloor: 'none', modelTier: 'code', effort: 'medium' }, capabilityPolicy: { required: ['impact'], recommended: ['related-tests'] } };
const CONFIG = { decisionPlane: { portableReasoningEfforts: ['low', 'medium', 'high', 'max'], leaseChoices: [1, 2, 5] } };
const KEYS = ['preflight.execution-lane.v1', 'preflight.model-role.v1', 'preflight.reasoning-effort.v1', 'preflight.rigor.v1', 'preflight.capabilities.v1', 'preflight.verification-depth.v1', 'preflight.lease.v1'];
const answers = (over = {}) => {
  const v = { 'preflight.execution-lane.v1': 'local-fix', 'preflight.model-role.v1': 'code', 'preflight.reasoning-effort.v1': 'medium', 'preflight.rigor.v1': 2, 'preflight.capabilities.v1': 'required+recommended', 'preflight.verification-depth.v1': 'targeted', 'preflight.lease.v1': '2', ...over };
  return KEYS.map((decisionKey) => ({ decisionKey, value: v[decisionKey], validationStatus: 'valid' }));
};
const validate = (ans) => {
  const { batch, candidateMap } = buildPreflightBatch({ route: ROUTE, hostCapabilities: HOST, config: CONFIG });
  return validatePreflightAnswers(ans, { hostCapabilities: HOST, candidateMap, config: CONFIG, batch });
};

describe('preflight: options come from the host, the bundle applies whole or not at all', () => {
  // V5-03 #83 #92
  it('candidates are derived from the host capability map and the route capability policy', () => {
    const { batch, candidateMap } = buildPreflightBatch({ route: ROUTE, hostCapabilities: HOST, config: CONFIG });
    const q = (k) => batch.questions.find((x) => x.decisionKey === k).candidates;
    expect(q('preflight.execution-lane.v1')).toEqual(['local-fix', 'shared-edit']);
    expect(q('preflight.reasoning-effort.v1')).toEqual(['low', 'medium', 'high']); // max is not offered by this host
    expect(q('preflight.lease.v1')).toEqual(['1', '2', '5']);
    expect(candidateMap.capabilities).toEqual({ 'required-only': ['impact'], 'required+recommended': ['impact', 'related-tests'] });
  });

  // V5-03 #139 #108
  it('a validated bundle without a host acknowledgement is not applied; an acknowledged one records the confirmation', () => {
    const { bundle } = validate(answers());
    expect(bundle.status).toBe('validated');
    expect(applyPreflight(bundle, { host: { apply: () => ({ acknowledged: false }) } }).receipt).toMatchObject({ status: 'rejected', confirmation: null });
    const ok = applyPreflight(bundle, { host: { apply: () => ({ acknowledged: true, contextFingerprint: 'ctx-1', evidenceRefs: ['e1'] }) } });
    expect(ok.preflight.status).toBe('applied');
    expect(ok.receipt).toMatchObject({ status: 'applied', confirmation: 'native-context-captured', hostContextFingerprint: 'ctx-1', evidenceRefs: ['e1'] });
    expect(ok.receipt.selected).toMatchObject({ lane: 'local-fix', modelRole: 'code', modelId: 'm-code', reasoningEffort: 'medium' });
  });

  // V5-03 #131 #192
  it('one unsupported model and effort pair blocks the whole bundle and the host is never asked to apply it', () => {
    const r = validate(answers({ 'preflight.model-role.v1': 'lite', 'preflight.reasoning-effort.v1': 'high' }));
    expect(r.status).toBe('blocked');
    expect(r.errors).toEqual(["reasoning effort 'high' is not supported by model role 'lite'."]);
    let asked = 0;
    expect(applyPreflight(r.bundle, { host: { apply: () => { asked += 1; return { acknowledged: true }; } } }).receipt.status).toBe('rejected');
    expect(asked).toBe(0);
  });

  // V5-03 #401 #418
  it('with the decision agent unavailable the deterministic baseline applies and is labelled fallback applied', () => {
    const fb = buildFallbackPreflight({ route: ROUTE, hostCapabilities: HOST, config: CONFIG });
    expect(fb).toMatchObject({ status: 'fallback', executionLane: 'local-fix', activeCapabilities: ['impact'], verificationDepth: 'targeted' });
    expect(fb.lease).toMatchObject({ granted: 1, remaining: 1 });
    expect(applyPreflight(fb, { host: { apply: () => ({ acknowledged: true }) } }).receipt).toMatchObject({ status: 'applied', confirmation: 'fallback-applied' });
  });
});

describe('lease and cache epoch: reuse only while inputs are unchanged', () => {
  // V5-03 #158 #358
  it('a lease is reused for its granted units and every invalidation code forces a re decision', () => {
    let l = createLease(2, 'generation', { choices: [1, 2, 5] });
    l = consumeLease(l);
    expect(isLeaseActive(l)).toBe(true);
    for (const code of LEASE_INVALIDATION_CODES) {
      const dead = invalidateLease(l, code);
      expect(isLeaseActive(dead)).toBe(false);
      expect(dead.invalidationCodes).toEqual([code]);
      expect(() => consumeLease(dead)).toThrow(/inactive lease/);
    }
    expect(() => invalidateLease(l, 'just-because')).toThrow(/unknown lease invalidation code/);
  });

  // V5-03 #337 #298
  it('an unproven lane change closes the epoch and requires a fresh preflight while a non sensitive change keeps it', () => {
    const ep = createCacheEpoch({ id: 'e1' });
    expect(applyEpochChange(ep, { field: 'verificationDepth' })).toMatchObject({ changeMode: 'native-cache-safe', requiresPreflight: false, closedEpoch: null });
    const moved = applyEpochChange(ep, { field: 'executionLane' });
    expect(moved).toMatchObject({ changeMode: 'new-epoch', requiresPreflight: true });
    expect(moved.closedEpoch).toMatchObject({ id: 'e1', status: 'closed' });
    expect(moved.epoch).toMatchObject({ id: 'e1:next', parentId: 'e1', status: 'open' });
    expect(applyEpochChange(ep, { field: 'executionLane', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev' })).toMatchObject({ changeMode: 'native-cache-safe' });
  });
});
