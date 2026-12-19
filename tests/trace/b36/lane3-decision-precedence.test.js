// @test-size small
// Lane 3 / decision precedence rows (V5-14:041, V5-14:052, V5-14:081, V5-14:144).
// Every row drives the REAL shipped decision seam — template_project/.claude/ukit/index/
// decision-accept.mjs (re-exported by src/decision/accept.js, no duplicate algorithm), the frozen
// decision registry (src/decision/registry.js) and the real mission decision runtime
// (template_project/.claude/ukit/runtime/mission/plan.mjs decisionValidity + the real decision
// lease src/decision/lease.js). Pure in-process drives; no fixtures, no child processes.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectGapTie, ledgerRow, sentenceOf, sha16 } from './lane3-helpers.mjs';

import * as accept from '../../../src/decision/accept.js';
import * as registry from '../../../src/decision/registry.js';
import * as lease from '../../../src/decision/lease.js';
import * as plan from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

// Durability fsync is not what these rows assert (dispatchCap.test.js pattern).
beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

// Shared acceptance answer/result built the way the real decision service answers.
const answer = (over = {}) => ({ decisionKey: 'route.intent-kind.v1', validationStatus: 'valid', value: 'local-fix', confidence: 0.9, probabilities: { 'local-fix': 0.9, 'shared-edit': 0.1 }, calibration: 'calibrated', ...over });
const result = (a) => ({ status: 'accepted', contractVersion: '1', observedModel: 'deterministic-drive', answers: [a] });

