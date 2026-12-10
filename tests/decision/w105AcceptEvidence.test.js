// @test-size small
// V5-14 wave 10: decision adapter keeps clear status for what it cannot observe, records the equivalent-options choice,
// never throws on bad input, and pending confirmations stay bound to task and expiry. Pure in-process + temp dirs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decideAcceptance, detectEquivalence, resolveAcceptPolicy } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import { proposeConfirmation, readPendingConfirmation, resolveConfirmation, confirmationFile } from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'review'];
const POLICY = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true } } }, 'default');
const ok = (value, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'm1', answers: [{ decisionKey: KEY, value, validationStatus: 'valid', ...extra }] });
const run = (over = {}) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, policy: POLICY, ...over });

const dirs = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w105-'))); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

describe('V5-14 decision adapter evidence', () => {
  // V5-14 #156 #217
  it('an adapter that cannot observe an answer keeps a typed unavailable status and the deterministic value', () => {
    for (const result of [null, { status: 'unavailable' }, { status: 'timeout' }]) {
      const r = run({ result });
      expect(r).toMatchObject({ applied: false, value: 'informational', reason: 'unavailable' });
      expect(r.receipt).toMatchObject({ applied: false, appliedValue: 'informational', observedModel: 'UNKNOWN', contractVersion: 'UNKNOWN' });
    }
  });

  // V5-14 #69 #100 #130
  it('an applied receipt records the source that won and the observed model, distinct for model and saved preference', () => {
    const model = run({ result: ok('mutation', { confidence: 0.95 }) });
    expect(model.receipt.eligibility.source).toBe('model');
    expect(model.receipt).toMatchObject({ observedModel: 'm1', contractVersion: 'c1', previousValue: 'informational', appliedValue: 'mutation' });
    const pol = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { [KEY]: 'review' } } } }, 'default');
    const tie = run({ policy: pol, result: ok('mutation', { probabilities: { mutation: 0.5, review: 0.48, informational: 0.02 } }) });
    expect(tie.receipt.eligibility.source).toBe('saved-preference');
    expect(tie.value).toBe('review');
  });

  // V5-14 #91
  it('a genuine tie is not applied and the receipt side effect is a simple choice carrying the difference', () => {
    const r = run({ result: ok('mutation', { probabilities: { mutation: 0.5, review: 0.48, informational: 0.02 } }) });
    expect(r.applied).toBe(false);
    expect(r.value).toBe('informational');
    expect(r.reason).toBe('equivalent-options');
    expect(r.receipt.choice).toMatchObject({ kind: 'simple-choice', recommended: 'mutation' });
    expect(r.receipt.choice.difference.scores).toEqual({ mutation: 0.5, review: 0.48 });
    expect(r.receipt.appliedValue).toBe('informational');
  });

  // V5-14 #70
  it('without a deterministic baseline nothing is applied even for a confident answer', () => {
    const r = run({ deterministicValue: null, result: ok('mutation', { confidence: 0.99 }) });
    expect(r).toMatchObject({ applied: false, reason: 'no-baseline', value: null });
  });

  // V5-14 #128 #135
  it('a guard that refuses the accepted value keeps the previous value and says guard-blocked', () => {
    const r = run({ guard: (v) => v !== 'mutation', result: ok('mutation', { confidence: 0.99 }) });
    expect(r).toMatchObject({ applied: false, reason: 'guard-blocked', value: 'informational' });
    expect(run({ guard: () => true, result: ok('mutation', { confidence: 0.99 }) }).applied).toBe(true);
  });

  // V5-14 #210
  it('malformed results never throw and keep the deterministic value', () => {
    const bad = [{ status: 'accepted' }, { status: 'accepted', answers: 'x' }, { status: 'accepted', answers: [null] }, ok('nonsense', { confidence: 1 }), ok(5, { confidence: 1 }), { status: 'rejected' }, 'str', 42];
    for (const result of bad) {
      let r; expect(() => { r = run({ result }); }).not.toThrow();
      expect(r.applied).toBe(false);
      expect(r.value).toBe('informational');
    }
    expect(run({ result: ok('nonsense', { confidence: 1 }) }).reason).toBe('off-candidate');
  });

  // V5-14 #132 #52
  it('excluded options never take part in the tie so an inferior option cannot force a question', () => {
    const probs = { mutation: 0.5, review: 0.49, informational: 0.01 };
    expect(detectEquivalence({ probabilities: probs, candidates: CANDS })).not.toBeNull();
    expect(detectEquivalence({ probabilities: probs, candidates: CANDS, excluded: ['review'] })).toBeNull();
    expect(run({ excluded: ['review'], result: ok('mutation', { probabilities: probs, confidence: 0.9 }) }).applied).toBe(true);
  });
});

describe('V5-14 pending confirmation binding', () => {
  const mk = (root, extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T1', summary: 'do step', impact: 'cost', ...extra });

  // V5-14 #215
  it('a reply for another task never confirms and the proposal stays pending', () => {
    const root = tmp(); mk(root);
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T2', reply: 'Có' }).status).toBe('wrong-task');
    expect(readPendingConfirmation(root, 's1')).toBeTruthy();
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T1', reply: 'Có' }).status).toBe('confirmed');
  });

  // V5-14 #348
  it('an expired selection is reported and never executed, and cannot be confirmed afterwards', () => {
    const root = tmp(); const p = mk(root, { ttlMs: 1000, now: 1000 });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T1', reply: 'Có', now: p.expiresAt + 1 }).status).toBe('expired');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T1', reply: 'Có', now: p.expiresAt + 2 }).status).toBe('none');
  });

  // V5-14 #73
  it('the resolved record stores only a digest of the reply and lives under the session confirmations file', () => {
    const root = tmp(); mk(root);
    resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T1', reply: 'cứ làm theo đề xuất' });
    const raw = fs.readFileSync(confirmationFile(root, 's1'), 'utf8');
    expect(confirmationFile(root, 's1')).toContain(path.join('.ukit', 'storage', 'confirmations'));
    expect(raw).not.toContain('cứ làm theo đề xuất');
    expect(JSON.parse(raw)).toMatchObject({ status: 'confirmed', consumedBy: expect.stringMatching(/^[0-9a-f]{16}$/) });
  });
});
