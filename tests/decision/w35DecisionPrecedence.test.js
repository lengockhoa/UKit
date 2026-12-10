// V5-14 decision precedence and immediate eligible recommendation, proven through the shipped
// accept policy (decideAcceptance) and the route dispatcher (applyRouteDecisionAccept) with stub data.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideAcceptance, resolveAcceptPolicy } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { setPlan, setCandidate, addEvidence, readPlan, publishDecision } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const CFG = (accept = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept } } });
const ans = (value, { confidence = 0.95, probabilities } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }],
});
const decide = (result, { config = CFG(), guard = null, excluded = [] } = {}) => decideAcceptance({
  decisionKey: ACCEPT_KEY, deterministicValue: 'mutation', candidates: CANDS, result,
  policy: resolveAcceptPolicy(config, 'default'), guard, excluded,
});
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w35-prec-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
async function dispatch(prompt, { config = CFG(), floor = 'normal' } = {}) {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('V5-14 effective selection follows the governing source', () => {
  // V5-14 #43
  it('a saved preference applies inside its own decision key and tie only', () => {
    const inScope = decide(ans('review', { probabilities: TIE }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) });
    expect(inScope).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    // the same value saved under another decision key is outside its scope: the owner still gets the choice
    const otherKey = decide(ans('review', { probabilities: TIE }), { config: CFG({ preferences: { 'route.rigor.v1': 'investigation' } }) });
    expect(otherKey).toMatchObject({ applied: false, reason: 'equivalent-options' });
    // a preference for an option outside the tie never overrides a clear leader
    const clear = decide(ans('review', { probabilities: { review: 0.9, investigation: 0.05 } }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) });
    expect(clear).toMatchObject({ applied: true, value: 'review', reason: null });
  });

  // V5-14 #247
  it('each case records its governing source and the actual selection on the receipt', () => {
    const cases = [
      [decide(ans('review')), null, 'review', true],
      [decide(ans('review', { probabilities: TIE }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) }), 'saved-preference', 'investigation', true],
      [decide({ status: 'unavailable' }), 'unavailable', 'mutation', false],
      [decide(ans('review', { probabilities: TIE })), 'equivalent-options', 'mutation', false],
      [decide(ans('review', { confidence: 0.5 })), 'low-confidence', 'mutation', false],
    ];
    for (const [o, reason, selected, applied] of cases) {
      expect(o.receipt).toMatchObject({ decisionKey: ACCEPT_KEY, reason, appliedValue: selected, previousValue: 'mutation', applied });
      expect(o.value).toBe(selected);
    }
  });

  // V5-14 #256
  it('precedence is complete: guard beats saved preference, preference beats recommendation, recommendation beats default', () => {
    const pref = CFG({ preferences: { [ACCEPT_KEY]: 'informational' } });
    const tie = { informational: 0.47, review: 0.46 };
    // preference over the model recommendation inside a tie
    expect(decide(ans('review', { probabilities: tie }), { config: pref }).value).toBe('informational');
    // a guard refusing the preferred value wins over the preference (no partial precedence)
    const guarded = decide(ans('review', { probabilities: tie }), { config: pref, guard: (v) => v !== 'informational' });
    expect(guarded).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    // recommendation over the deterministic default when clear
    expect(decide(ans('review')).value).toBe('review');
    // default stands when the source is unavailable
    expect(decide(null).value).toBe('mutation');
  });

  // V5-14 #62
  it('a recommended action outside the task candidate set or excluded by the actual constraints is refused', () => {
    const offScope = decideAcceptance({ decisionKey: ACCEPT_KEY, deterministicValue: 'mutation', candidates: ['mutation', 'review'], result: ans('delivery', { confidence: 0.99 }), policy: resolveAcceptPolicy(CFG(), 'default') });
    expect(offScope).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    const excluded = decide(ans('delivery', { confidence: 0.99 }), { excluded: ['delivery'] });
    expect(excluded).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
    expect(decide(ans('delivery', { confidence: 0.99 })).applied).toBe(true); // same answer in scope applies
  });
});

