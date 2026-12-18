// V5-14 decision adapter + next-action dispatcher: typed failure semantics, binding to the current prompt and
// controller, validation before effect, and visible reasons for anything the adapter could not observe.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decideAcceptance, resolveAcceptPolicy, ACCEPT_FALLBACK_REASONS } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, hasAcceptCachedResult, fetchAcceptDecisionInline, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const CFG = (accept = {}, stage = 'default') => ({ decisionPlane: { enabled: true, stage, accept: { enabled: true, ...accept } } });
const ans = (value, { confidence = 0.95, probabilities, validationStatus = 'valid', calibration } = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence, validationStatus, ...(probabilities ? { probabilities } : {}), ...(calibration ? { calibration } : {}) }],
});
const decide = (result, { config = CFG(), guard = null, excluded = [], deterministicValue = 'mutation' } = {}) => decideAcceptance({
  decisionKey: ACCEPT_KEY, deterministicValue, candidates: CANDS, result, policy: resolveAcceptPolicy(config, 'default'), guard, excluded,
});
const TIE = { review: 0.46, investigation: 0.44, mutation: 0.05 };

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w45-dec-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
async function dispatch(prompt, { config = CFG(), floor = 'normal' } = {}) {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}
const MID = 'm-w45';
function setActive() {
  const dir = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: {} }));
}
const lease = (sessionKey, now) => acquireController({ projectRoot: root, missionId: MID, sessionKey, now, ttlMs: 1000 });

describe('V5-14 option comparison and failure semantics', () => {
  // V5-14 #82
  it('an excluded option leaves the comparison so the remaining clear leader is applied', () => {
    const withAll = decide(ans('investigation', { probabilities: TIE }));
    expect(withAll).toMatchObject({ applied: false, reason: 'equivalent-options' });
    const filtered = decide(ans('investigation', { probabilities: TIE }), { excluded: ['review'] });
    expect(filtered).toMatchObject({ applied: true, value: 'investigation', reason: null });
    // an answer that names the excluded option itself is refused as off-candidate
    expect(decide(ans('review', { probabilities: TIE }), { excluded: ['review'] }).reason).toBe('off-candidate');
  });

  // V5-14 #88
  it('every unusable input maps to its own typed reason and keeps the deterministic value', () => {
    const cases = [
      [null, 'unavailable'],
      [{ status: 'timeout' }, 'unavailable'],
      [{ status: 'invalid' }, 'not-accepted'],
      [{ status: 'accepted', answers: [] }, 'no-answer'],
      [ans('review', { validationStatus: 'invalid' }), 'invalid-answer'],
      [ans('nonsense'), 'off-candidate'],
      [{ status: 'accepted', answers: [{ decisionKey: ACCEPT_KEY, value: 'review', validationStatus: 'valid' }] }, 'no-confidence'],
    ];
    for (const [result, reason] of cases) {
      const o = decide(result);
      expect(o).toMatchObject({ applied: false, reason, value: 'mutation' });
      expect(ACCEPT_FALLBACK_REASONS).toContain(reason);
    }
    expect(decide(ans('review'), { deterministicValue: null }).reason).toBe('no-baseline');
  });

  // V5-14 #296
  it('an uncalibrated near tie is not reported as equivalent options or a pass', () => {
    const o = decide(ans('review', { probabilities: TIE, calibration: 'uncalibrated' }));
    expect(o.applied).toBe(false);
    expect(o.reason).toBe('uncalibrated');
    expect(o.choice).toBeUndefined();
    expect(o.receipt.confidence).toBe(0.46);
  });

  // V5-14 #273
  it('a missing gateway observation stays visible as unavailable with UNKNOWN model and contract', () => {
    const o = decide(null);
    expect(o.receipt).toMatchObject({ applied: false, reason: 'unavailable', observedModel: 'UNKNOWN', contractVersion: 'UNKNOWN', appliedValue: 'mutation' });
  });

  // V5-14 #405
  it('the high risk guard still checks a saved preference and a clear leader', () => {
    const guard = (v) => v !== 'informational';
    const tie = { informational: 0.47, review: 0.45, mutation: 0.02 };
    const pref = decide(ans('informational', { probabilities: tie }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'informational' } }), guard });
    expect(pref.applied).toBe(false);
    expect(pref.reason).toBe('equivalent-options');
    expect(decide(ans('informational', { confidence: 0.99 }), { guard }).reason).toBe('guard-blocked');
  });

  // V5-14 #44
  it('a project default settles an equivalent outcome without asking again', () => {
    const o = decide(ans('review', { probabilities: TIE }), { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) });
    expect(o).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(o.choice).toBeUndefined();
  });

  // V5-14 #297
  it('changing the saved preference does not alter a decision that has a clear leader', () => {
    const clear = ans('review', { probabilities: { review: 0.9, investigation: 0.05 } });
    const a = decide(clear, { config: CFG({ preferences: { [ACCEPT_KEY]: 'investigation' } }) });
    const b = decide(clear, { config: CFG({ preferences: { [ACCEPT_KEY]: 'delivery' } }) });
    expect(a).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(b).toMatchObject({ applied: true, value: 'review', reason: null });
  });
});

