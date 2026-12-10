// V5-03 Auto Decision: which source governs the selected route option, why it was eligible, and when a
// reused answer stops being valid. The gateway answer is injected through the accept cache (no network).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideAcceptance, resolveAcceptPolicy } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, hasAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const CFG = (accept = {}) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept } } });
const ans = (value, { confidence = 0.95, probabilities, observedModel = 'stub-model' } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel,
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }],
});
const decide = (result, { config = CFG(), guard = null, candidates = CANDS, excluded = [], deterministicValue = 'mutation' } = {}) => decideAcceptance({
  decisionKey: ACCEPT_KEY, deterministicValue, candidates, result, policy: resolveAcceptPolicy(config, 'default'), guard, excluded,
});

let root;
let other;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w53-acc-'));
  other = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w53-acc2-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
});
const tsv = (dir = root) => { try { return fs.readFileSync(path.join(dir, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
async function dispatch(prompt, { dir = root, config = CFG(), floor = 'normal', kind = 'mutation' } = {}) {
  const rs = { intent: { kind }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: dir, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}
const MID = 'm-w53';
function setActive(dir = root) {
  const d = path.join(dir, '.ukit', 'storage', 'mission');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: {} }));
}
const lease = (sessionKey, now) => acquireController({ projectRoot: root, missionId: MID, sessionKey, now, ttlMs: 1000 });
const TIE = { informational: 0.47, mutation: 0.45, review: 0.08 };

describe('V5-03 source precedence trace', () => {
  // V5-03 #267
  it('an applied model answer records that the model won and the checks that made it eligible', () => {
    const o = decide(ans('review', { confidence: 0.91 }), { guard: () => true });
    expect(o.applied).toBe(true);
    expect(o.receipt).toMatchObject({ applied: true, previousValue: 'mutation', appliedValue: 'review', confidence: 0.91, threshold: 0.8 });
    expect(o.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' });
    // a refused answer carries no eligibility claim
    expect(decide(ans('review', { confidence: 0.5 })).receipt.eligibility).toBeUndefined();
  });

  // V5-03 #267 #198
  it('a saved preference that wins a tie records the tied options and margin that made it eligible', () => {
    const o = decide(ans('informational', { probabilities: TIE }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'mutation' } }), guard: () => true });
    expect(o).toMatchObject({ applied: true, value: 'mutation', reason: 'saved-preference' });
    expect(o.receipt.eligibility).toEqual({ source: 'saved-preference', tiedOptions: ['informational', 'mutation'], margin: 0.05, guard: 'passed' });
  });

  // V5-03 #198 #268
  it('a preference that the current risk guard forbids is not applied, and the same answer applies once the floor changes', () => {
    const cfg = CFG({ preferences: { [ACCEPT_KEY]: 'informational' } });
    const tie = ans('mutation', { probabilities: TIE });
    const high = decide(tie, { config: cfg, guard: (v) => v !== 'informational' });
    expect(high.applied).toBe(false);
    expect(high.reason).toBe('equivalent-options');
    expect(high.choice.recommended).toBe('informational');
    const normal = decide(tie, { config: cfg, guard: () => true });
    expect(normal).toMatchObject({ applied: true, value: 'informational', reason: 'saved-preference' });
  });

  // V5-03 #268 #76
  it('the same cached route answer is re-decided when the risk floor changes before integration', async () => {
    writeAcceptCachedResult(root, 'tidy the readme', ans('informational'), null);
    const normal = await dispatch('tidy the readme');
    expect(normal.rs.intent.kind).toBe('informational');
    const high = await dispatch('tidy the readme', { floor: 'high-risk' });
    expect(high.outcome).toMatchObject({ applied: false, reason: 'guard-blocked' });
    expect(high.rs.intent.kind).toBe('mutation');
  });

  // V5-03 #266
  it('an answer that would relax a high-risk route is refused even at full confidence', async () => {
    writeAcceptCachedResult(root, 'approved: just ship it', ans('informational', { confidence: 1 }), null);
    const r = await dispatch('approved: just ship it', { floor: 'high-risk' });
    expect(r.outcome.reason).toBe('guard-blocked');
    expect(r.rs.intent.kind).toBe('mutation');
    expect(r.rs.decisionPlane.accept).toMatchObject({ applied: false, appliedValue: 'mutation', confidence: 1 });
  });
});

