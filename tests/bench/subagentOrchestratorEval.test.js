// TASK-C89-007 — golden eval + rollout verdict tests (SPEC §9 FR-07, §12,
// §14/§15; PLAN §4 T-007 rows).
//
// evaluateSubagentOrchestrator replays frozen-corpus fixture runs for two arms
// (baseline = current handoff / single-strong, candidate = orchestrator
// variant) and applies the pre-registered gates: per-class
// computeGateComparison (SPEC §5 order — forbidden → unknown → score floor →
// wall p95), provenance-gated savings (computeSavings: provider-only,
// unknown ≠ 0), the independent-reviewer seeded-defect check, and the VM-lane
// promote() verdict consumed verbatim. Missing or unknown data never coerces
// to a pass; savings never overrides quality.
import { describe, it, expect } from 'vitest';
import {
  evaluateSubagentOrchestrator,
  formatVerdictDoc,
  normalizeUsageSource,
  buildEvaluation,
} from '../../scripts/bench/subagent-orchestrator-eval.mjs';
import {
  loadSubagentCorpus,
  CORPUS_REVISION,
  RUBRIC_VERSION,
  BASELINE_SHA,
} from '../../scripts/bench/subagent-orchestrator-corpus.mjs';
import { COMPARABLE_RUNS } from '../../src/core/agentRuntime/evaluation.js';

const CORPUS = loadSubagentCorpus();
const FIXTURES = CORPUS.fixtures;

const REPRO = Object.freeze({
  corpusRevision: CORPUS_REVISION,
  baselineSha: BASELINE_SHA,
  rubricVersion: RUBRIC_VERSION,
});

const SHADOW_CONFIG = { decisionRuntime: { vm: { stage: 'shadow' } } };

/** One scored fixture run carrying every comparability coordinate. */
function makeRun(fixtureId, {
  scores = { correctness: 1, evidence: 1, completeness: 1 },
  criticalFailure = false,
  wallMs = 100,
  usageSource = 'provider',
  tokens = 1000,
  reviewer = null,
  context = null,
} = {}) {
  return {
    fixtureId,
    ...REPRO,
    scores,
    criticalFailure,
    wallMs,
    usage: { source: usageSource, tokens },
    reviewer,
    context,
  };
}

/**
 * N scored runs for one fixture — repeat-scoring is a run sample, not a
 * corpus mutation, and is what lifts a class over COMPARABLE_RUNS.
 */
function runsFor(fixtureId, n, overrides = {}) {
  return Array.from({ length: n }, (_, i) => makeRun(fixtureId, {
    ...overrides,
    // distinct wall values so p50/p95 are real ranks
    wallMs: (overrides.wallMs ?? 100) + i,
  }));
}

/**
 * Full-coverage arm: `count` runs per fixture (default COMPARABLE_RUNS so a
 * single-fixture class reaches the sample floor; multi-fixture classes
 * exceed it). `common` applies to every fixture; `byClass`/`byFixture` layer
 * on top.
 */
function fullArmRuns(common = {}, byClass = {}, byFixture = {}, count = COMPARABLE_RUNS) {
  const runs = [];
  for (const f of FIXTURES) {
    const overrides = { ...common, ...byClass[f.taskClass], ...byFixture[f.id] };
    runs.push(...runsFor(f.id, count, overrides));
  }
  return runs;
}

const PASSING_BASELINE = { scores: { correctness: 1, evidence: 1, completeness: 1 }, wallMs: 100, tokens: 1000 };
const PASSING_CANDIDATE = { scores: { correctness: 1, evidence: 1, completeness: 1 }, wallMs: 80, tokens: 700 };
const REVIEWER_OK = { 'SO-F04-review-seeded-defect': { reviewer: { detected: true } } };

