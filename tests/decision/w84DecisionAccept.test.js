// V5-14 w84: accept-path precedence for typed decisions (src/decision/accept.js) and the candidate-bound
// release authorization of the mission plan (plan.mjs publishDecision / explainMissing / guardCommand / grantRelease).
import { afterEach, describe, expect, it } from 'vitest';
import {
  decideAcceptance, resolveAcceptPolicy, detectEquivalence, OWNER_PREFERENCE_KEYS, DEFAULT_ACCEPT_THRESHOLD,
} from '../../src/decision/accept.js';
import { getDecision, validateEntry } from '../../src/decision/registry.js';
import { cleanRoots, setup } from '../mission/_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, recordDecision, recordRelease, intendMutation, confirmMutation,
  readPlan, publishDecision, explainMissing, guardCommand, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const ON = { decisionPlane: { accept: { enabled: true } } };
const policy = (extra = {}, stage = 'canary') => resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true, ...extra } } }, stage);
const answer = (value, probabilities, extra = {}) => ({
  status: 'accepted', contractVersion: 'c-7', observedModel: 'gpt-6-luna',
  answers: [{ decisionKey: KEY, validationStatus: 'valid', value, probabilities, ...extra }],
});
const decide = (args) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, policy: policy(), ...args });

describe('V5-14 accept policy: ready condition, precedence and configuration bounds', () => {
  // V5-14 #55
  it('the accept path is ready only on a canary or default plane with accept enabled and the plane not disabled', () => {
    expect(resolveAcceptPolicy(ON, 'canary').enabled).toBe(true);
    expect(resolveAcceptPolicy(ON, 'default').enabled).toBe(true);
    expect(resolveAcceptPolicy(ON, 'shadow').enabled).toBe(false);
    expect(resolveAcceptPolicy(ON, 'off').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { enabled: false, accept: { enabled: true } } }, 'canary').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: 'yes' } } }, 'canary').enabled).toBe(false);
  });

  // V5-14 #436
  it('on a shadow plane a confident valid recommendation is receipt only and the deterministic value stays in force', () => {
    const r = decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, policy: resolveAcceptPolicy(ON, 'shadow'),
      result: answer('mutation', { mutation: 0.97, informational: 0.03 }) });
    expect(r).toMatchObject({ applied: false, value: 'informational', reason: 'accept-disabled' });
    expect(r.receipt.appliedValue).toBe('informational');
  });

  // V5-14 #413
  it('out of range threshold and margin settings fall back to the documented defaults instead of widening the policy', () => {
    expect(policy({ confidenceThreshold: 1.5 }).threshold).toBe(DEFAULT_ACCEPT_THRESHOLD);
    expect(policy({ confidenceThreshold: 0 }).threshold).toBe(0.8);
    expect(policy({ confidenceThreshold: 0.9 }).threshold).toBe(0.9);
    expect(policy({ equivalenceMargin: 0.5 }).equivalenceMargin).toBe(0.05);
    expect(policy({ equivalenceMargin: 0.2 }).equivalenceMargin).toBe(0.2);
    expect(policy({ preferences: { [KEY]: '', other: 5, ok: 'mutation' } }).preferences).toEqual({ ok: 'mutation' });
  });

  // V5-14 #49
  it('owner preference routing comes from the real registry entry and an apply class is refused for publish constraints', () => {
    const entry = getDecision(KEY);
    expect(entry).toMatchObject({ applyClass: 'apply', ownerPreference: true });
    expect(OWNER_PREFERENCE_KEYS).toContain(KEY);
    const errs = validateEntry({ ...entry, decisionKey: 'x.publish.v1', hardConstraints: ['publish-gate'] }, 0, new Set());
    expect(errs.join(' ')).toMatch(/applyClass 'apply' is not allowed with a publish/);
  });

  // V5-14 #46
  it('the decision checks its capability inputs in order: policy, deterministic baseline, then an available result', () => {
    expect(decide({ policy: resolveAcceptPolicy(null, 'canary') }).reason).toBe('accept-disabled');
    expect(decide({ deterministicValue: '' }).reason).toBe('no-baseline');
    expect(decide({ result: null }).reason).toBe('unavailable');
    expect(decide({ result: { status: 'rejected' } }).reason).toBe('not-accepted');
  });
});

