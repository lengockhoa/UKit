// @test-size small
// Wave 10 (N=4) V5-03 decision authority: accept policy picks the governing source, exposes only
// consequential uncertainty, and keeps the deterministic value in force on every non-applied outcome. Pure, no I/O.
import { describe, it, expect } from 'vitest';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { createRuntimeDecider, createVmClassifyFn } from '../../src/decision/runtimeDecide.js';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review'];
const policy = (accept = {}) => resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, ...accept } } }, 'default');
const answer = (value, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub', answers: [{ decisionKey: KEY, value, validationStatus: 'valid', ...extra }] });
const run = (result, extra = {}) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result, policy: policy(), ...extra });
const CLEAR = answer('mutation', { confidence: 0.95, probabilities: { mutation: 0.95, investigation: 0.03, informational: 0.02 } });
const TIE = answer('review', { confidence: 0.47, probabilities: { review: 0.47, investigation: 0.45, mutation: 0.05, informational: 0.03 } });

describe('authority precedence in the accept policy', () => {
  // V5-03 #67
  it('a clear current model answer governs over the deterministic baseline and exposes no owner choice', () => {
    const r = run(CLEAR);
    expect(r).toMatchObject({ applied: true, value: 'mutation' });
    expect(r.choice).toBeUndefined();
    expect(r.receipt).toMatchObject({ previousValue: 'informational', appliedValue: 'mutation' });
  });

  // V5-03 #67
  it('only a consequential tie is exposed to the owner: a tie yields one recommended choice, low confidence yields none', () => {
    const tie = run(TIE);
    expect(tie.applied).toBe(false);
    expect(tie.reason).toBe('equivalent-options');
    expect(tie.choice.recommended).toBe('review');
    expect(tie.choice.options.map((o) => o.value)).toEqual(['review', 'investigation']);
    expect(tie.choice.options.filter((o) => o.recommended)).toHaveLength(1);
    const low = run(answer('mutation', { confidence: 0.4, probabilities: { mutation: 0.7, investigation: 0.1, informational: 0.1, review: 0.1 } }));
    expect(low.reason).toBe('low-confidence');
    expect(low.choice).toBeUndefined();
  });

  // V5-03 #488
  it('the receipt names the exact source that governed the selected option: model versus saved preference', () => {
    expect(run(CLEAR).receipt.eligibility.source).toBe('model');
    const saved = decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result: TIE, policy: policy({ preferences: { [KEY]: 'investigation' } }) });
    expect(saved).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(saved.receipt.eligibility).toMatchObject({ source: 'saved-preference', tiedOptions: ['review', 'investigation'] });
  });

  // V5-03 #67
  it('a saved preference that is not among the tied options does not override the current evidence', () => {
    const r = decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result: TIE, policy: policy({ preferences: { [KEY]: 'mutation' } }) });
    expect(r.applied).toBe(false);
    expect(r.reason).toBe('equivalent-options');
  });

  // V5-03 #278
  it('the dependent guard is checked before either source is accepted', () => {
    const seen = [];
    const guard = (v) => { seen.push(v); return false; };
    expect(run(CLEAR, { guard })).toMatchObject({ applied: false, reason: 'guard-blocked', value: 'informational' });
    const savedBlocked = decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result: TIE, policy: policy({ preferences: { [KEY]: 'investigation' } }), guard });
    expect(savedBlocked.applied).toBe(false);
    expect(seen).toEqual(['mutation', 'investigation']);
    expect(run(CLEAR, { guard: () => true }).receipt.eligibility.guard).toBe('passed');
  });

  // V5-03 #489
  it('supported actions derive from current resources: an excluded option is never selected or counted in a tie', () => {
    expect(run(CLEAR, { excluded: ['mutation'] })).toMatchObject({ applied: false, reason: 'off-candidate' });
    const result = answer('review', { confidence: 0.9, probabilities: { review: 0.5, investigation: 0.47, mutation: 0.02, informational: 0.01 } });
    // with investigation unavailable the near-tie disappears and review is applied
    expect(run(result, { excluded: ['investigation'] })).toMatchObject({ applied: true, value: 'review' });
    expect(run(result).reason).toBe('equivalent-options');
  });

  // V5-03 #487
  it('advice causes an observable selected operation only when enabled: the applied value differs from the baseline', () => {
    const on = run(CLEAR);
    const off = decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result: CLEAR, policy: resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'shadow') });
    expect(on.value).not.toBe('informational');
    expect(off).toMatchObject({ applied: false, reason: 'accept-disabled', value: 'informational' });
  });
});

