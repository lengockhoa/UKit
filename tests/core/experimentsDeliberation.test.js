import { describe, it, expect, vi } from 'vitest';

import {
  evaluateArenaActivation,
  runArena,
  evaluateSwarmActivation,
  smartJudge,
  emitExperimentScorecard,
} from '../../src/core/experiments/deliberation.js';

const ENABLED = { experiments: { deliberation: { enabled: true } } };
const DISABLED = { experiments: { deliberation: { enabled: false } } };

function arenaRoute(overrides = {}) {
  return {
    alternatives: [
      { id: 'event-sourced', viable: true, materiallyDifferent: true },
      { id: 'crud-layered', viable: true, materiallyDifferent: true },
    ],
    budget: { callsRemaining: 8 },
    ...overrides,
  };
}

function arenaCandidates() {
  return [
    {
      candidateId: 'event-sourced',
      criterionScores: { correctness: 5, operability: 3, cost: 2 },
      evidence: ['append-only log survives replay', 'projection rebuild cost measured'],
    },
    {
      candidateId: 'crud-layered',
      criterionScores: { correctness: 3, operability: 4, cost: 4 },
      evidence: ['team familiarity', 'simpler rollback path'],
    },
  ];
}

const RUBRIC = {
  criteria: [
    { id: 'correctness', weight: 3 },
    { id: 'operability', weight: 2 },
    { id: 'cost', weight: 1 },
  ],
  hardConstraints: ['no-data-loss', 'must-complete'],
};

describe('experiments.deliberation — arena activation', () => {
  it('activates on ≥2 materially different viable architectures with budget, and runArena returns an evidence-cited judge synthesis', () => {
    const activation = evaluateArenaActivation(arenaRoute(), ENABLED);
    expect(activation.activate).toBe(true);
    expect(activation.reasons).toContain('material-alternatives');
    expect(activation.reasons).toContain('budget-allows');

    const result = runArena({
      candidates: arenaCandidates(),
      rubric: RUBRIC,
      judge: smartJudge,
      config: ENABLED,
    });
    expect(result.status).toBe('ok');
    expect(result.selected.candidateId).toBe('event-sourced');
    expect(result.selected.citations.length).toBeGreaterThan(0);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0].candidateId).toBe('crud-layered');
    expect(result.rejected[0].citations.length).toBeGreaterThan(0);
    expect(Array.isArray(result.requiredValidation)).toBe(true);
  });
});

describe('experiments.deliberation — swarm activation', () => {
  it('activates on ≥3 independent read-only lanes', () => {
    const route = {
      lanes: [
        { id: 'lane-a', readOnly: true, independent: true },
        { id: 'lane-b', readOnly: true, independent: true },
        { id: 'lane-c', readOnly: true, independent: true },
      ],
    };
    const activation = evaluateSwarmActivation(route, ENABLED);
    expect(activation.activate).toBe(true);
    expect(activation.lanes).toEqual(['lane-a', 'lane-b', 'lane-c']);
  });
});

describe('experiments.deliberation — arena suppression', () => {
  it('suppresses on established precedent, reversible change, and cosmetic-only alternatives', () => {
    const precedent = evaluateArenaActivation(
      arenaRoute({ precedent: 'existing-decision-record' }),
      ENABLED,
    );
    expect(precedent.activate).toBe(false);
    expect(precedent.reasons).toContain('established-precedent');

    const reversible = evaluateArenaActivation(
      arenaRoute({ reversible: true }),
      ENABLED,
    );
    expect(reversible.activate).toBe(false);
    expect(reversible.reasons).toContain('reversible-change');

    const cosmetic = evaluateArenaActivation(
      arenaRoute({
        alternatives: [
          { id: 'tabs', viable: true, materiallyDifferent: false },
          { id: 'spaces', viable: true, materiallyDifferent: false },
        ],
      }),
      ENABLED,
    );
    expect(cosmetic.activate).toBe(false);
    expect(cosmetic.reasons).toContain('insufficient-material-alternatives');
  });
});

