// V5-03 Auto Decision: preflight options come from the actual host capability map, are revalidated
// against current capability at execution, and the applied receipt shows what the host really took.
import { describe, it, expect } from 'vitest';
import {
  buildPreflightBatch, validatePreflightAnswers, applyPreflight, buildFallbackPreflight,
} from '../../src/decision/preflight.js';
import {
  createLease, consumeLease, invalidateLease, isLeaseActive, applyEpochChange, createCacheEpoch,
} from '../../src/decision/lease.js';
import { runShadowDecisions } from '../../src/decision/shadow.js';

const HOST = {
  fingerprint: 'host-claude-1',
  lanes: ['local-fix', 'shared-edit'],
  modelRoles: ['lite', 'code', 'smart'],
  modelIds: { lite: 'm-lite', code: 'm-code', smart: 'm-smart' },
  modelEfforts: { lite: ['low'], code: ['low', 'medium', 'high'], smart: ['low', 'medium', 'high', 'max'] },
  verificationDepths: ['sanity', 'targeted', 'impact', 'full'],
};
const ROUTE = {
  intent: { kind: 'mutation' },
  execution: { mode: 'local-fix', rigor: null, riskFloor: 'none', modelTier: 'code' },
  capabilityPolicy: { required: ['impact'], recommended: ['related-tests'] },
};
const CONFIG = { decisionPlane: { leaseChoices: [1, 2, 5, 10], checkpoints: { default: 'unic-decision' } } };
const KEYS = ['preflight.execution-lane.v1', 'preflight.model-role.v1', 'preflight.reasoning-effort.v1', 'preflight.rigor.v1',
  'preflight.capabilities.v1', 'preflight.verification-depth.v1', 'preflight.lease.v1'];
const answers = (o = {}) => {
  const v = { 'preflight.execution-lane.v1': 'shared-edit', 'preflight.model-role.v1': 'code', 'preflight.reasoning-effort.v1': 'high',
    'preflight.rigor.v1': 2, 'preflight.capabilities.v1': 'required-only', 'preflight.verification-depth.v1': 'targeted', 'preflight.lease.v1': '2', ...o };
  return KEYS.map((decisionKey) => ({ decisionKey, value: v[decisionKey], validationStatus: 'valid' }));
};
const q = (batch, key) => batch.questions.find((x) => x.decisionKey === key);
const build = (host = HOST, route = ROUTE) => buildPreflightBatch({ route, hostCapabilities: host, config: CONFIG });
const validate = (ans, host, built) => validatePreflightAnswers(ans, { hostCapabilities: host, riskFloor: { floor: 'none' }, candidateMap: built.candidateMap, batch: built.batch, config: CONFIG });

