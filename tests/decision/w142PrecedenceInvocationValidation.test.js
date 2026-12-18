// @test-size medium
// V5-03 #74 authority precedence vs caller-relied behaviour; #101 recommendation invocation and result validation.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { createRuntimeDecider } from '../../src/decision/runtimeDecide.js';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w142-prec-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const CFG = (accept = {}, plane = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept }, ...plane } });
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };
const ans = (value, { confidence = 0.95, probabilities } = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'm', answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }] });
const route = (floor = 'normal') => ({ intent: { kind: 'mutation' }, riskFloor: { floor } });
const run = async (prompt, config, rs = route()) => { const o = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt }); await o?.logged; return { rs, o }; };
const tsvExists = () => fs.existsSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'));

describe('V5-03 authority precedence compared with behaviour its callers depend on', () => {
  // V5-03 #74
  it('callers that never enabled accept get null and a route byte-identical to the one they passed in, with no receipt written', async () => {
    writeAcceptCachedResult(root, 'p', ans('review', { confidence: 0.99 }), null);
    for (const cfg of [{}, null, CFG({ enabled: false }), CFG({}, { stage: 'shadow' })]) {
      const rs = route();
      const before = JSON.stringify(rs);
      expect(applyRouteDecisionAccept({ rootDir: root, config: cfg, routeSummary: rs, promptText: 'p' })).toBeNull();
      expect(JSON.stringify(rs)).toBe(before);
    }
    expect(tsvExists()).toBe(false);
  });

  // V5-03 #74
  it('precedence order the callers rely on: the risk guard beats a saved preference and the model, which beat the deterministic value', async () => {
    const prefCfg = CFG({ preferences: { [ACCEPT_KEY]: 'informational' } });
    // guard > saved preference: the preferred option is a tied informational one, but the route is high-risk —
    // the high-risk route refuses to auto-apply the tie (equivalent-options), so the deterministic mutation intent stands
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: { informational: 0.46, review: 0.45, mutation: 0.05 } }), null);
    const guarded = await run('tie', prefCfg, route('high-risk'));
    expect(guarded.o).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(guarded.rs.intent.kind).toBe('mutation');
    // saved preference > model recommendation inside a genuine tie, on a normal route
    const preferred = await run('tie', prefCfg, route('normal'));
    expect(preferred.o).toMatchObject({ applied: true, value: 'informational', reason: 'saved-preference' });
    // model > deterministic when clear and eligible
    writeAcceptCachedResult(root, 'clear', ans('review'), null);
    expect((await run('clear', CFG())).rs.intent.kind).toBe('review');
    // deterministic stands when the model is unsure
    writeAcceptCachedResult(root, 'unsure', ans('review', { confidence: 0.4 }), null);
    const unsure = await run('unsure', CFG());
    expect(unsure.rs.intent.kind).toBe('mutation');
    expect(unsure.o.reason).toBe('low-confidence');
  });

  // V5-03 #74
  it('a saved preference never overrides a clear leader, so a caller with a preference still gets the model when the model is decisive', async () => {
    writeAcceptCachedResult(root, 'lead', ans('review', { probabilities: { review: 0.9, investigation: 0.05 } }), null);
    const r = await run('lead', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(r.o).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(r.rs.decisionPlane.accept).toMatchObject({ previousValue: 'mutation', appliedValue: 'review' });
  });
});

describe('V5-03 recommendation invocation and result validation (runtime decider)', () => {
  const stub = (reply) => { const calls = []; return { calls, requestBatch: async (req) => { calls.push(req); return reply; } }; };
  const item = { action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'unparseable_payload' };
  const acc = (answers) => ({ status: 'accepted', answers });

  // V5-03 #101
  it('invocation: exactly one request per ambiguous item with its key, and none for a locally known signal', async () => {
    const client = stub(acc([{ decisionKey: 'runtime.wake_needed.v1', value: 'escalate', validationStatus: 'valid' }]));
    const d = createRuntimeDecider({ client });
    await d.decide({ action: 'notify' });
    expect(client.calls).toHaveLength(0);
    await d.decide(item);
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].boundary).toBe('runtime');
    expect(client.calls[0].questions).toHaveLength(1);
    expect(client.calls[0].questions[0].decisionKey).toBe('runtime.wake_needed.v1');
  });

  // V5-03 #101
  it('validation: only a valid answer for the asked key is used; a wrong-key or invalid answer falls back to the conservative action', async () => {
    const good = await createRuntimeDecider({ client: stub(acc([{ decisionKey: 'runtime.wake_needed.v1', value: 'continue_observe', validationStatus: 'valid' }])) }).decide(item);
    expect(good).toMatchObject({ decidedBy: 'model', action: 'continue_observe' });
    const wrongKey = await createRuntimeDecider({ client: stub(acc([{ decisionKey: 'runtime.stall_action.v1', value: 'continue_observe', validationStatus: 'valid' }])) }).decide(item);
    expect(wrongKey).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    const invalid = await createRuntimeDecider({ client: stub(acc([{ decisionKey: 'runtime.wake_needed.v1', value: 'continue_observe', validationStatus: 'invalid' }])) }).decide(item);
    expect(invalid).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    expect(await createRuntimeDecider({ client: stub({ status: 'accepted' }) }).decide(item)).toEqual({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
  });

  // V5-03 #101
  it('validation: the confidence floor is enforced at its edge, per key, and an absent confidence is not treated as low', async () => {
    const mk = (confidence) => stub(acc([{ decisionKey: 'runtime.wake_needed.v1', value: 'continue_observe', validationStatus: 'valid', ...(confidence === undefined ? {} : { confidence }) }]));
    const at = await createRuntimeDecider({ client: mk(0.6) }).decide(item);
    expect(at).toMatchObject({ decidedBy: 'model', action: 'continue_observe', confidence: 0.6 });
    expect(await createRuntimeDecider({ client: mk(0.59) }).decide(item)).toEqual({ decidedBy: 'fallback', code: 'low_confidence', action: 'escalate' });
    expect((await createRuntimeDecider({ client: mk(undefined) }).decide(item)).decidedBy).toBe('model');
    // a stricter per-key floor rejects what the default accepts
    const strict = createRuntimeDecider({ client: mk(0.8), confidenceFloor: { 'runtime.wake_needed.v1': 0.9 } });
    expect(await strict.decide(item)).toMatchObject({ decidedBy: 'fallback', code: 'low_confidence' });
  });

  // V5-03 #101
  it('validation: each non-accepted batch status maps to its own fallback code instead of a model decision', async () => {
    for (const [status, code] of [['timeout', 'timeout'], ['invalid', 'invalid'], ['abstained', 'abstained'], ['unavailable', 'unavailable'], ['unsupported', 'unavailable'], ['blocked-sensitive', 'invalid']]) {
      expect(await createRuntimeDecider({ client: stub({ status }) }).decide(item), status).toEqual({ decidedBy: 'fallback', code, action: 'escalate' });
    }
  });
});
