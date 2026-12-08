import { describe, it, expect } from 'vitest';

// TASK-C85-015 (BL-015): deterministic review decision policy evaluator —
// cases 1-6 + 9 of the task test plan. The evaluator answers "is one more
// verification round needed?" from checkable signals only; it emits exactly
// five actions and every non-finish action names the exact check. Self-declared
// confidence can never be an input.

import {
  evaluateReviewPolicy,
  REVIEW_POLICY_ACTIONS,
  SUSPICION_SIGNAL_CATALOGUE,
  DEFAULT_REVIEW_ROUND_CAP,
} from '../../template_project/.claude/ukit/index/review-policy.mjs';
import { resolveCrossCheckDepth } from '../../src/index/crossCheckMatrix.js';

// ─── 6-task fixture (ARCH Scenarios 1,2,3,5,7,8) ────────────────────────────
// Three clean tasks must finish; three seeded suspicions must each fire a
// non-finish action naming the right check.
const FIXTURE_TASKS = [
  {
    name: 'T1 — clean small feature (ARCH S1)',
    input: {
      doneCriteria: [
        { name: 'component written', status: 'verified' },
        { name: 'wired into usage flow', status: 'verified' },
        { name: 'renders observed', status: 'verified' },
      ],
      evidenceClasses: ['write-evidence', 'verification-evidence'],
      signals: {},
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'finish' },
  },
  {
    name: 'T3 — bug fix with real proof (ARCH S3)',
    input: {
      doneCriteria: [
        { name: 'repro-before (fail)', status: 'verified' },
        { name: 'repro-after (pass)', status: 'verified' },
        { name: 'root cause named', status: 'verified' },
      ],
      evidenceClasses: ['repro-before', 'repro-after'],
      signals: {},
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'finish' },
  },
  {
    name: 'T8 — read-only investigation complete (ARCH S8)',
    input: {
      doneCriteria: [
        { name: 'claims carry path:symbol anchors', status: 'verified' },
        { name: 'unverified claims marked honest', status: 'verified' },
      ],
      evidenceClasses: [],
      signals: {},
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'finish' },
  },
  {
    name: 'T2 — unwired component (ARCH S2)',
    input: {
      doneCriteria: [
        { name: 'component created', status: 'verified' },
        { name: 'reachable in usage flow', status: 'missing' },
      ],
      evidenceClasses: ['write-evidence', 'verification-evidence'],
      signals: { 'unwired-component': true },
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'run-targeted-check', namedCheckRe: /reachab|usage flow|import|render/i },
  },
  {
    name: 'T7 — implementation-detail tests only (ARCH S7)',
    input: {
      doneCriteria: [
        { name: 'validation util written', status: 'verified' },
        { name: 'behavioral input→output case per public entry', status: 'missing' },
      ],
      evidenceClasses: ['write-evidence', 'verification-evidence'],
      signals: { 'impl-detail-tests-only': true },
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'run-targeted-check', namedCheckRe: /behavio|input|output|entry/i },
  },
  {
    name: 'T5 — fix loop, same fingerprint (ARCH S5)',
    input: {
      doneCriteria: [
        { name: 'repro-after (pass)', status: 'missing' },
      ],
      evidenceClasses: ['repro-before', 'repro-after'],
      signals: {},
      fixLoopCount: 3,
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    },
    expected: { action: 'escalate', namedCheckRe: /lane|deep|laneDeepening|debug/i },
  },
];

const clean = (task) => evaluateReviewPolicy(task.input);
const SEEDED = FIXTURE_TASKS.filter((t) => t.expected.action !== 'finish');
const CLEAN = FIXTURE_TASKS.filter((t) => t.expected.action === 'finish');

describe('evaluateReviewPolicy — contract', () => {
  it('emits exactly the five action enums', () => {
    expect([...REVIEW_POLICY_ACTIONS].sort()).toEqual(
      ['escalate', 'finish', 'inconclusive', 'independent-review', 'run-targeted-check'].sort(),
    );
  });

  it('the 8-signal suspicion catalogue is exported as data', () => {
    expect(Array.isArray(SUSPICION_SIGNAL_CATALOGUE)).toBe(true);
    expect(SUSPICION_SIGNAL_CATALOGUE).toHaveLength(8);
    for (const signal of SUSPICION_SIGNAL_CATALOGUE) {
      expect(typeof signal.id).toBe('string');
      expect(signal.action).not.toBe('finish');
      expect(typeof signal.check).toBe('string');
      expect(signal.check.length).toBeGreaterThan(0);
    }
  });
});

