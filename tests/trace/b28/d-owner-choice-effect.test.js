// @test-size small
// b28 lane D2 — the owner answers the short choice and the answer's actual effect is observable: the tie offers the
// simple choice with a receipt row, the saved owner preference (saved-preference reason) is what the route then runs,
// and the operation (route summary intent + decisions.tsv receipts) shows both steps. Also: a material catalog-adoption
// failure (an unregistered decision key) never reaches the gateway and fails closed onto the deterministic escalate
// action; registering the key is the exact recovery. Real accept cache + decisions.tsv in a temp project; the only
// stand-in is the external gateway (spy transport / fake CLI). 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { createRuntimeDecider } from '../../../src/decision/runtimeDecide.js';
import { DECISION_REGISTRY } from '../../../src/decision/registry.js';

const CFG = (accept = {}, stage = 'default') => ({ decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } });
const ans = (value, { probabilities } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }],
});
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28d-choice-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
async function route(prompt, config) {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('genuine owner preference and its observable effect', () => {
  it('[V5-03:384] a tie offers the simple choice with a choice-offered receipt; the owner answering it is saved (saved-preference reason) and the route actually runs the chosen kind', async () => {
    writeAcceptCachedResult(root, 'p1', ans('review', { probabilities: TIE }), null);
    // the short choice is offered: recommended first, the difference named, nothing applied yet.
    const offered = await route('p1', CFG());
    expect(offered.outcome).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(offered.outcome.choice).toMatchObject({ kind: 'simple-choice', recommended: 'review' });
    expect(offered.outcome.choice.options.map((o) => [o.value, o.recommended])).toEqual([['review', true], ['investigation', false]]);
    expect(offered.outcome.choice.difference.scores).toMatchObject({ review: 0.46, investigation: 0.44 });
    // the offered choice left one receipt row behind, naming the choice, not an applied value.
    const tsv1 = tsv();
    expect(tsv1).toContain('choice-offered');
    expect(tsv1).toContain('reason=equivalent-options recommended=review options=review|investigation');
    expect(offered.rs.intent.kind).toBe('mutation'); // actual effect while waiting: the deterministic default runs
    // the owner answers the offered choice: the preference is saved and the NEXT route applies it.
    const applied = await route('p1', CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }));
    expect(applied.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(applied.outcome.choice).toBeUndefined();
    // the actual effect on the operation: the route summary now runs the owner's kind, not the default.
    expect(applied.rs.intent.kind).toBe('investigation');
    expect(applied.rs.decisionPlane.accept).toMatchObject({ applied: true, reason: 'saved-preference', appliedValue: 'investigation', receiptVersion: 1 });
    const tsv2 = tsv();
    expect(tsv2).toContain('accept-applied');
    expect(tsv2).toContain('reason=saved-preference prev=mutation new=investigation');
    // the applied receipt keeps the winning source and the checks that made it eligible.
    expect(applied.outcome.receipt.eligibility).toMatchObject({ source: 'saved-preference', tiedOptions: ['review', 'investigation'] });
  });

  it('[V5-06:240] an unregistered decision key (catalog-adoption failure) never reaches the gateway and fails closed onto the deterministic action; registering the key is the exact recovery', async () => {
    const hits = vi.fn();
    const client = { requestBatch: async (...a) => {
      hits(...a);
      return { status: 'accepted', answers: [{ decisionKey: 'runtime.unregistered.key.v1', value: 'escalate', validationStatus: 'valid', confidence: 0.9 }] };
    } };
    const decider = createRuntimeDecider({ client });
    // material failure: a key outside the shipped catalog.
    const ghost = await decider.decide({ action: 'model_decision', priority: 'decision', decisionKey: 'runtime.unregistered.key.v1', reason: 'ambiguous' });
    expect(hits).not.toHaveBeenCalled(); // an unregistered question is never sent to the gateway
    expect(ghost).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
    expect(ghost.confidence).toBeUndefined(); // no invented confidence on the fallback
    // recovery condition, exactly: the key registered in the catalog -> the same item is admitted to the gateway.
    const registered = createRuntimeDecider({
      client,
      registry: {
        getDecision: (key) => (key === 'runtime.unregistered.key.v1'
          ? { decisionKey: key, schemaVersion: 1, kind: 'choice', instruction: 'pick', candidates: ['a', 'b'] }
          : DECISION_REGISTRY.getDecision(key)),
      },
    });
    const admitted = await registered.decide({ action: 'model_decision', priority: 'decision', decisionKey: 'runtime.unregistered.key.v1' });
    expect(hits).toHaveBeenCalledTimes(1);
    expect(admitted).toMatchObject({ decidedBy: 'model', decisionKey: 'runtime.unregistered.key.v1', action: 'escalate' });
    // and a non-object item keeps the same exact fallback (never throws).
    expect(await decider.decide(null)).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
  });
});