describe('V5-03 options are derived from the actual host capability map', () => {
  // V5-03 #26 #85
  it('lane, role and effort candidates are exactly what the identified host supports', () => {
    const { batch } = build();
    expect(q(batch, 'preflight.execution-lane.v1').candidates).toEqual(['local-fix', 'shared-edit']);
    expect(q(batch, 'preflight.model-role.v1').candidates).toEqual(['lite', 'code', 'smart']);
    expect(q(batch, 'preflight.reasoning-effort.v1').candidates).toEqual(['low', 'medium', 'high', 'max']);
    const limited = build({ ...HOST, fingerprint: 'host-codex-1', lanes: ['local-fix'], modelEfforts: { code: ['low', 'medium'] } });
    expect(q(limited.batch, 'preflight.execution-lane.v1').candidates).toEqual(['local-fix']);
    expect(q(limited.batch, 'preflight.reasoning-effort.v1').candidates).toEqual(['low', 'medium']);
    // the identified host changes the cache epoch the bundle belongs to
    expect(limited.batch.cacheEpoch.id).not.toBe(batch.cacheEpoch.id);
  });

  // V5-03 #283
  it('removing a lane from the host makes a previously eligible lane answer ineligible', () => {
    const built = build();
    expect(validate(answers(), HOST, built).status).toBe('validated');
    const without = { ...HOST, lanes: ['local-fix'] };
    const r = validate(answers(), without, build(without));
    expect(r.status).toBe('blocked');
    expect(r.errors).toContain("execution lane 'shared-edit' is not host-eligible.");
  });

  // V5-03 #283 #143
  it('removing an effort from a role makes that effort ineligible for the role', () => {
    const reduced = { ...HOST, modelEfforts: { ...HOST.modelEfforts, code: ['low', 'medium'] } };
    const r = validate(answers(), reduced, build(reduced));
    expect(r.status).toBe('blocked');
    expect(r.errors).toContain("reasoning effort 'high' is not supported by model role 'code'.");
    expect(validate(answers({ 'preflight.model-role.v1': 'smart' }), reduced, build(reduced)).status).toBe('validated');
  });

  // V5-03 #143
  it('a model role missing from the host capability map is rejected rather than coerced', () => {
    const r = validate(answers({ 'preflight.model-role.v1': 'vision' }), HOST, build());
    expect(r.status).toBe('blocked');
    expect(r.errors).toContain("model role 'vision' is not in the host capability map.");
    expect(r.bundle.executionModelId).toBeNull();
  });

  // V5-03 #85
  it('owner-bounded lease choices and required capabilities bound the offered options', () => {
    const { batch, candidateMap } = build();
    expect(q(batch, 'preflight.lease.v1').candidates).toEqual(['1', '2', '5', '10']);
    expect(candidateMap.capabilities).toEqual({ 'required-only': ['impact'], 'required+recommended': ['impact', 'related-tests'] });
    const r = validate(answers({ 'preflight.lease.v1': '7' }), HOST, { batch, candidateMap });
    expect(r.errors).toContain("preflight.lease.v1: '7' is not an owner-bounded lease choice.");
  });
});

describe('V5-03 confirmation at execution', () => {
  // V5-03 #50 #291
  it('a bundle decided under one capability map is blocked when revalidated after the capability changed', () => {
    const built = build();
    const before = validate(answers(), HOST, built);
    expect(before.status).toBe('validated');
    const after = validate(answers(), { ...HOST, lanes: ['local-fix'], fingerprint: 'host-claude-2' }, built);
    expect(after.status).toBe('blocked');
    expect(after.bundle.hostCapabilityFingerprint).toBe('host-claude-2');
  });

  // V5-03 #106
  it('a validated bundle is applied only when the host acknowledges it at execution', () => {
    const { bundle } = validate(answers(), HOST, build());
    const refused = applyPreflight(bundle, { host: { apply: () => ({ acknowledged: false }) } });
    expect(refused.receipt).toMatchObject({ status: 'rejected', confirmation: null });
    expect(refused.preflight.status).toBe('validated');
    const noHost = applyPreflight(bundle, {});
    expect(noHost.receipt.status).toBe('rejected');
    const blocked = validate(answers({ 'preflight.model-role.v1': 'vision' }), HOST, build()).bundle;
    let called = 0;
    expect(applyPreflight(blocked, { host: { apply: () => { called += 1; return { acknowledged: true }; } } }).receipt.status).toBe('rejected');
    expect(called).toBe(0);
  });

  // V5-03 #343 #156
  it('the receipt records the host context actually captured and whether the host only advised', () => {
    const { bundle } = validate(answers(), HOST, build());
    const native = applyPreflight(bundle, { host: { apply: () => ({ acknowledged: true, contextFingerprint: 'ctx-9', evidenceRefs: ['host-log:1'] }) } });
    expect(native.receipt).toMatchObject({ status: 'applied', confirmation: 'native-context-captured', hostContextFingerprint: 'ctx-9', evidenceRefs: ['host-log:1'] });
    expect(native.receipt.selected).toMatchObject({ lane: 'shared-edit', modelRole: 'code', modelId: 'm-code', reasoningEffort: 'high' });
    const advisory = applyPreflight(bundle, { host: { advisoryOnly: true, apply: () => ({ acknowledged: true }) } });
    expect(advisory.receipt.confirmation).toBe('adapter-applied');
    expect(advisory.receipt.hostContextFingerprint).toBeNull();
  });

  // V5-03 #156 #95
  it('a deterministic fallback bundle is labelled fallback-applied, never as a model selection', () => {
    const fb = buildFallbackPreflight({ route: ROUTE, hostCapabilities: HOST, config: CONFIG });
    expect(fb.status).toBe('fallback');
    expect(fb.batchId).toBeNull();
    const r = applyPreflight(fb, { host: { apply: () => ({ acknowledged: true }) } });
    expect(r.receipt.confirmation).toBe('fallback-applied');
  });

  // V5-03 #218
  it('a canary preflight with a host-ineligible answer applies the deterministic bundle, never a half-applied one', async () => {
    const tool = { id: 'c', type: 'function', function: { name: 'decide', arguments: JSON.stringify({
      'preflight.execution-lane.v1': 'local-fix', 'preflight.model-role.v1': 'lite', 'preflight.reasoning-effort.v1': 'low',
      'preflight.rigor.v1': 'r1', 'preflight.capabilities.v1': 'required-only', 'preflight.verification-depth.v1': 'targeted', 'preflight.lease.v1': '1',
    }) } };
    const transport = async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [tool] } }] }) });
    const run = (host) => runShadowDecisions({
      route: ROUTE, transport, hostCapabilities: host,
      config: { decisionPlane: { enabled: true, stage: 'canary', checkpoints: { default: 'unic-decision' }, timeoutMs: 500 } },
      env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' },
    });
    const ok = await run(HOST);
    expect(ok.preflight).toMatchObject({ status: 'validated', executionModelRole: 'lite', reasoningEffort: 'low' });
    const out = await run({ ...HOST, modelEfforts: { ...HOST.modelEfforts, lite: ['medium'] } });
    expect(out.receipt.outcomeClass).toBe('accepted');
    expect(out.preflight.status).toBe('fallback');
    expect(out.preflight.executionModelRole).not.toBe('lite');
  });
});