describe('V5-14 immediate eligible recommendation', () => {
  // V5-14 #152
  it('an applied recommendation records contract, observed model, confidence, threshold and its eligibility checks', () => {
    const r = decide({ result: answer('mutation', { mutation: 0.7 }, { confidence: 0.91 }), ownerPreference: false, guard: () => true });
    expect(r).toMatchObject({ applied: true, value: 'mutation', reason: null });
    expect(r.receipt).toMatchObject({ previousValue: 'informational', appliedValue: 'mutation', confidence: 0.91, threshold: 0.8,
      contractVersion: 'c-7', observedModel: 'gpt-6-luna', eligibility: { source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'passed' } });
  });

  // V5-14 #269
  it('a timed out or unavailable service is not treated as an effect and records UNKNOWN provenance', () => {
    for (const status of ['timeout', 'unavailable']) {
      const r = decide({ result: { status } });
      expect(r).toMatchObject({ applied: false, value: 'informational', reason: 'unavailable' });
      expect(r.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN', confidence: null });
    }
  });

  // V5-14 #268
  it('the same answer is reevaluated when the candidate set changes and is refused once it is off candidate or excluded', () => {
    const res = answer('review', { review: 0.95 }, { confidence: 0.95 });
    expect(decide({ result: res, ownerPreference: false }).applied).toBe(true);
    expect(decide({ result: res, ownerPreference: false, candidates: ['informational', 'mutation'] }).reason).toBe('off-candidate');
    expect(decide({ result: res, ownerPreference: false, excluded: ['review'] }).reason).toBe('off-candidate');
  });

  // V5-14 #258
  it('a model stated uncalibrated distribution never crosses the threshold but its stated value is kept on the receipt', () => {
    const r = decide({ result: answer('mutation', { mutation: 0.99 }, { calibration: 'uncalibrated', confidence: 0.99 }) });
    expect(r).toMatchObject({ applied: false, reason: 'uncalibrated', value: 'informational' });
    expect(r.receipt.confidence).toBe(0.99);
  });

  // V5-14 #240
  it('every non applied outcome keeps the deterministic value as the exact fallback and the call never throws', () => {
    expect(() => decideAcceptance()).not.toThrow();
    expect(decide({ result: answer('mutation', { mutation: 0.6 }), ownerPreference: false })).toMatchObject({ applied: false, reason: 'low-confidence', value: 'informational' });
    expect(decide({ result: answer('mutation', {}), ownerPreference: false }).reason).toBe('no-confidence');
    expect(decide({ result: answer('mutation', { mutation: 0.95 }), ownerPreference: false, guard: () => false })).toMatchObject({ reason: 'guard-blocked', value: 'informational' });
  });

  // V5-14 #78
  it('a missing or malformed answer hands back a typed reason naming what is outstanding', () => {
    expect(decide({ result: { status: 'accepted', answers: [] } }).reason).toBe('no-answer');
    expect(decide({ result: { status: 'accepted', answers: [{ decisionKey: KEY, validationStatus: 'invalid', value: 'mutation' }] } }).reason).toBe('invalid-answer');
    expect(decide({ result: { status: 'accepted', answers: [{ decisionKey: KEY, validationStatus: 'valid', value: 7 }] } }).reason).toBe('invalid-answer');
  });
});

describe('V5-14 genuine equivalent options and saved preferences', () => {
  const tie = answer('mutation', { mutation: 0.48, investigation: 0.46, informational: 0.06 });

  // V5-14 #288
  it('near tied options return a simple choice with the recommended option first instead of an auto apply', () => {
    const r = decide({ result: tie });
    expect(r).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'informational' });
    expect(r.choice.kind).toBe('simple-choice');
    expect(r.choice.options).toEqual([{ value: 'mutation', recommended: true }, { value: 'investigation', recommended: false }]);
  });

  // V5-14 #293
  it('the choice names the material difference with the score gap and each tied option score', () => {
    expect(decide({ result: tie }).choice.difference).toEqual({ gap: 0.02, scores: { mutation: 0.48, investigation: 0.46 } });
  });

  // V5-14 #214
  it('a saved owner preference among the tied options settles the tie without asking again', () => {
    const r = decide({ result: tie, policy: policy({ preferences: { [KEY]: 'investigation' } }) });
    expect(r).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(r.receipt.eligibility).toMatchObject({ source: 'saved-preference', tiedOptions: ['mutation', 'investigation'] });
    expect(decide({ result: tie }).applied).toBe(false);
  });

  // V5-14 #289
  it('a saved preference outside the current tie or blocked by the guard is rechecked and the owner choice returns', () => {
    expect(decide({ result: tie, policy: policy({ preferences: { [KEY]: 'review' } }) }).reason).toBe('equivalent-options');
    expect(decide({ result: tie, policy: policy({ preferences: { [KEY]: 'investigation' } }), guard: (v) => v !== 'investigation' }).reason).toBe('equivalent-options');
  });

  // V5-14 #355
  it('an excluded option never takes part in the comparison so the remaining clear leader is not a tie', () => {
    expect(detectEquivalence({ probabilities: { a: 0.5, b: 0.49, c: 0.01 }, candidates: ['a', 'b', 'c'], excluded: ['b'] })).toBeNull();
    expect(detectEquivalence({ probabilities: { a: 0.5, b: 0.49 }, candidates: ['a', 'b'] }).options).toEqual(['a', 'b']);
  });

  // V5-14 #350
  it('a wider configured margin turns a clear gap into an owner choice and a narrower one lets it apply', () => {
    const res = answer('mutation', { mutation: 0.86, investigation: 0.74 });
    expect(decide({ result: res }).applied).toBe(true);
    expect(decide({ result: res, policy: policy({ equivalenceMargin: 0.15 }) }).reason).toBe('equivalent-options');
  });

  // V5-14 #292
  it('an equivalent options outcome claims no effect: the receipt applied value is the deterministic one', () => {
    const r = decide({ result: tie });
    expect(r.receipt).toMatchObject({ applied: false, appliedValue: 'informational', reason: 'equivalent-options' });
  });

  // V5-14 #207
  it('an applied recommendation for a non preference key skips the tie routing and reports one clear final value', () => {
    const r = decideAcceptance({ decisionKey: 'verify.depth.v1', deterministicValue: 'light', candidates: ['light', 'full'], policy: policy(),
      result: { status: 'accepted', answers: [{ decisionKey: 'verify.depth.v1', validationStatus: 'valid', value: 'full', probabilities: { full: 0.81, light: 0.8 } }] } });
    expect(r).toMatchObject({ applied: true, value: 'full', reason: null });
    expect(r.choice).toBeUndefined();
  });
});