describe('experiments.deliberation — judge floor', () => {
  it('rejects a verdict that waives a hard constraint, a majority-only verdict, and a mutating judge', () => {
    const violating = [
      {
        candidateId: 'fast-but-lossy',
        criterionScores: { correctness: 5, operability: 5, cost: 5 },
        violations: ['no-data-loss'],
        evidence: ['drops unacked writes'],
      },
      {
        candidateId: 'safe',
        criterionScores: { correctness: 2, operability: 2, cost: 2 },
        evidence: ['fsync on every commit'],
      },
    ];

    // Judge that tries to waive the hard constraint — refused.
    const waivingJudge = () => ({
      selected: { candidateId: 'fast-but-lossy', citations: ['drops unacked writes'] },
      rejected: [{ candidateId: 'safe', reason: 'lower-score', citations: ['fsync on every commit'] }],
      waivedConstraints: ['no-data-loss'],
      uncertainty: [],
      requiredValidation: [],
    });
    const waived = runArena({ candidates: violating, rubric: RUBRIC, judge: waivingJudge, config: ENABLED });
    expect(waived.status).toBe('rejected');
    expect(waived.reasons).toContain('hard-constraint-waived');

    // Judge that selects a violator without citing the violation — refused.
    const blindJudge = () => ({
      selected: { candidateId: 'fast-but-lossy', citations: ['throughput'] },
      rejected: [{ candidateId: 'safe', reason: 'lower-score', citations: ['fsync'] }],
      uncertainty: [],
      requiredValidation: [],
    });
    const blind = runArena({ candidates: violating, rubric: RUBRIC, judge: blindJudge, config: ENABLED });
    expect(blind.status).toBe('rejected');
    expect(blind.reasons).toContain('hard-constraint-violation-selected');

    // Majority-only verdict — no evidence citations — refused.
    const majorityJudge = () => ({
      selected: { candidateId: 'safe' },
      rejected: [{ candidateId: 'fast-but-lossy', reason: 'majority-vote' }],
      uncertainty: [],
      requiredValidation: [],
    });
    const majority = runArena({ candidates: violating, rubric: RUBRIC, judge: majorityJudge, config: ENABLED });
    expect(majority.status).toBe('rejected');
    expect(majority.reasons).toContain('majority-only-verdict');

    // smartJudge itself never selects a hard-constraint violator.
    const judged = smartJudge({ findings: violating, rubric: RUBRIC });
    expect(judged.selected.candidateId).toBe('safe');

    // Candidates are read-only — a mutating judge throws inside runArena.
    const mutatingJudge = ({ findings }) => {
      findings[0].candidateId = 'hijacked';
      return { selected: null, rejected: [], uncertainty: [], requiredValidation: [] };
    };
    expect(() => runArena({ candidates: violating, rubric: RUBRIC, judge: mutatingJudge, config: ENABLED }))
      .toThrow();
  });
});

describe('experiments.deliberation — disabled by default', () => {
  it('produces zero calls and zero prompt content when disabled', () => {
    const judge = vi.fn();
    const arena = evaluateArenaActivation(arenaRoute(), DISABLED);
    expect(arena.activate).toBe(false);
    expect(arena.reasons).toContain('experiment-disabled');

    const swarm = evaluateSwarmActivation(
      { lanes: [
        { id: 'a', readOnly: true, independent: true },
        { id: 'b', readOnly: true, independent: true },
        { id: 'c', readOnly: true, independent: true },
      ] },
      DISABLED,
    );
    expect(swarm.activate).toBe(false);
    expect(swarm.reasons).toContain('experiment-disabled');

    const result = runArena({
      candidates: arenaCandidates(),
      rubric: RUBRIC,
      judge,
      config: DISABLED,
    });
    expect(judge).not.toHaveBeenCalled();
    expect(result.status).toBe('disabled');
    expect(JSON.stringify(result)).not.toMatch(/prompt|content/i);

    // Absent config defaults to disabled.
    const absent = evaluateArenaActivation(arenaRoute(), null);
    expect(absent.activate).toBe(false);
    expect(absent.reasons).toContain('experiment-disabled');
  });
});

describe('experiments.deliberation — scorecard', () => {
  it('keeps the experiment disabled on neutral/negative verdicts and gates promotion on net-gain', () => {
    const base = {
      experimentId: 'deliberation-arena',
      taskClass: 'architecture-choice',
      baselineRef: 'route-task@1',
      deltas: { quality: 0, rework: 0, latency: 0.4, calls: 3 },
    };

    const neutral = emitExperimentScorecard({ ...base, verdict: 'neutral' });
    expect(neutral.verdict).toBe('neutral');
    expect(neutral.promotionEligible).toBe(false);
    expect(neutral.disposition).toBe('stay-disabled');

    const negative = emitExperimentScorecard({ ...base, verdict: 'negative' });
    expect(negative.promotionEligible).toBe(false);
    expect(negative.disposition).toBe('stay-disabled');

    const gain = emitExperimentScorecard({ ...base, verdict: 'net-gain' });
    expect(gain.promotionEligible).toBe(true);
    expect(gain.disposition).toBe('maintainer-review');
  });
});