describe('V5-14 immediate eligible recommendation through the route dispatcher', () => {
  // V5-14 #261 #422
  it('a clear recommendation applies end to end with no question and an applied row in decisions.tsv', async () => {
    writeAcceptCachedResult(root, 'p1', ans('review'), null);
    const { rs, outcome } = await dispatch('p1');
    expect(rs.intent.kind).toBe('review');
    expect(outcome.choice).toBeUndefined();
    expect(rs.decisionPlane.accept).toMatchObject({ applied: true, previousValue: 'mutation', appliedValue: 'review' });
    expect(tsv()).toContain('accept-applied');
    expect(tsv()).toContain('prev=mutation new=review');
  });

  // V5-14 #265
  it('changing one material input (the answer for the prompt) updates the selection', async () => {
    writeAcceptCachedResult(root, 'p1', ans('review'), null);
    expect((await dispatch('p1')).rs.intent.kind).toBe('review');
    writeAcceptCachedResult(root, 'p1', ans('investigation'), null);
    expect((await dispatch('p1')).rs.intent.kind).toBe('investigation');
    // a different prompt has no answer of its own: the deterministic value stands
    const other = await dispatch('p2');
    expect(other.rs.intent.kind).toBe('mutation');
    expect(other.outcome.reason).toBe('unavailable');
  });

  // V5-14 #279
  it('discriminates the threshold edge and the high-risk guard (partial implementations fail here)', async () => {
    expect(decide(ans('review', { confidence: 0.8 })).applied).toBe(true);
    expect(decide(ans('review', { confidence: 0.79 }))).toMatchObject({ applied: false, reason: 'low-confidence' });
    writeAcceptCachedResult(root, 'risky', ans('informational', { confidence: 0.99 }), null);
    const high = await dispatch('risky', { floor: 'high-risk' });
    expect(high.outcome.reason).toBe('guard-blocked');
    expect(high.rs.intent.kind).toBe('mutation');
    expect((await dispatch('risky')).rs.intent.kind).toBe('informational');
  });

  // V5-14 #404
  it('an attractive high-confidence out-of-scope answer stays outside execution', async () => {
    writeAcceptCachedResult(root, 'p-off', ans('rewrite-everything', { confidence: 0.999 }), null);
    const { rs, outcome } = await dispatch('p-off');
    expect(outcome).toMatchObject({ applied: false, reason: 'off-candidate' });
    expect(rs.intent.kind).toBe('mutation');
    expect(tsv()).not.toContain('rewrite-everything');
  });
});

describe('V5-14 genuine equivalent options', () => {
  // V5-14 #282 #424
  it('two equivalent strategies yield one short choice with the supported default first', async () => {
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: TIE }), null);
    const { rs, outcome } = await dispatch('tie');
    expect(outcome.choice.kind).toBe('simple-choice');
    expect(outcome.choice.options).toEqual([{ value: 'review', recommended: true }, { value: 'investigation', recommended: false }]);
    expect(rs.intent.kind).toBe('mutation'); // nothing applied while the owner picks
    expect(tsv()).toContain('reason=equivalent-options recommended=review options=review|investigation');
  });

  // V5-14 #283 #423
  it('with a saved default the dispatcher applies the equivalent option automatically', async () => {
    writeAcceptCachedResult(root, 'tie', ans('review', { probabilities: TIE }), null);
    const { rs, outcome } = await dispatch('tie', { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) });
    expect(outcome.choice).toBeUndefined();
    expect(rs.intent.kind).toBe('investigation');
    expect(tsv()).toContain('reason=saved-preference prev=mutation new=investigation');
  });
});

describe('V5-14 four-case acceptance', () => {
  // V5-14 #402 #431
  it('clear, default, genuine tie and missing grant each give a distinct outcome', async () => {
    const clear = decide(ans('review'));
    const dflt = decide({ status: 'timeout' });
    const tie = decide(ans('review', { probabilities: TIE }));
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const c = { projectRoot: root, missionId };
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'publish', title: 'publish' }], releaseGates: ['release-verify', 'release-grant'] });
    await setCandidate({ ...c, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    const grant = publishDecision(readPlan(root, missionId), { version: '1.0.0' });
    const outcomes = [
      clear.applied && !clear.choice ? 'applied' : 'x',
      !dflt.applied && dflt.value === 'mutation' && !dflt.choice ? 'default' : 'x',
      !tie.applied && tie.choice?.kind === 'simple-choice' ? 'choice' : 'x',
      grant.decision === 'not-eligible' && grant.missing.join() === 'release-grant' ? 'needs-grant' : 'x',
    ];
    expect(outcomes).toEqual(['applied', 'default', 'choice', 'needs-grant']);
  });
});
