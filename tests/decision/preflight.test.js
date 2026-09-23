import { describe, it, expect } from 'vitest';
import {
  buildPreflightBatch,
  validatePreflightAnswers,
  applyPreflight,
  buildFallbackPreflight,
} from '../../src/decision/preflight.js';

const HOST_CAPABILITIES = {
  fingerprint: 'host-fp-1',
  lanes: ['local-fix', 'shared-edit'],
  modelRoles: ['lite', 'code', 'smart'],
  modelIds: { lite: 'm-lite', code: 'm-code', smart: 'm-smart' },
  modelEfforts: {
    lite: ['low'],
    code: ['low', 'medium', 'high'],
    smart: ['low', 'medium', 'high', 'max'],
  },
  verificationDepths: ['sanity', 'targeted', 'impact', 'full'],
  canBindModel: true,
  canBindEffort: true,
};

const ROUTE = {
  routeVersion: 1,
  intent: { kind: 'mutation', mutability: 'mutating' },
  execution: { mode: 'local-fix', rigor: null, riskFloor: 'none', modelTier: 'code', effort: 'medium' },
  capabilityPolicy: { required: ['impact'], recommended: ['related-tests'] },
};

const CONFIG = {
  decisionPlane: {
    portableReasoningEfforts: ['low', 'medium', 'high', 'max'],
    leaseChoices: [1, 2, 5, 10],
    checkpoints: { default: 'unic-decision/laya-multilingual' },
  },
};

const PREFLIGHT_KEYS = [
  'preflight.execution-lane.v1',
  'preflight.model-role.v1',
  'preflight.reasoning-effort.v1',
  'preflight.rigor.v1',
  'preflight.capabilities.v1',
  'preflight.verification-depth.v1',
  'preflight.lease.v1',
];

function validAnswers(overrides = {}) {
  const base = {
    'preflight.execution-lane.v1': 'local-fix',
    'preflight.model-role.v1': 'code',
    'preflight.reasoning-effort.v1': 'medium',
    'preflight.rigor.v1': 2, // score → candidates[1] → 'r1'
    'preflight.capabilities.v1': 'required+recommended',
    'preflight.verification-depth.v1': 'targeted',
    'preflight.lease.v1': '5',
    ...overrides,
  };
  return PREFLIGHT_KEYS.map((decisionKey) => ({
    decisionKey,
    kind: decisionKey === 'preflight.rigor.v1' ? 'score' : 'choice',
    value: base[decisionKey],
    validationStatus: 'valid',
    fallbackCode: null,
  }));
}

describe('buildPreflightBatch', () => {
  it('builds one atomic preflight batch with the seven bundle questions', () => {
    const { batch } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
      languageClass: 'multilingual',
    });
    expect(batch.boundary).toBe('preflight');
    expect(batch.questions.map((q) => q.decisionKey)).toEqual(PREFLIGHT_KEYS);
    expect(batch.atomicQuestionGroups).toEqual([PREFLIGHT_KEYS]);
    expect(batch.checkpoint).toBe('unic-decision/laya-multilingual');
    // candidates are host-bounded, never invented
    const lane = batch.questions.find((q) => q.decisionKey === 'preflight.execution-lane.v1');
    expect(lane.candidates).toEqual(['local-fix', 'shared-edit']);
    const effort = batch.questions.find((q) => q.decisionKey === 'preflight.reasoning-effort.v1');
    expect(effort.candidates).toEqual(['low', 'medium', 'high', 'max']);
    const lease = batch.questions.find((q) => q.decisionKey === 'preflight.lease.v1');
    expect(lease.candidates).toEqual(['1', '2', '5', '10']);
  });
});

