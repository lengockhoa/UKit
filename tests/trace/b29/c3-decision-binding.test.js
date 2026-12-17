// @test-size small
// b29 lane C3 decision binding (decision-accept.mjs + retireLegacyStopHooks decision surface):
// the shipped accept-policy evaluator binds every applied decision to its decisionKey, candidate
// set and guard, and refuses a decision whose task/requirement/candidate inputs changed
// (V5-16:093 managed Skills/Playbooks routing, V5-16:215 test performance engineering); the
// canonical cleanup decision (which legacy Stop hook registration may be removed) is bound to its
// exact event+script inputs (V5-16:154); and legitimate custom decisionPlane settings change the
// requirement evaluator's rule authority through the product's real policy reader
// (resolveAcceptPolicy) — threshold, saved preference and disable (V5-06:089). Cases: 4
import { describe, expect, it } from 'vitest';
import {
  decideAcceptance, resolveAcceptPolicy, DEFAULT_ACCEPT_THRESHOLD,
} from '../../../template_project/.claude/ukit/index/decision-accept.mjs';
import { isRetiredUkitStopHook, stripRetiredStopHooks } from '../../../src/core/retireLegacyStopHooks.js';

const RESULT = (value, extra = {}) => ({
  status: 'accepted',
  contractVersion: 'route.intent-kind.v1@1',
  observedModel: 'test-model',
  answers: [{ decisionKey: 'route.intent-kind.v1', value, validationStatus: 'valid', confidence: 0.9, probabilities: { bugfix: 0.9, feature: 0.05 } }],
  ...extra,
});
const POLICY = (over = {}) => ({ enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {}, ...over });