describe('failure semantics stay conservative for callers', () => {
  const failing = [
    ['accept-disabled', () => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, result: CLEAR, policy: resolveAcceptPolicy(null, 'off') })],
    ['unavailable', () => run({ status: 'timeout' })],
    ['unavailable', () => run(null)],
    ['not-accepted', () => run({ status: 'blocked-sensitive' })],
    ['no-answer', () => run({ status: 'accepted', answers: [] })],
    ['invalid-answer', () => run({ status: 'accepted', answers: [{ decisionKey: KEY, value: 'mutation', validationStatus: 'invalid' }] })],
    ['off-candidate', () => run(answer('deploy', { confidence: 0.99 }))],
    ['no-confidence', () => run(answer('mutation'))],
    ['low-confidence', () => run(answer('mutation', { confidence: 0.5 }))],
    ['uncalibrated', () => run(answer('mutation', { confidence: 0.99, calibration: 'uncalibrated' }))],
    ['no-baseline', () => decideAcceptance({ decisionKey: KEY, deterministicValue: null, candidates: CANDS, result: CLEAR, policy: policy() })],
  ];
  // V5-03 #74 #180 #315
  it.each(failing)('a %s outcome keeps the deterministic value in force and records it as applied nothing', (reason, make) => {
    const r = make();
    expect(r.applied).toBe(false);
    expect(r.reason).toBe(reason);
    expect(r.value).toBe(r.receipt.previousValue);
    expect(r.receipt.appliedValue).toBe(r.receipt.previousValue);
    expect(r.receipt.receiptVersion).toBe(1);
  });

  // V5-03 #180
  it('malformed inputs never throw', () => {
    expect(() => decideAcceptance()).not.toThrow();
    expect(decideAcceptance().applied).toBe(false);
  });
});

describe('runtime decider provider usage', () => {
  const stub = (reply) => { const calls = []; return { calls, requestBatch: async (req) => { calls.push(req); return reply; } }; };
  const wake = { action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'unparseable_payload', nodeId: 'n7', planInstanceId: 'p3' };
  const good = { status: 'accepted', checkpoint: 'cp-1', batchId: 'b-42', requestFingerprint: 'fp-abc', answers: [{ decisionKey: 'runtime.wake_needed.v1', value: 'escalate', validationStatus: 'valid' }] };

  // V5-03 #301 #308 #490
  it('a mixed batch makes zero calls for known signals and exactly one for the ambiguous item, with the observed operation referenced', async () => {
    const client = stub(good);
    const d = createRuntimeDecider({ client });
    const known = [{ action: 'continue_observe' }, { action: 'notify' }, { action: 'ignore' }, { action: 'retry' }];
    const out = [];
    for (const item of [...known, wake]) out.push(await d.decide(item));
    expect(client.calls).toHaveLength(1);
    expect(out.slice(0, 4)).toEqual(known);
    expect(out[4]).toMatchObject({ decidedBy: 'model', action: 'escalate', checkpoint: 'cp-1', batchId: 'b-42', requestFingerprint: 'fp-abc' });
  });

  // V5-03 #98
  it('the request keeps the decision key and the node and plan references of the scoped item', async () => {
    const client = stub(good);
    await createRuntimeDecider({ client }).decide(wake);
    expect(client.calls[0].statePacket).toMatchObject({ decisionKey: 'runtime.wake_needed.v1', nodeId: 'n7', planInstanceId: 'p3', reason: 'unparseable_payload' });
    expect(client.calls[0].questions[0]).toMatchObject({ decisionKey: 'runtime.wake_needed.v1', candidates: ['continue_observe', 'escalate'] });
  });

  // V5-03 #98
  it('the vm classify path carries the node id and plan instance id into the scoped request', async () => {
    const client = stub({ status: 'accepted', answers: [{ decisionKey: 'runtime.node_route.v1', value: 'completed', validationStatus: 'valid' }] });
    const verdict = await createVmClassifyFn({ client })({ eventType: 'weird' }, { nodeId: 'node-9', planInstanceId: 'plan-2' });
    expect(verdict).toEqual({ action: 'route', outcome: 'completed', decisionKey: 'runtime.node_route.v1' });
    expect(client.calls[0].statePacket).toMatchObject({ nodeId: 'node-9', planInstanceId: 'plan-2', reason: 'vm_unrouted:weird' });
  });

  // V5-03 #315
  it('an unavailable provider leaves the effect open: a conservative fallback, never a model-decided action', async () => {
    const r = await createRuntimeDecider({ client: stub({ status: 'timeout' }) }).decide(wake);
    expect(r).toEqual({ decidedBy: 'fallback', code: 'timeout', action: 'escalate' });
    const stall = await createRuntimeDecider({ client: stub({ status: 'unavailable' }) }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1' });
    expect(stall).toMatchObject({ decidedBy: 'fallback', action: 'continue_observe' });
  });

  // V5-03 #180
  it('input and failure semantics: bad item, unregistered key and a throwing client all fall back without throwing or calling', async () => {
    const client = stub(good);
    const d = createRuntimeDecider({ client });
    expect(await d.decide('nope')).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    expect(await d.decide({ action: 'model_decision', decisionKey: 'runtime.unknown.v1' })).toMatchObject({ decidedBy: 'fallback', code: 'invalid' });
    expect(client.calls).toHaveLength(0);
    const boom = createRuntimeDecider({ client: { requestBatch: async () => { throw new Error('x'); } } });
    expect(await boom.decide({ action: 'model_decision', decisionKey: 'runtime.safe_retry.v1' })).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'no_retry' });
  });
});