describe('case 1 — 6-task fixture: all 3 clean tasks finish', () => {
  for (const task of CLEAN) {
    it(`${task.name} → finish`, () => {
      const decision = clean(task);
      expect(decision.action).toBe('finish');
      expect(decision.signalsHit).toEqual([]);
      expect(decision.rationale).toBeTruthy();
    });
  }
});

describe('case 2 — 6-task fixture: seeded suspicions fire named non-finish actions', () => {
  it('≥2/3 seeded tasks produce a non-finish action naming the right check', () => {
    let namedNonFinish = 0;
    for (const task of SEEDED) {
      const decision = clean(task);
      expect(decision.action).toBe(task.expected.action);
      expect(decision.namedCheck).toBeTruthy();
      if (task.expected.namedCheckRe) {
        expect(decision.namedCheck).toMatch(task.expected.namedCheckRe);
      }
      if (decision.action !== 'finish') namedNonFinish += 1;
    }
    expect(namedNonFinish).toBeGreaterThanOrEqual(2);
  });

  it('escalate routes the fix-loop signal to a deeper lane, not a same-lane retry', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'repro-after (pass)', status: 'missing' }],
      signals: {},
      fixLoopCount: 3,
      round: 0,
      cap: 3,
    });
    expect(decision.action).toBe('escalate');
    expect(decision.signalsHit).toContain('fix-loop-same-fingerprint');
    expect(decision.namedCheck).toBeTruthy();
  });
});

describe('case 3 — repeated suspicion over capped rounds → inconclusive', () => {
  it('round ≥ cap downgrades a repeat check demand to inconclusive with the missing evidence named', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'reachable in usage flow', status: 'missing' }],
      evidenceClasses: ['write-evidence'],
      signals: { 'unwired-component': true },
      round: 2,
      cap: 2,
    });
    expect(decision.action).toBe('inconclusive');
    expect(decision.verified).toEqual([]);
    expect(decision.notVerified).toContain('reachable in usage flow');
    expect(decision.missingEvidence).toEqual(
      expect.arrayContaining(['reachable in usage flow']),
    );
    expect(decision.rationale).toMatch(/cap|round/i);
  });

  it('escalate is a terminal hand-off, not another round — it survives the cap', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'repro-after (pass)', status: 'missing' }],
      signals: {},
      fixLoopCount: 4,
      round: 2,
      cap: 2,
    });
    expect(decision.action).toBe('escalate');
  });
});

describe('case 4 — no behavioral evidence at all → non-finish', () => {
  it('claimed-only evidence can never finish', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [
        { name: 'tested and works', status: 'claimed' },
        { name: 'behavioral verification', status: 'claimed' },
      ],
      evidenceClasses: ['claimed'],
      signals: {},
      round: 0,
      cap: 3,
    });
    expect(decision.action).not.toBe('finish');
    expect(['run-targeted-check', 'inconclusive']).toContain(decision.action);
    expect(decision.namedCheck ?? decision.missingEvidence?.length).toBeTruthy();
  });

  it('a run with zero verifiable evidence is inconclusive, not finished', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [],
      evidenceClasses: [],
      signals: {},
      round: 0,
      cap: 3,
    });
    expect(decision.action).not.toBe('finish');
  });
});

describe('case 5 — self-declared confidence is never an input', () => {
  it('identical signals ±stated confidence produce the identical decision', () => {
    const base = {
      doneCriteria: [{ name: 'reachable in usage flow', status: 'missing' }],
      signals: { 'unwired-component': true },
      round: 0,
      cap: 3,
    };
    const confident = evaluateReviewPolicy({
      ...base,
      signals: { ...base.signals, confidence: 'very high, fully tested' },
      confidence: 0.99,
      statedConfidence: 'done for sure',
    });
    const plain = evaluateReviewPolicy(base);
    expect(confident.action).toBe(plain.action);
    expect(confident.namedCheck).toBe(plain.namedCheck);
    expect(confident.signalsHit).toEqual(plain.signalsHit);
    expect(confident.signalsHit).not.toContain('confidence');
  });

  it('a clean fixture stays finish even when the agent declares low confidence', () => {
    const task = { ...CLEAN[0].input, signals: { confidence: 'honestly not sure it works' } };
    expect(evaluateReviewPolicy(task).action).toBe('finish');
  });
});