describe('V5-03 lease and cache epoch invalidation', () => {
  // V5-03 #76 #268
  it('every material change code ends the lease so the governing selection must be re-decided', () => {
    for (const code of ['new-input', 'tool-failure', 'model-change', 'lane-change', 'risk-floor-change', 'source-revision', 'config-revision']) {
      const lease = invalidateLease(createLease(5), code);
      expect(isLeaseActive(lease)).toBe(false);
      expect(lease.invalidationCodes).toEqual([code]);
      expect(() => consumeLease(lease)).toThrow(/inactive lease/);
    }
    expect(() => invalidateLease(createLease(5), 'felt-like-it')).toThrow(/unknown lease invalidation code/);
  });

  // V5-03 #251 #297
  it('a lease keeps serving unchanged generations until used up', () => {
    let lease = createLease(2);
    lease = consumeLease(lease);
    expect(isLeaseActive(lease)).toBe(true);
    lease = consumeLease(lease);
    expect(isLeaseActive(lease)).toBe(false);
    expect(() => createLease(3, 'generation', { choices: [1, 2, 5] })).toThrow(/owner-bounded/);
  });

  // V5-03 #291 #251
  it('a lane or effort change opens a new epoch and requires preflight, an unrelated change keeps the epoch', () => {
    const epoch = createCacheEpoch({ id: 'e1' });
    const lane = applyEpochChange(epoch, { field: 'executionLane' });
    expect(lane).toMatchObject({ changeMode: 'new-epoch', requiresPreflight: true });
    expect(lane.closedEpoch.status).toBe('closed');
    expect(lane.epoch.parentId).toBe('e1');
    const unrelated = applyEpochChange(epoch, { field: 'verificationDepth' });
    expect(unrelated).toMatchObject({ changeMode: 'native-cache-safe', requiresPreflight: false, closedEpoch: null });
    expect(unrelated.epoch.id).toBe('e1');
    const proven = applyEpochChange(epoch, { field: 'reasoningEffort', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev:1' });
    expect(proven.changeMode).toBe('native-cache-safe');
    expect(applyEpochChange(epoch, { field: 'reasoningEffort', verifiedNativeUpdate: true }).changeMode).toBe('new-epoch');
  });
});