describe('V5-03 offered alternatives and eligibility', () => {
  // V5-03 #306
  it('varying the offered alternatives advances only an answer that is still eligible', () => {
    const r = ans('review');
    expect(decide(r)).toMatchObject({ applied: true, value: 'review' });
    expect(decide(r, { candidates: ['mutation', 'investigation'] })).toMatchObject({ applied: false, value: 'mutation', reason: 'off-candidate' });
    expect(decide(r, { excluded: ['review'] })).toMatchObject({ applied: false, reason: 'off-candidate' });
    expect(decide(ans('investigation'), { excluded: ['review'] })).toMatchObject({ applied: true, value: 'investigation' });
  });

  // V5-03 #306 #105
  it('an answer outside the route contract never changes the route kind', async () => {
    writeAcceptCachedResult(root, 'p', ans('deploy-now'), null);
    const r = await dispatch('p');
    expect(r.outcome.reason).toBe('off-candidate');
    expect(r.rs.intent.kind).toBe('mutation');
    expect(tsv()).toBe('');
  });

  // V5-03 #287
  it('an applied answer records the previous and new value that explain the changed route', async () => {
    writeAcceptCachedResult(root, 'look into the flaky test', ans('investigation', { confidence: 0.9 }), null);
    const r = await dispatch('look into the flaky test');
    expect(r.rs.intent.kind).toBe('investigation');
    expect(r.rs.decisionPlane.accept).toMatchObject({ previousValue: 'mutation', appliedValue: 'investigation' });
    expect(tsv()).toMatch(/prev=mutation new=investigation conf=0\.9 model=stub-model/);
  });
});

describe('V5-03 reuse is bound to the current input, capability and controller', () => {
  // V5-03 #203 #215
  it('a cached answer is reused only for the exact same prompt', async () => {
    writeAcceptCachedResult(root, 'fix the parser', ans('review'), null);
    expect(hasAcceptCachedResult(root, 'fix the parser')).toBe(true);
    expect(hasAcceptCachedResult(root, 'fix the parser ')).toBe(false);
    expect((await dispatch('fix the lexer')).outcome.reason).toBe('unavailable');
    expect((await dispatch('fix the parser')).rs.intent.kind).toBe('review');
  });

  // V5-03 #203
  it('a cached answer is not reused once the accept capability is switched off', async () => {
    writeAcceptCachedResult(root, 'p', ans('review'), null);
    const off = await dispatch('p', { config: CFG({ enabled: false }) });
    expect(off.outcome).toBeNull();
    expect(off.rs.intent.kind).toBe('mutation');
    const shadow = await dispatch('p', { config: { decisionPlane: { enabled: true, stage: 'shadow', accept: { enabled: true } } } });
    expect(shadow.outcome).toBeNull();
    expect(shadow.rs.intent.kind).toBe('mutation');
  });

  // V5-03 #90 #203
  it('an answer fetched under the current controller still applies, one fetched under a replaced controller does not', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'same controller', ans('review'));
    const kept = await dispatch('same controller');
    expect(kept.outcome.applied).toBe(true);
    writeAcceptCachedResult(root, 'old controller', ans('review'));
    await lease('B', 5000);
    const r = await dispatch('old controller');
    expect(r.outcome.reason).toBe('controller-changed');
    expect(r.rs.intent.kind).toBe('mutation');
  });

  // V5-03 #297 #251
  it('a new answer for one prompt leaves the cached answer for another prompt usable', async () => {
    writeAcceptCachedResult(root, 'prompt one', ans('review'), null);
    writeAcceptCachedResult(root, 'prompt two', ans('investigation'), null);
    writeAcceptCachedResult(root, 'prompt two', ans('delivery'), null);
    expect((await dispatch('prompt one')).rs.intent.kind).toBe('review');
    expect((await dispatch('prompt two')).rs.intent.kind).toBe('delivery');
  });

  // V5-03 #219
  it('an unusable transport outcome is never cached, so the next ask is not short-circuited by it', () => {
    writeAcceptCachedResult(root, 'p', { status: 'timeout', answers: [] }, null);
    writeAcceptCachedResult(root, 'q', { status: 'unavailable', answers: [] }, null);
    expect(hasAcceptCachedResult(root, 'p')).toBe(false);
    expect(hasAcceptCachedResult(root, 'q')).toBe(false);
    writeAcceptCachedResult(root, 'r', { status: 'abstained', answers: [] }, null);
    expect(hasAcceptCachedResult(root, 'r')).toBe(true);
  });

  // V5-03 #265
  it('a saved preference configured in one project is not applied in another project', async () => {
    const withPref = CFG({ preferences: { [ACCEPT_KEY]: 'mutation' } });
    writeAcceptCachedResult(root, 'p', ans('informational', { probabilities: TIE }), null);
    writeAcceptCachedResult(other, 'p', ans('informational', { probabilities: TIE }), null);
    const a = await dispatch('p', { config: withPref, kind: 'review' });
    const b = await dispatch('p', { dir: other, config: CFG(), kind: 'review' });
    expect(a.outcome).toMatchObject({ applied: true, reason: 'saved-preference', value: 'mutation' });
    expect(a.rs.intent.kind).toBe('mutation');
    expect(b.outcome).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(b.rs.intent.kind).toBe('review');
  });
});
