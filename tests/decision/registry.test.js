import { describe, it, expect } from 'vitest';
import {
  DECISION_REGISTRY,
  registerDecision,
  getDecision,
  listDecisions,
  validateRegistry,
  createDecisionRegistry,
} from '../../src/decision/registry.js';

const EXPECTED_KEYS = [
  'preflight.execution-lane.v1',
  'preflight.model-role.v1',
  'preflight.reasoning-effort.v1',
  'preflight.rigor.v1',
  'preflight.capabilities.v1',
  'preflight.verification-depth.v1',
  'preflight.lease.v1',
  'route.intent-kind.v1',
  'route.delegation-role.v1',
  'route.rigor.v1',
  'capability.impact.v1',
  'verify.depth.v1',
  'uve.add-test.v1',
  'uve.impact.v1',
  'resume.next-action.v1',
  'review.verdict.v1',
  'review.finding-bucket.v1',
  'review.panel-verdict.v1',
  'workflow.sidecar-lane.v1',
  'workflow.sidecar-risk.v1',
  'workflow.routing-needed.v1',
  'workflow.step-budget.v1',
  'workflow.compact-now.v1',
  'workflow.summarize-vs-keep.v1',
  'memory.relevance.v1',
  'learn.candidate-class.v1',
];

describe('initial catalog', () => {
  it('registers the memory rerank question, staged off, owned by memoryRecall', () => {
    const entry = getDecision('memory.relevance.v1');
    expect(entry).toMatchObject({ family: 'memory', owner: 'memoryRecall', kind: 'noul', rolloutStage: 'off' });
    expect(entry.fallbackPolicy).toBe('bm25-order');
  });

  it('registers the full initial catalog and validates clean', () => {
    const result = validateRegistry();
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);

    const keys = DECISION_REGISTRY.map((entry) => entry.decisionKey);
    expect(keys).toEqual(EXPECTED_KEYS);
    expect(new Set(keys).size).toBe(keys.length);
    for (const entry of DECISION_REGISTRY) {
      expect(typeof entry.family).toBe('string');
      expect(entry.family.length).toBeGreaterThan(0);
      expect(typeof entry.owner).toBe('string');
      expect(entry.owner.length).toBeGreaterThan(0);
      expect(entry.schemaVersion).toBe(1);
    }
  });

  it('assigns the preflight family to taskRouting', () => {
    const preflight = listDecisions({ family: 'preflight' });
    expect(preflight.map((e) => e.decisionKey)).toEqual(EXPECTED_KEYS.slice(0, 7));
    for (const entry of preflight) {
      expect(entry.owner).toBe('taskRouting');
    }
  });

  it('getDecision returns the registered entry and null for unknown keys', () => {
    const entry = getDecision('preflight.lease.v1');
    expect(entry).not.toBeNull();
    expect(entry.family).toBe('preflight');
    expect(getDecision('nope.missing.v1')).toBeNull();
  });

  it('listDecisions filters by family and stage', () => {
    expect(listDecisions({ family: 'route' }).map((e) => e.decisionKey))
      .toEqual(['route.intent-kind.v1', 'route.delegation-role.v1']);
    // V5-03/14: route.intent-kind.v1 is the single applied key (applyClass 'apply').
    expect(listDecisions({ stage: 'off' }).length).toBe(DECISION_REGISTRY.length - 1);
    expect(listDecisions({ stage: 'default' }).map((e) => e.decisionKey)).toEqual(['route.intent-kind.v1']);
    expect(listDecisions()).toEqual(DECISION_REGISTRY);
  });

  it('populates the reserved review and workflow families, all staged off', () => {
    const review = listDecisions({ family: 'review' });
    expect(review.map((e) => e.decisionKey)).toEqual([
      'review.verdict.v1',
      'review.finding-bucket.v1',
      'review.panel-verdict.v1',
    ]);
    for (const entry of review) {
      expect(entry.owner).toBe('handoffReview');
      expect(entry.rolloutStage).toBe('off');
    }

    const workflow = listDecisions({ family: 'workflow' });
    expect(workflow.map((e) => e.decisionKey)).toEqual([
      'workflow.sidecar-lane.v1',
      'workflow.sidecar-risk.v1',
      'workflow.routing-needed.v1',
      'workflow.step-budget.v1',
      'workflow.compact-now.v1',
      'workflow.summarize-vs-keep.v1',
    ]);
    for (const entry of workflow) {
      expect(entry.owner).toBe('smallTaskMaintainer');
      expect(entry.rolloutStage).toBe('off');
    }
  });
});

describe('validateRegistry violations', () => {
  it('reports a duplicate decisionKey', () => {
    const registry = createDecisionRegistry();
    const entry = {
      decisionKey: 'route.intent-kind.v1',
      schemaVersion: 1,
      family: 'route',
      owner: 'taskRouting',
      kind: 'choice',
      candidatePolicy: 'owner-shortlist',
      probabilityPolicy: 'raw-label',
      fallbackPolicy: 'deterministic-baseline',
      telemetryClass: 'decision',
      rolloutStage: 'off',
    };
    registry.registerDecision(entry);
    registry.registerDecision({ ...entry, owner: 'otherOwner' });
    const result = registry.validateRegistry();
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => /duplicate/i.test(e) && e.includes('route.intent-kind.v1'))).toBe(true);
  });

  it('reports missing required fields and bad enums', () => {
    const registry = createDecisionRegistry();
    registry.registerDecision({ decisionKey: 'bad.entry.v1' });
    registry.registerDecision({
      decisionKey: 'bad.kind.v1',
      schemaVersion: 1,
      family: 'route',
      owner: 'taskRouting',
      kind: 'freeform',
      rolloutStage: 'loud',
    });
    const result = registry.validateRegistry();
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
    expect(result.errors.some((e) => e.includes('bad.entry.v1'))).toBe(true);
    expect(result.errors.some((e) => e.includes('bad.kind.v1'))).toBe(true);
  });

  it('rejects malformed decision keys', () => {
    const registry = createDecisionRegistry();
    registry.registerDecision({
      decisionKey: 'NoDotsOrVersion',
      schemaVersion: 1,
      family: 'route',
      owner: 'taskRouting',
      kind: 'choice',
    });
    const result = registry.validateRegistry();
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('NoDotsOrVersion'))).toBe(true);
  });
});

describe('registerDecision', () => {
  it('adds a retrievable entry to an isolated registry', () => {
    const registry = createDecisionRegistry();
    registry.registerDecision({
      decisionKey: 'workflow.next-block.v1',
      schemaVersion: 1,
      family: 'workflow',
      owner: 'workflowPolicy',
      kind: 'choice',
      rolloutStage: 'shadow',
    });
    expect(registry.getDecision('workflow.next-block.v1').family).toBe('workflow');
    expect(registry.listDecisions({ stage: 'shadow' }).length).toBe(1);
    // isolated instance does not leak into the module registry
    expect(getDecision('workflow.next-block.v1')).toBeNull();
  });
});