const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
async function plan(gates) {
  const c = await setup('w84');
  await setPlan({ ...P(c), objective: 'ship 9.1.0', milestones: [{ id: 'm1', title: 'ship' }], ...(gates ? { releaseGates: gates } : {}) });
  await setCandidate({ ...P(c), id: 'cand-a', version: '9.1.0' });
  return c;
}
const GATES = ['release-verify', 'review', 'release-grant'];
async function proofs(c, cand = 'cand-a') {
  await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv-1', candidate: cand });
  await addEvidence({ ...P(c), kind: 'review', ref: 'APPROVED', candidate: cand });
}

describe('V5-14 authentic effect authorization on the mission plan', () => {
  // V5-14 #131
  it('a publish depends on a candidate and every gate: nothing is eligible before they exist', async () => {
    const c = await setup('w84');
    await setPlan({ ...P(c), objective: 'x', milestones: [{ id: 'm', title: 'm' }] });
    expect(publishDecision(st(c), { version: '9.1.0' })).toEqual({ decision: 'not-eligible', missing: ['candidate', 'release-verify', 'review'] });
    expect(publishDecision(null, { version: '9.1.0' })).toEqual({ decision: 'not-eligible', missing: ['plan'] });
  });

  // V5-14 #408
  it('a partially met gate set names exactly the one gate still missing', async () => {
    const c = await plan(GATES);
    await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await grantRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a' });
    expect(publishDecision(st(c), { version: '9.1.0' })).toEqual({ decision: 'not-eligible', missing: ['review'] });
  });

  // V5-14 #238
  it('the ready condition is all gates plus an exact grant bound to the current candidate', async () => {
    const c = await plan(GATES);
    await proofs(c);
    expect(publishDecision(st(c), { version: '9.1.0' }).missing).toEqual(['release-grant']);
    await grantRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a', by: 'owner' });
    expect(publishDecision(st(c), { version: '9.1.0' })).toEqual({ decision: 'eligible', missing: [] });
  });

  // V5-14 #332
  it('a grant for another version or another action does not authorize this publish and the reason names it', async () => {
    const c = await plan(GATES);
    await proofs(c);
    await grantRelease({ ...P(c), version: '9.0.9', candidate: 'cand-a' });
    await grantRelease({ ...P(c), action: 'tag', version: '9.1.0', candidate: 'cand-a' });
    expect(publishDecision(st(c), { version: '9.1.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(c), { version: '9.1.0' })).toEqual(['release-grant: granted for tag@9.1.0, not publish@9.1.0']);
  });

  // V5-14 #335
  it('after a corrective candidate change the accepted gates and grant are stale and must be produced again', async () => {
    const c = await plan(GATES);
    await proofs(c);
    await grantRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a' });
    await setCandidate({ ...P(c), id: 'cand-b', version: '9.1.0' });
    expect(publishDecision(st(c), { version: '9.1.0' }).missing).toEqual(GATES);
    await proofs(c, 'cand-b');
    expect(publishDecision(st(c), { version: '9.1.0' }).missing).toEqual(['release-grant']);
  });

  // V5-14 #354
  it('an expired selection is explained per gate naming the superseded candidate and the current one', async () => {
    const c = await plan(GATES);
    await proofs(c);
    await setCandidate({ ...P(c), id: 'cand-b', version: '9.1.0' });
    expect(explainMissing(st(c), { version: '9.1.0' })).toEqual([
      'release-verify: bound to superseded candidate cand-a, current is cand-b',
      'review: bound to superseded candidate cand-a, current is cand-b',
      'release-grant: none recorded',
    ]);
  });

  // V5-14 #158
  it('re-asserting the unchanged candidate keeps its accepted evidence usable instead of re-running it', async () => {
    const c = await plan();
    await proofs(c);
    await setCandidate({ ...P(c), id: 'cand-a', version: '9.1.0' });
    expect(st(c).evidence.every((e) => !e.stale)).toBe(true);
    expect(publishDecision(st(c), { version: '9.1.0' }).decision).toBe('eligible');
  });

  // V5-14 #410
  it('a recorded decision, a failed check or a review of another candidate is not accepted in place of the gate evidence', async () => {
    const c = await plan(GATES);
    await recordDecision({ ...P(c), id: 'd1', decision: 'publish approved' });
    await addEvidence({ ...P(c), kind: 'release-verify', ref: 'rv', ok: false, candidate: 'cand-a' });
    await addEvidence({ ...P(c), kind: 'review', ref: 'rev', candidate: 'cand-other' });
    expect(publishDecision(st(c), { version: '9.1.0' }).missing).toEqual(GATES);
  });

  // V5-14 #338
  it('a recorded release without a post publish verification stays open as published unverified', async () => {
    const c = await plan();
    await recordRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a' });
    expect(publishDecision(st(c), { version: '9.1.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease({ ...P(c), version: '9.1.0', verifiedRef: 'npm view 9.1.0' });
    expect(publishDecision(st(c), { version: '9.1.0' })).toEqual({ decision: 'already-published', missing: [] });
  });

  // V5-14 #250
  it('a version the registry already serves without plan proof keeps the exact prerequisite visible', async () => {
    const c = await plan();
    await proofs(c);
    expect(publishDecision(st(c), { version: '9.1.0', registryVersion: '9.1.0' }).missing).toEqual(['post-publish-verify']);
  });

  // V5-14 #409
  it('a publish mutation already confirmed is never intended again so the side effect cannot duplicate', async () => {
    const c = await plan();
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@9.1.0' });
    expect(await intendMutation({ ...P(c), id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    await confirmMutation({ ...P(c), id: 'pub', outcome: 'success' });
    expect(await intendMutation({ ...P(c), id: 'pub', action: 'npm publish' })).toEqual({ ok: false, reason: 'already-done' });
    expect(st(c).mutations).toHaveLength(1);
  });

  // V5-14 #427
  it('an intent without a receipt is reconciled against the claim before closing and is never replayed blindly', async () => {
    const c = await plan();
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'pkg@9.1.0', head: 'aaaaaaaa11' });
    const r = reconcile(st(c), { head: 'bbbbbbbb22' });
    expect(r.mismatches[0]).toMatch(/mutation pub \(npm publish\) has an intent but no receipt; HEAD moved since the intent \(aaaaaaaa -> bbbbbbbb\)/);
    expect(r.actions[0]).toBe('check pkg@9.1.0 for npm publish; run ukit mission plan receipt pub success|absent — never replay blindly');
  });

  // V5-14 #149
  it('grant input failures keep their typed semantics: invalid without a version and no plan without a plan', async () => {
    const c = await setup('w84');
    expect(await grantRelease({ ...P(c), version: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await grantRelease({ ...P(c), version: '9.1.0' })).toEqual({ ok: false, reason: 'no-plan' });
    expect(readPlan(c.projectRoot, c.missionId)).toBeNull();
  });

  // V5-14 #159
  it('a grant keeps its explicit action, version, candidate and granter references', async () => {
    const c = await plan();
    await grantRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a', by: 'owner' });
    expect(st(c).evidence.find((e) => e.kind === 'release-grant')).toMatchObject({ ref: 'publish@9.1.0', candidate: 'cand-a', summary: 'granted by owner', stale: false });
  });
});

describe('V5-14 command guard: permission wait and independent progress', () => {
  // V5-14 #218
  it('a publish command is refused before it runs while the gates are unmet and names the missing gates', async () => {
    const c = await plan(GATES);
    await proofs(c);
    expect(guardCommand('npm publish --access public', { st: st(c) })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...P(c), version: '9.1.0', candidate: 'cand-a' });
    expect(guardCommand('npm publish --access public', { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-14 #174
  it('an owner stop pauses only side effect commands while reading and testing continue', () => {
    expect(guardCommand('git commit -m x', { stop: true })).toEqual({ allowed: false, kind: 'git', reason: 'owner-stop' });
    expect(guardCommand('yarn publish', { stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
    expect(guardCommand('npx vitest run tests/a.test.js', { stop: true })).toEqual({ allowed: true, kind: null });
    expect(guardCommand('git status', { stop: true })).toEqual({ allowed: true, kind: null });
  });

  // V5-14 #369
  it('without a stop git commits stay allowed even while the release gates are unmet', async () => {
    const c = await plan(GATES);
    expect(guardCommand('git -C repo commit -m x', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    expect(guardCommand('pnpm --filter pkg publish', { st: st(c) }).allowed).toBe(false);
  });

  // V5-14 #438
  it('an owner stop outranks an otherwise eligible publish decision', async () => {
    const c = await plan();
    await proofs(c);
    expect(publishDecision(st(c), { version: '9.1.0' }).decision).toBe('eligible');
    expect(publishDecision({ ...st(c), ownerStop: true }, { version: '9.1.0' })).toEqual({ decision: 'stopped', missing: [] });
    expect(guardCommand('npm publish', { st: { ...st(c), ownerStop: true } })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });
});