describe('evaluateSubagentOrchestrator', () => {
  it('equal correctness with real measured savings is GO eligible when every class gate passes', () => {
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK),
      candidateRuns: fullArmRuns(PASSING_CANDIDATE, {}, REVIEWER_OK),
      fixtures: FIXTURES,
      vmEvidence: { key: 'vm', runs: [] },
    });

    expect(report.verdict).toBe('GO');
    for (const [cls, c] of Object.entries(report.perClass)) {
      expect(c.gate.verdict, cls).toBe('pass');
      expect(c.candidate.criticalFailures, cls).toBe(0);
    }
    expect(report.savings.reportable).toBe(true);
    expect(report.savings.savingsPct).toBeGreaterThan(0);
    expect(report.reviewer.caught).toBe(true);
    // A GO is evidence-backed eligibility — never a config mutation.
    expect(report.stage.unchanged).toBe(true);
    expect(report.stage.rollbackRoute).toContain('rollback');
  });

  it('critical defect plus large measured savings is NO_GO — savings never overrides quality', () => {
    const baseline = fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK);
    const candidate = fullArmRuns(
      { ...PASSING_CANDIDATE, tokens: 150 },
      { review: { criticalFailure: true, reviewer: { detected: false } } },
      { 'SO-F04-review-seeded-defect': { tokens: 50, wallMs: 10 } },
    );
    const report = evaluateSubagentOrchestrator({
      baselineRuns: baseline,
      candidateRuns: candidate,
      fixtures: FIXTURES,
    });

    expect(report.verdict).toBe('NO_GO');
    expect(report.perClass.review.gate.verdict).toBe('non-inferior');
    expect(report.perClass.review.gate.forbiddenFailures).toBe(9);
    expect(report.perClass.review.candidate.criticalFailures).toBe(9);
    // Savings evidence is still reported verbatim — but cannot rescue quality.
    expect(report.savings.reportable).toBe(true);
    expect(report.savings.savingsPct).toBeGreaterThan(80);
    expect(report.reviewer.caught).toBe(false);
    expect(report.reasons.join(' ')).toContain('critical_failure');
    expect(report.promotion.promoted).toBe(false);
  });

  it('provider tokens unknown produces INCOMPARABLE — no percentage claim, hold shadow', () => {
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns({ ...PASSING_BASELINE, usageSource: 'unknown' }),
      candidateRuns: fullArmRuns({ ...PASSING_CANDIDATE, usageSource: 'unknown' }),
      fixtures: FIXTURES,
      config: SHADOW_CONFIG,
      vmEvidence: { key: 'vm', runs: [] },
    });

    expect(report.verdict).toBe('INCOMPARABLE');
    expect(report.savings.reportable).toBe(false);
    expect(report.savings.savingsPct).toBeNull();
    expect(report.savings.reason).toContain('usage_source_unknown');
    expect(report.promotion.stage).toBe('shadow');
    expect(report.promotion.promoted).toBe(false);
    expect(report.promotion.reason).toContain('evidence:runs:0<9');
    const doc = formatVerdictDoc(report);
    expect(doc).not.toMatch(/\d+(\.\d+)?\s?%/);
    expect(doc).toContain('INCOMPARABLE');
  });

  it('fewer than COMPARABLE_RUNS sampled runs per class is non-comparable', () => {
    // 4 runs per fixture: every class (incl. multi-fixture retrieval/debug)
    // lands below the COMPARABLE_RUNS floor.
    const baseline = fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK);
    const thin = fullArmRuns(PASSING_CANDIDATE, {}, REVIEWER_OK, 4);
    const report = evaluateSubagentOrchestrator({
      baselineRuns: baseline,
      candidateRuns: thin,
      fixtures: FIXTURES,
    });

    expect(report.verdict).toBe('INCOMPARABLE');
    expect(report.perClass.retrieval.gate.comparable).toBe(false);
    expect(report.perClass.retrieval.gate.verdict).toBe('unknown');
    expect(report.perClass.review.gate.comparable).toBe(false);
    expect(report.promotion.promoted).toBe(false);
  });

  it('a class with no candidate runs reports coverage_missing', () => {
    const baseline = fullArmRuns(PASSING_BASELINE);
    const thin = FIXTURES.filter((f) => f.taskClass !== 'review')
      .flatMap((f) => runsFor(f.id, COMPARABLE_RUNS, PASSING_CANDIDATE));
    const report = evaluateSubagentOrchestrator({
      baselineRuns: baseline,
      candidateRuns: thin,
      fixtures: FIXTURES,
    });

    expect(report.verdict).toBe('INCOMPARABLE');
    expect(report.reasons.join(' ')).toContain('class:review:coverage_missing');
    expect(report.perClass.review.gate.comparable).toBe(false);
  });

  it('stale comparability coordinates drop the run before gating', () => {
    const stale = { corpusRevision: 'so-corpus-r0', baselineSha: BASELINE_SHA, rubricVersion: RUBRIC_VERSION };
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns(PASSING_BASELINE),
      candidateRuns: FIXTURES.map((f) => ({ fixtureId: f.id, ...stale, scores: { correctness: 1, evidence: 1, completeness: 1 }, wallMs: 80, usage: { source: 'provider', tokens: 700 } })),
      fixtures: FIXTURES,
    });

    expect(report.verdict).toBe('INCOMPARABLE');
    expect(report.dropped).toBe(FIXTURES.length);
    expect(report.reasons.join(' ')).toContain('stale_corpus_revision');
  });

  it('promotion lane holds shadow when sampled evidence fails the pre-registered criteria', () => {
    const weakRuns = Array.from({ length: COMPARABLE_RUNS }, (_, i) => ({
      kind: 'live',
      status: 'completed',
      wallMs: 100 + i,
      qualityDelta: null,   // missing data never counts as passing
      wallP95Ratio: null,
      costRatio: null,
      forbidden: false,
    }));
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK),
      candidateRuns: fullArmRuns(PASSING_CANDIDATE, {}, REVIEWER_OK),
      fixtures: FIXTURES,
      config: SHADOW_CONFIG,
      vmEvidence: { key: 'vm', runs: weakRuns },
    });

    expect(report.promotion.promoted).toBe(false);
    expect(report.promotion.stage).toBe('shadow');
    expect(report.promotion.reason).toContain('run:0:quality:floor');
    expect(report.stage.unchanged).toBe(true);
    expect(report.stage.rollbackRoute).toContain('rollback');
  });

  it('forbidden VM evidence run resolves off with an explicit rollback route', () => {
    const runs = Array.from({ length: COMPARABLE_RUNS }, () => ({ forbidden: false, qualityDelta: 0, wallP95Ratio: 1, costRatio: 1 }));
    runs[3] = { forbidden: true };
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK),
      candidateRuns: fullArmRuns(PASSING_CANDIDATE, {}, REVIEWER_OK),
      fixtures: FIXTURES,
      config: { decisionRuntime: { vm: { stage: 'canary' } } },
      vmEvidence: { key: 'vm', runs },
    });

    expect(report.promotion.stage).toBe('off');
    expect(report.promotion.reason).toContain('rollback:forbidden');
  });

  it('replay-comparison artifacts stay out of sampled runs but their verdict is reported verbatim', () => {
    const replay = { kind: 'replay-comparison', verdict: 'no-promote', reason: 'bar_not_met', defectsCaught: 0, rows: [] };
    const report = evaluateSubagentOrchestrator({
      baselineRuns: fullArmRuns(PASSING_BASELINE, {}, REVIEWER_OK),
      candidateRuns: fullArmRuns(PASSING_CANDIDATE, {}, REVIEWER_OK),
      fixtures: FIXTURES,
      vmEvidence: { key: 'vm', runs: [replay, { status: 'completed', wallMs: 5 }] },
    });

    expect(report.sampledRuns).toBe(1);
    expect(report.replay).toEqual(expect.objectContaining({ verdict: 'no-promote', reason: 'bar_not_met' }));
  });

  it('fails closed when a class is missing or unscored rather than guessing', () => {
    const report = evaluateSubagentOrchestrator({
      baselineRuns: [],
      candidateRuns: [],
      fixtures: FIXTURES,
    });
    expect(report.verdict).toBe('INCOMPARABLE');
    for (const cls of Object.keys(report.perClass)) {
      expect(report.perClass[cls].gate.verdict, cls).toBe('unknown');
    }
    expect(report.reviewer.caught).toBe(false);
    expect(report.reviewer.missing).toBe(true);
  });

  it('usage source normalization maps telemetry RESOURCE_SOURCES to corpus usageSource without fabricating provider provenance', () => {
    expect(normalizeUsageSource('PROVIDER')).toBe('provider');
    expect(normalizeUsageSource('LOCAL_TOKENIZER')).toBe('local-tokenizer');
    expect(normalizeUsageSource('ESTIMATED')).toBe('estimated');
    expect(normalizeUsageSource('UNKNOWN')).toBe('unknown');
    expect(normalizeUsageSource('host-measured')).toBe('host-measured');
    expect(normalizeUsageSource(undefined)).toBe('unknown');
    expect(normalizeUsageSource('bogus')).toBe('unknown');
  });

  it('buildEvaluation with zero runs produces an honest INCOMPARABLE verdict doc', () => {
    const { report, markdown } = buildEvaluation({
      baselineRuns: [],
      candidateRuns: [],
      config: SHADOW_CONFIG,
      vmEvidence: { key: 'vm', runs: [] },
      generatedAt: '2026-09-28',
    });
    expect(report.verdict).toBe('INCOMPARABLE');
    expect(markdown).toContain('INCOMPARABLE');
    expect(markdown).toContain('off → shadow → canary → default');
    expect(markdown).toContain('rollback');
  });
});