describe('b29 C3: decision binding to task, requirement and candidate', () => {
  it('[C3-skill-decision-093] the managed Skill/Playbook routing decision applies only for its own requirement and candidate: a different decisionKey, an off-candidate value or an invalid answer is refused with the deterministic value kept', () => {
    const args = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'bugfix', candidates: ['bugfix', 'feature'], result: RESULT('bugfix'), policy: POLICY() };
    const ok = decideAcceptance(args);
    expect(ok.applied).toBe(true);
    expect(ok.value).toBe('bugfix');
    expect(ok.receipt).toMatchObject({ decisionKey: 'route.intent-kind.v1', appliedValue: 'bugfix', previousValue: 'bugfix', applied: true });
    expect(ok.receipt.reason).toBeNull(); // a clear recommendation applies without a fallback reason
    // different requirement (decisionKey): the answer for another key is not usable here
    const otherKey = decideAcceptance({ ...args, result: { ...RESULT('bugfix'), answers: [{ decisionKey: 'route.some-other.v1', value: 'bugfix', validationStatus: 'valid', confidence: 0.9 }] } });
    expect(otherKey).toMatchObject({ applied: false, reason: 'no-answer', value: 'bugfix' });
    expect(otherKey.receipt.decisionKey).toBe('route.intent-kind.v1');
    // different candidate set: the value is off-candidate and never applied
    const offCandidate = decideAcceptance({ ...args, candidates: ['refactor'] });
    expect(offCandidate).toMatchObject({ applied: false, reason: 'off-candidate', value: 'bugfix' });
    // invalid answer: same refusal family, deterministic baseline stays in force
    const invalid = decideAcceptance({ ...args, result: { ...RESULT('bugfix'), answers: [{ decisionKey: 'route.intent-kind.v1', value: 'bugfix', validationStatus: 'invalid', confidence: 0.9 }] } });
    expect(invalid).toMatchObject({ applied: false, reason: 'invalid-answer', value: 'bugfix' });
  });

  it('[C3-testperf-decision-215] a test-performance decision is invalidated when its bound candidate or guard changes: the same answer is refused off-candidate, guard-blocked and low-confidence, each keeping the current value', () => {
    const args = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'bugfix', candidates: ['bugfix', 'feature'], result: RESULT('feature'), policy: POLICY() };
    expect(decideAcceptance(args)).toMatchObject({ applied: true, value: 'feature' });
    // candidate set changed → the previously accepted value is no longer valid for this decision
    expect(decideAcceptance({ ...args, candidates: ['bugfix'] })).toMatchObject({ applied: false, reason: 'off-candidate', value: 'bugfix' });
    // guard bound to the current state (the deterministic floor forbids the value) → guard-blocked
    expect(decideAcceptance({ ...args, guard: (v) => v !== 'feature' })).toMatchObject({ applied: false, reason: 'guard-blocked', value: 'bugfix' });
    // the answer's confidence drops below the decision's threshold → low-confidence, current value kept
    const low = decideAcceptance({ ...args, result: RESULT('feature', { answers: [{ decisionKey: 'route.intent-kind.v1', value: 'feature', validationStatus: 'valid', confidence: 0.5 }] }) });
    expect(low).toMatchObject({ applied: false, reason: 'low-confidence', value: 'bugfix' });
    expect(low.receipt.confidence).toBe(0.5);
    expect(low.receipt.threshold).toBe(0.8);
  });

  it('[C3-cleanup-decision-154] the canonical transition/cleanup decision is bound to its exact inputs: a retired UKit script is removable only on Stop-family events, and stripping removes exactly those entries while every other registration stays', () => {
    const wd = 'node .claude/hooks/task-watchdog.sh';
    expect(isRetiredUkitStopHook({ command: wd }, 'Stop')).toBe(true);
    expect(isRetiredUkitStopHook({ command: wd }, 'SubagentStop')).toBe(true);
    expect(isRetiredUkitStopHook({ command: wd }, 'PostToolUse')).toBe(false); // different event: decision invalid
    expect(isRetiredUkitStopHook({ command: 'node .claude/hooks/owner.sh' }, 'Stop')).toBe(false); // different script: kept
    expect(isRetiredUkitStopHook({ command: 'node other/task-watchdog.sh' }, 'Stop')).toBe(false); // not the managed path
    const settings = {
      hooks: {
        Stop: [{ matcher: '', hooks: [{ command: wd }, { command: 'node .claude/hooks/owner.sh' }] }],
        PostToolUse: [{ matcher: 'Bash', hooks: [{ command: wd }] }],
      },
    };
    const removed = stripRetiredStopHooks(settings);
    expect(removed).toEqual([{ event: 'Stop', matcher: '', command: wd }]);
    expect(settings.hooks.Stop[0].hooks.map((h) => h.command)).toEqual(['node .claude/hooks/owner.sh']);
    expect(settings.hooks.PostToolUse[0].hooks.map((h) => h.command)).toEqual([wd]);
  });

  it('[C3-settings-rule-authority-089] legitimate custom settings change the requirement evaluator rule authority through the real policy reader: a stricter custom threshold refuses what the default accepts, a saved owner preference settles a genuine tie, and accept-disabled keeps the deterministic authority', () => {
    const args = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'bugfix', candidates: ['bugfix', 'feature'], result: RESULT('feature'), guard: null, ownerPreference: true };
    // default authority accepts the 0.9 answer
    const def = decideAcceptance({ ...args, policy: resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true } } }, 'canary') });
    expect(def.applied).toBe(true);
    expect(resolveAcceptPolicy(null).threshold).toBe(DEFAULT_ACCEPT_THRESHOLD);
    // custom threshold 0.95 read through the real reader refuses the same answer
    const strict = decideAcceptance({ ...args, policy: resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, confidenceThreshold: 0.95 } } }, 'canary') });
    expect(strict).toMatchObject({ applied: false, reason: 'low-confidence', value: 'bugfix' });
    expect(strict.receipt.threshold).toBe(0.95);
    // a genuine tie (0.45 vs 0.44 within the custom margin) is settled by the saved owner preference
    const tie = { ...RESULT('feature'), answers: [{ decisionKey: 'route.intent-kind.v1', value: 'bugfix', validationStatus: 'valid', confidence: null, probabilities: { bugfix: 0.45, feature: 0.44 } }] };
    const pref = decideAcceptance({ ...args, result: tie, policy: resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { 'route.intent-kind.v1': 'bugfix' } } } }, 'canary') });
    expect(pref).toMatchObject({ applied: true, value: 'bugfix', reason: 'saved-preference' });
    expect(pref.receipt.eligibility.source).toBe('saved-preference');
    // accept disabled (shadow): nothing is applied, deterministic value stays in force
    const off = decideAcceptance({ ...args, policy: resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: false } } }, 'canary') });
    expect(off).toMatchObject({ applied: false, reason: 'accept-disabled', value: 'bugfix' });
  });
});