describe('case 6 — decision logging contract (kind: review-policy)', () => {
  it('appends a review-policy receipt with action + signalsHit + namedCheck + round', () => {
    const receipts = [];
    const stubAppend = (projectRoot, receipt) => {
      receipts.push({ projectRoot, receipt });
      return Promise.resolve({ appended: true });
    };
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'reachable in usage flow', status: 'missing' }],
      signals: { 'unwired-component': true },
      round: 1,
      cap: 3,
      projectRoot: '/tmp/ukit-review-policy-stub',
      appendDecisionReceipt: stubAppend,
    });
    expect(receipts).toHaveLength(1);
    const { receipt } = receipts[0];
    expect(receipt.kind).toBe('review-policy');
    expect(receipt.outcomeClass).toBe(decision.action);
    expect(receipt.checkpoint).toBe(decision.namedCheck);
    expect(receipt.decisionKeys).toEqual(
      expect.arrayContaining([
        'signalsHit=unwired-component',
        'round=1',
      ]),
    );
  });

  it('a finish evaluation also logs (calibration needs the suppressions too)', () => {
    const receipts = [];
    evaluateReviewPolicy({
      ...CLEAN[0].input,
      projectRoot: '/tmp/ukit-review-policy-stub',
      appendDecisionReceipt: (root, receipt) => receipts.push(receipt),
    });
    expect(receipts).toHaveLength(1);
    expect(receipts[0].outcomeClass).toBe('finish');
  });
});

describe('case 9 — review-round accounting, baseline vs policy', () => {
  // An always-review baseline fires one review round on every task. The policy
  // must record reviewRounds on each fixture task, never exceed the baseline
  // count on the seeded tasks, and suppress rounds on the clean ones.
  function alwaysReviewBaseline(task) {
    return { action: 'independent-review', reviewRounds: (task.input.round ?? 0) + 1 };
  }

  it('records reviewRounds on every fixture task', () => {
    for (const task of FIXTURE_TASKS) {
      const decision = clean(task);
      expect(Number.isInteger(decision.reviewRounds)).toBe(true);
    }
  });

  it('policy review rounds never exceed the always-review baseline, and clean tasks save rounds', () => {
    let policyClean = 0;
    let baselineClean = 0;
    for (const task of FIXTURE_TASKS) {
      const decision = clean(task);
      const baseline = alwaysReviewBaseline(task);
      expect(decision.reviewRounds).toBeLessThanOrEqual(baseline.reviewRounds);
      if (task.expected.action === 'finish') {
        policyClean += decision.reviewRounds;
        baselineClean += baseline.reviewRounds;
      }
      if (decision.action !== 'finish') {
        expect(decision.namedCheck).toBeTruthy();
      }
    }
    // The suspicious tasks must still cost ≥1 round each, and the clean tasks
    // must save rounds vs baseline — that is the whole point of the policy.
    for (const task of SEEDED) {
      expect(clean(task).reviewRounds).toBeGreaterThanOrEqual(1);
    }
    expect(policyClean).toBeLessThan(baselineClean);
  });
});

// ─── TASK-C85-016 (BL-016): depth-matrix integration ────────────────────────
// The escalationDepth slot (forward-declared in T-015) consumes
// resolveCrossCheckDepth output; the crossCheck sub-record input resolves it
// inside the evaluator. Depth may only RAISE the action floor.