describe('V5-14 dispatcher binding and effects', () => {
  // V5-14 #93
  it('a cached answer is bound to its own prompt and is not applied to another prompt', async () => {
    writeAcceptCachedResult(root, 'fix the parser', ans('review'), null);
    expect(hasAcceptCachedResult(root, 'fix the parser')).toBe(true);
    expect(hasAcceptCachedResult(root, 'fix the lexer')).toBe(false);
    const other = await dispatch('fix the lexer');
    expect(other.outcome.reason).toBe('unavailable');
    expect(other.rs.intent.kind).toBe('mutation');
    expect((await dispatch('fix the parser')).rs.intent.kind).toBe('review');
  });

  // V5-14 #346 #77
  it('a delayed recommendation launched under an earlier controller is refused and logged', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', ans('review'));
    await lease('B', 5000);
    const r = await dispatch('p');
    expect(r.outcome.applied).toBe(false);
    expect(r.outcome.reason).toBe('controller-changed');
    expect(r.rs.intent.kind).toBe('mutation');
    expect(tsv()).toMatch(/accept-refused/);
    expect(tsv()).toMatch(/controller-changed/);
  });

  // V5-14 #96
  it('validation happens before the route is changed and before any receipt row is written', async () => {
    writeAcceptCachedResult(root, 'p', ans('review', { validationStatus: 'invalid' }), null);
    const r = await dispatch('p');
    expect(r.outcome.reason).toBe('invalid-answer');
    expect(r.rs.intent.kind).toBe('mutation');
    expect(tsv()).toBe('');
  });

  // V5-14 #205 #264
  it('an applied decision logs its selection source, previous and new value and model in one short row', async () => {
    writeAcceptCachedResult(root, 'p', ans('review'), null);
    await dispatch('p');
    const rows = tsv().trim().split('\n').filter((l) => l.includes('accept-applied'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatch(/reason=confident-in-candidate prev=mutation new=review conf=0\.95 model=stub-model/);
    const checkpoint = rows[0].match(/reason=[^\t]*/)[0];
    expect(checkpoint.length).toBeLessThan(160);
  });

  // V5-14 #386
  it('accept never runs in an unsupported plane stage even with a cached answer', async () => {
    writeAcceptCachedResult(root, 'p', ans('review'), null);
    for (const stage of ['off', 'shadow']) {
      const r = await dispatch('p', { config: CFG({}, stage) });
      expect(r.outcome).toBeNull();
      expect(r.rs.intent.kind).toBe('mutation');
    }
  });

  // V5-14 #74
  it('with accept disabled the route summary is returned exactly as callers built it', async () => {
    writeAcceptCachedResult(root, 'p', ans('review'), null);
    const r = await dispatch('p', { config: { decisionPlane: { enabled: true, stage: 'default' } } });
    expect(r.outcome).toBeNull();
    expect(r.rs).toEqual({ intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } });
  });

  // V5-14 #95
  it('an adapter that cannot run returns a typed unavailable status and caches nothing', async () => {
    const rs = { intent: { kind: 'mutation' } };
    const ctx = { promptText: 'q' };
    expect(await fetchAcceptDecisionInline({ rootDir: root, config: CFG(), routeSummary: rs, routingContext: ctx, deadlineMs: 100 }))
      .toEqual({ status: 'unavailable', fallbackCode: 'no-budget' });
    expect(await fetchAcceptDecisionInline({ rootDir: root, config: { decisionPlane: { enabled: true, stage: 'off' } }, routeSummary: rs, routingContext: ctx, deadlineMs: 5000 }))
      .toEqual({ status: 'unavailable', fallbackCode: 'accept-disabled' });
    const bad = await fetchAcceptDecisionInline({ rootDir: root, config: CFG(), routeSummary: rs, routingContext: ctx, deadlineMs: 5000, cliPath: path.join(root, 'missing-cli.mjs') });
    expect(bad).toEqual({ status: 'unavailable', fallbackCode: 'adapter-spawn-failed' });
    expect(hasAcceptCachedResult(root, 'q')).toBe(false);
  });
});