describe('validatePreflightAnswers + applyPreflight', () => {
  it('validates a coherent bundle and applies it atomically with a receipt', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    const result = validatePreflightAnswers(validAnswers(), {
      hostCapabilities: HOST_CAPABILITIES,
      riskFloor: { floor: 'none', codes: [] },
      candidateMap,
      batch,
      config: CONFIG,
    });
    expect(result.status).toBe('validated');
    expect(result.errors).toEqual([]);
    const bundle = result.bundle;
    expect(bundle.executionLane).toBe('local-fix');
    expect(bundle.executionModelRole).toBe('code');
    expect(bundle.executionModelId).toBe('m-code');
    expect(bundle.reasoningEffort).toBe('medium');
    expect(bundle.rigor).toBe('R1');
    expect(bundle.activeCapabilities).toEqual(['impact', 'related-tests']);
    expect(bundle.verificationDepth).toBe('targeted');
    expect(bundle.lease).toMatchObject({ granted: 5, remaining: 5, unit: 'generation' });
    expect(bundle.hostCapabilityFingerprint).toBe('host-fp-1');

    const applied = [];
    const host = {
      advisoryOnly: false,
      apply: (b) => {
        applied.push(b);
        return { acknowledged: true, contextFingerprint: 'ctx-1' };
      },
    };
    const { preflight, receipt } = applyPreflight(bundle, { host });
    expect(applied).toHaveLength(1);
    expect(preflight.status).toBe('applied');
    expect(receipt.status).toBe('applied');
    expect(receipt.confirmation).toBe('native-context-captured');
    expect(receipt.batchId).toBe(batch.batchId);
    expect(receipt.selected).toMatchObject({
      lane: 'local-fix',
      modelRole: 'code',
      modelId: 'm-code',
      reasoningEffort: 'medium',
    });
    expect(receipt.selected.lease).toMatchObject({ granted: 5, remaining: 5 });
    expect(receipt.cacheEpoch.id).toBe(bundle.cacheEpoch.id);
  });

  it('marks advisory hosts as adapter-applied', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    const { bundle } = validatePreflightAnswers(validAnswers(), {
      hostCapabilities: HOST_CAPABILITIES,
      riskFloor: { floor: 'none', codes: [] },
      candidateMap,
      batch,
      config: CONFIG,
    });
    const { preflight, receipt } = applyPreflight(bundle, {
      host: { advisoryOnly: true, apply: () => ({ acknowledged: true }) },
    });
    expect(preflight.status).toBe('applied');
    expect(receipt.confirmation).toBe('adapter-applied');
  });

  it('rejects a model/effort combination the host does not support — never coerced', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    const result = validatePreflightAnswers(
      validAnswers({
        'preflight.model-role.v1': 'lite',
        'preflight.reasoning-effort.v1': 'max',
      }),
      {
        hostCapabilities: HOST_CAPABILITIES,
        riskFloor: { floor: 'none', codes: [] },
        candidateMap,
        batch,
        config: CONFIG,
      },
    );
    expect(result.status).toBe('blocked');
    expect(result.bundle.status).toBe('blocked');
    expect(result.errors.some((e) => /effort/i.test(e))).toBe(true);
    // rejected, not coerced: the bundle keeps the unsupported pair for diagnostics
    expect(result.bundle.executionModelRole).toBe('lite');
    expect(result.bundle.reasoningEffort).toBe('max');
  });

  it('never half-applies: one invalid answer blocks the whole bundle', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    const answers = validAnswers();
    answers[4] = {
      decisionKey: 'preflight.capabilities.v1',
      kind: 'choice',
      value: null,
      validationStatus: 'invalid',
      fallbackCode: 'missing-answer',
    };
    const result = validatePreflightAnswers(answers, {
      hostCapabilities: HOST_CAPABILITIES,
      riskFloor: { floor: 'none', codes: [] },
      candidateMap,
      batch,
      config: CONFIG,
    });
    expect(result.status).toBe('blocked');
    expect(result.bundle.status).toBe('blocked');
    // atomic: even the valid fields are not applied
    const { preflight, receipt } = applyPreflight(result.bundle, {
      host: { advisoryOnly: false, apply: () => ({ acknowledged: true }) },
    });
    expect(preflight.status).toBe('blocked');
    expect(receipt.status).toBe('rejected');
  });

  it('enforces the deterministic floor on a high-risk route', () => {
    const { batch, candidateMap } = buildPreflightBatch({
      route: { ...ROUTE, execution: { ...ROUTE.execution, riskFloor: 'high-risk' } },
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    const result = validatePreflightAnswers(
      validAnswers({ 'preflight.rigor.v1': 1 }), // 'r0' under a high-risk floor
      {
        hostCapabilities: HOST_CAPABILITIES,
        riskFloor: { floor: 'high-risk', codes: ['security-sensitive'] },
        candidateMap,
        batch,
        config: CONFIG,
      },
    );
    expect(result.status).toBe('blocked');
    expect(result.errors.some((e) => /rigor|floor/i.test(e))).toBe(true);
  });
});

describe('buildFallbackPreflight', () => {
  it('builds a deterministic baseline bundle that applies as fallback', () => {
    const bundle = buildFallbackPreflight({
      route: ROUTE,
      hostCapabilities: HOST_CAPABILITIES,
      config: CONFIG,
    });
    expect(bundle.status).toBe('fallback');
    expect(bundle.executionLane).toBe('local-fix');
    expect(bundle.executionModelRole).toBe('code');
    expect(bundle.reasoningEffort).toBe('medium');
    const { preflight, receipt } = applyPreflight(bundle, {
      host: { advisoryOnly: false, apply: () => ({ acknowledged: true }) },
    });
    expect(preflight.status).toBe('applied');
    expect(receipt.confirmation).toBe('fallback-applied');
  });
});