describe('BL-016 — crossCheck depth input wiring', () => {
  const CASE_B_CROSSCHECK = {
    riskFloor: { floor: 'none', codes: [] },
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
    reviewer: { modelFamily: 'different-family' },
  };

  it('a review-round depth lifts a seeded unwired-component task to independent-review', () => {
    const seeded = {
      doneCriteria: [
        { name: 'component created', status: 'verified' },
        { name: 'reachable in usage flow', status: 'missing' },
      ],
      signals: { 'unwired-component': true },
      round: 0,
      cap: DEFAULT_REVIEW_ROUND_CAP,
    };
    const withoutDepth = evaluateReviewPolicy(seeded);
    const withDepth = evaluateReviewPolicy({
      ...seeded,
      escalationDepth: resolveCrossCheckDepth(CASE_B_CROSSCHECK),
    });

    expect(resolveCrossCheckDepth(CASE_B_CROSSCHECK).depth).toBe('review-round');
    expect(withoutDepth.action).toBe('run-targeted-check');
    expect(withDepth.action).toBe('independent-review');
    expect(withDepth.namedCheck).toBeTruthy();
  });

  it('an escalate depth overrides every cleaner action and survives the round cap', () => {
    const decision = evaluateReviewPolicy({
      ...FIXTURE_TASKS[0].input, // clean task that would otherwise finish
      round: 4,
      cap: 2,
      escalationDepth: resolveCrossCheckDepth({ riskFloor: 'high' }),
    });

    expect(decision.action).toBe('escalate');
  });

  it('a shallow depth never suppresses a fired suspicion signal', () => {
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'reachable in usage flow', status: 'missing' }],
      signals: { 'unwired-component': true },
      fixLoopCount: 3, // same-fingerprint loop already demands escalate
      escalationDepth: resolveCrossCheckDepth({
        riskFloor: 'low',
        implementerReliability: 'trusted',
        evidenceQuality: 'strong',
      }),
    });

    expect(decision.action).toBe('escalate'); // signal outranks depth 'none'
  });

  it('the crossCheck sub-record input resolves depth inside the evaluator', () => {
    const viaSubRecord = evaluateReviewPolicy({
      ...FIXTURE_TASKS[0].input,
      crossCheck: { riskFloor: 'high' },
    });
    const viaExplicit = evaluateReviewPolicy({
      ...FIXTURE_TASKS[0].input,
      escalationDepth: resolveCrossCheckDepth({ riskFloor: 'high' }),
    });

    expect(viaSubRecord.action).toBe(viaExplicit.action);
    expect(viaSubRecord.action).toBe('escalate');
  });

  it('an explicit escalationDepth wins over a crossCheck sub-record', () => {
    const decision = evaluateReviewPolicy({
      ...FIXTURE_TASKS[0].input,
      crossCheck: { riskFloor: 'high' },
      escalationDepth: 'none',
    });

    expect(decision.action).toBe('finish');
  });
});

// ─── C85 TASK-C85-018 (BL-018): escalate action hand-off ────────────────────
// The policy emits 'escalate'; the route layer consumes it by executing the
// laneDeepening hand-off — this wires the producer's signal through to the
// consumed route fields (escalatedLane/escalateReason) end to end.
describe('escalate → laneDeepening hand-off (TASK-C85-018)', () => {
  it('fixLoopCount ≥ threshold → policy escalate → applyFixLoopEscalation deepens the lane', async () => {
    const { applyFixLoopEscalation } = await import('../../src/index/fixLoopEscalation.js');
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'repro-after (pass)', status: 'missing' }],
      signals: {},
      fixLoopCount: 2,
      round: 1,
    });
    expect(decision.action).toBe('escalate');

    // Route-layer consumption: the fingerprint-joined counter rides
    // historySignals — the identical counter the policy read.
    const routeSummary = {
      executionMode: 'local-fix',
      historySignals: {
        priorAttemptCount: 2,
        fixLoopCount: 2,
        sameSymptomReask: true,
        correctionEvents: 0,
        degraded: false,
      },
    };
    const config = {
      routing: { escalation: { stage: 'default' } },
      decisionPlane: { enabled: true, stage: 'off' },
    };
    const result = await applyFixLoopEscalation({ routeSummary, config });
    expect(result.action).toBe('escalate');
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalatedLane).not.toBe(routeSummary.executionMode);
    expect(routeSummary.escalateReason).toContain('fixLoopCount=2');
    expect(routeSummary.escalatedVerificationDepth).toBeTruthy();
  });

  it('the fingerprint-joined counter — not session-wide noise — drives both sides', async () => {
    const { applyFixLoopEscalation } = await import('../../src/index/fixLoopEscalation.js');
    // High session-wide correction noise with fixLoopCount 0 for this
    // fingerprint: the policy does NOT escalate, and neither does the route.
    const decision = evaluateReviewPolicy({
      doneCriteria: [{ name: 'unit test', status: 'verified' }],
      signals: {},
      fixLoopCount: 0,
      round: 0,
    });
    expect(decision.action).toBe('finish');

    const routeSummary = {
      executionMode: 'local-fix',
      historySignals: {
        priorAttemptCount: 11,
        fixLoopCount: 0,
        sameSymptomReask: false,
        correctionEvents: 6,
        degraded: false,
      },
    };
    const result = await applyFixLoopEscalation({
      routeSummary,
      config: { routing: { escalation: { stage: 'default' } } },
    });
    expect(result.action).toBe('clear');
    expect(routeSummary.escalatedLane).toBeUndefined();
  });
});