describe('b36 lane 3 — decision precedence (V5-14:041/052/081/144)', () => {
  it('V5-14:041 — "[Implement Decision precedence] Establish the current implementation and expected effect of latest owner choice, valid default, and current recommendation." (decision precedence three sources)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '041');
    // Owner choice first: a genuine tie settled by the saved owner preference wins over the
    // model's recommended candidate and over the deterministic default.
    const tied = accept.decideAcceptance({
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.intent-kind.v1': 'shared-edit' } },
      result: result(answer({ value: 'local-fix', confidence: 0.51, probabilities: { 'local-fix': 0.51, 'shared-edit': 0.49 } })),
    });
    expect(tied.applied).toBe(true);
    expect(tied.value).toBe('shared-edit');
    expect(tied.reason).toBe('saved-preference');
    expect(tied.receipt.eligibility.source).toBe('saved-preference');
    expect(tied.receipt.eligibility.tiedOptions).toEqual(['local-fix', 'shared-edit']);
    expect(tied.receipt.appliedValue).toBe('shared-edit');
    expect(tied.receipt.previousValue).toBe('local-fix');
    // Valid default: outside a tie the current recommendation applies and the saved preference
    // does NOT override a clear recommendation.
    const clear = accept.decideAcceptance({
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.intent-kind.v1': 'shared-edit' } },
      result: result(answer({ value: 'local-fix', confidence: 0.9, probabilities: { 'local-fix': 0.9, 'shared-edit': 0.1 } })),
    });
    expect(clear.applied).toBe(true);
    expect(clear.value).toBe('local-fix');
    expect(clear.reason).toBeNull();
    expect(clear.receipt.eligibility.source).toBe('model');
    expect(clear.receipt.eligibility.confidenceAtLeast).toBe(0.8);
    // Current recommendation is the fallback whenever the plane is off (shadow default) or the
    // high-risk guard refuses: the deterministic value stays in force either way.
    const off = accept.decideAcceptance({
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: false, threshold: 0.8 },
      result: result(answer({ value: 'shared-edit', confidence: 0.95 })),
    });
    expect(off.applied).toBe(false);
    expect(off.reason).toBe('accept-disabled');
    expect(off.value).toBe('local-fix');
    const guarded = accept.decideAcceptance({
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {} },
      guard: () => false,
      result: result(answer({ value: 'shared-edit', confidence: 0.95 })),
    });
    expect(guarded.applied).toBe(false);
    expect(guarded.reason).toBe('guard-blocked');
    expect(guarded.value).toBe('local-fix');
    // The registry pins the precedence contract for the one apply-class key.
    const reg = registry.getDecision('route.intent-kind.v1');
    expect(reg.rolloutStage).toBe('default');
    expect(reg.applyClass).toBe('apply');
    expect(reg.ownerPreference).toBe(true);
    expect(reg.candidatePolicy).toBe('owner-shortlist');
  });

  it('V5-14:052 — "Scope decision precedence to the smallest actual code or configuration change that fulfills its acceptance contract." (precedence scope is smallest)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '052');
    // The smallest actual change: src/decision/accept.js is exactly one re-export line of the
    // shipped algorithm — no duplicated policy, no second precedence implementation.
    const reexport = fs.readFileSync(path.join(process.cwd(), 'src/decision/accept.js'), 'utf8').trim();
    expect(reexport.split('\n').filter((l) => l && !l.startsWith('//')).length).toBe(1);
    expect(reexport).toContain("export * from '../../template_project/.claude/ukit/index/decision-accept.mjs'");
    // The precedence scope is one registry key: exactly one apply-class/owner-preference decision
    // exists in the whole frozen registry — everything else stays advisory.
    const applyKeys = registry.DECISION_REGISTRY.filter((d) => d.applyClass === 'apply' && d.ownerPreference === true);
    expect(applyKeys.map((d) => d.decisionKey)).toEqual(['route.intent-kind.v1']);
    expect(Object.isFrozen(registry.DECISION_REGISTRY)).toBe(true);
    // Refusal teeth: the saved owner preference does NOT generalize to another key — the same tie
    // on a non-owner-preference key never applies and falls back on low confidence.
    const otherKey = accept.decideAcceptance({
      decisionKey: 'preflight.rigor.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.intent-kind.v1': 'shared-edit' } },
      result: result(answer({ decisionKey: 'preflight.rigor.v1', value: 'local-fix', confidence: 0.51, probabilities: { 'local-fix': 0.51, 'shared-edit': 0.49 } })),
    });
    expect(otherKey.applied).toBe(false);
    expect(otherKey.reason).toBe('low-confidence');
    expect(otherKey.receipt.confidence).toBe(0.51);
    // And the configuration itself stays minimal: the policy carries only threshold, margin and
    // the saved preferences map (string->string), resolved by resolveAcceptPolicy.
    const policy = accept.resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, confidenceThreshold: 0.9, equivalenceMargin: 0.02, preferences: { 'route.intent-kind.v1': 'shared-edit', drop: 7 } } } }, 'default');
    expect(policy.enabled).toBe(true);
    expect(policy.threshold).toBe(0.9);
    expect(policy.equivalenceMargin).toBe(0.02);
    expect(policy.preferences).toEqual({ 'route.intent-kind.v1': 'shared-edit' });
    expect(accept.ACCEPT_APPLIED_REASONS).toEqual(['saved-preference']);
  });

  it('V5-14:081 — "[Implement Genuine equivalent options] Establish the current implementation and expected effect of preference comparison and current default source." (genuine equivalence comparison)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '081');
    // The comparison: a genuine tie names the recommended option, both tied options, the margin
    // and the material difference (score gap + each option's score) the owner settles.
    const eq = accept.detectEquivalence({ probabilities: { 'local-fix': 0.51, 'shared-edit': 0.49 }, candidates: ['local-fix', 'shared-edit'], margin: 0.05 });
    expect(eq).not.toBeNull();
    expect(eq.recommended).toBe('local-fix');
    expect(eq.options).toEqual(['local-fix', 'shared-edit']);
    expect(eq.margin).toBe(0.05);
    expect(eq.difference.gap).toBe(0.02);
    expect(eq.difference.scores).toEqual({ 'local-fix': 0.51, 'shared-edit': 0.49 });
    // A gap above the margin is NOT equivalence — the current default source applies.
    expect(accept.detectEquivalence({ probabilities: { 'local-fix': 0.56, 'shared-edit': 0.5 }, candidates: ['local-fix', 'shared-edit'], margin: 0.05 })).toBeNull();
    // The margin boundary itself is still a tie (gap == margin; 0.1 - 0.6 vs 0.5 stays within FP).
    expect(accept.detectEquivalence({ probabilities: { 'local-fix': 0.6, 'shared-edit': 0.5 }, candidates: ['local-fix', 'shared-edit'], margin: 0.1 })?.options).toEqual(['local-fix', 'shared-edit']);
    // Unavailable options never take part in the comparison.
    expect(accept.detectEquivalence({ probabilities: { 'local-fix': 0.51, unavailable: 0.5 }, candidates: ['local-fix', 'unavailable'], margin: 0.05, excluded: ['unavailable'] })).toBeNull();
    // The current default source is the shipped constants behind resolveAcceptPolicy.
    expect(accept.DEFAULT_ACCEPT_THRESHOLD).toBe(0.8);
    expect(accept.DEFAULT_EQUIVALENCE_MARGIN).toBe(0.05);
    const defaults = accept.resolveAcceptPolicy(null, 'default');
    expect(defaults.threshold).toBe(accept.DEFAULT_ACCEPT_THRESHOLD);
    expect(defaults.equivalenceMargin).toBe(accept.DEFAULT_EQUIVALENCE_MARGIN);
    expect(defaults.enabled).toBe(false); // shadow stays the default without accept.enabled
    // Without a saved preference the tie hands the owner ONE simple choice naming the difference.
    const choiceRun = accept.decideAcceptance({
      decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'],
      policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {} },
      result: result(answer({ value: 'local-fix', confidence: 0.51, probabilities: { 'local-fix': 0.51, 'shared-edit': 0.49 } })),
    });
    expect(choiceRun.applied).toBe(false);
    expect(choiceRun.reason).toBe('equivalent-options');
    expect(choiceRun.choice.kind).toBe('simple-choice');
    expect(choiceRun.choice.recommended).toBe('local-fix');
    expect(choiceRun.choice.options).toEqual([{ value: 'local-fix', recommended: true }, { value: 'shared-edit', recommended: false }]);
    expect(choiceRun.choice.difference.gap).toBe(0.02);
  });

  it('V5-14:144 — "Reconsider when owner steering, candidate, capability, or authority changes materially." (material change forces reconsideration)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '144');
    // Owner steering / candidate change: the real mission runtime marks a recorded decision
    // invalid the moment the candidate it was bound to changes.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b36l3-reconsider-'));
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b36-reconsider' });
    const S = (fn, args) => fn({ projectRoot: root, missionId, sessionKey: 'b36-reconsider', ...args });
    await S(plan.setPlan, { objective: 'b36 reconsideration on material change' });
    await S(plan.setCandidate, { id: 'cand-1', version: '1.2.3' });
    await S(plan.recordDecision, { id: 'd1', decision: 'route the repair through local-fix', scope: 'src/store.js' });
    const validBefore = await plan.decisionValidity({ projectRoot: root, missionId });
    expect(validBefore.find((v) => v.id === 'd1')?.valid).toBe(true);
    await S(plan.setCandidate, { id: 'cand-2', version: '1.2.4' });
    const validAfter = await plan.decisionValidity({ projectRoot: root, missionId });
    const d1After = validAfter.find((v) => v.id === 'd1');
    expect(d1After?.valid).toBe(false);
    expect(d1After?.reasons).toContain('candidate-changed');
    // Capability/authority change: the real decision lease invalidates on typed material changes
    // and a consumed lease is force-expired — no stale authority keeps deciding.
    let l = lease.createLease(2, 'generation');
    expect(lease.isLeaseActive(l)).toBe(true);
    l = lease.invalidateLease(l, 'model-change');
    expect(l.invalidationCodes).toContain('model-change');
    expect(l.remaining).toBe(0);
    expect(lease.isLeaseActive(l)).toBe(false);
    l = lease.invalidateLease(l, 'manual-override');
    expect(l.invalidationCodes).toEqual(expect.arrayContaining(['model-change', 'manual-override']));
    expect(() => lease.consumeLease(l)).toThrow(TypeError);
    expect(() => lease.invalidateLease(l, 'not-a-code')).toThrow();
    expect(Object.isFrozen(lease.LEASE_INVALIDATION_CODES)).toBe(true);
    expect(lease.LEASE_INVALIDATION_CODES).toContain('config-revision');
    expect(lease.LEASE_INVALIDATION_CODES).toContain('contradictory-evidence');
  });
});
