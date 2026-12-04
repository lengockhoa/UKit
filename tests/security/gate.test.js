import { describe, it, expect } from 'vitest';
import { normalize } from '../../template_project/.claude/ukit/security/findings.mjs';
import { evaluateGate } from '../../template_project/.claude/ukit/security/gate.mjs';

const T = '2026-12-04T00:00:00.000Z';
const mkf = (o = {}, status = 'verified') => ({ ...normalize([{ providerId: 'p', ruleId: 'r', category: 'INJ-CMD', title: 't', severity: 'high', confidence: 'high', file: 'a.js', snippet: 's' + Math.random(), ...o }], { now: T })[0], status });
const bind = { gitHead: 'h', dirtyHash: 'd', scope: 'full', providerVersions: { p: '1' }, intelSnapshotId: 'i1', registryVersion: 'r' };
const base = () => ({ findings: [], coverage: [{ id: 'INJ-CMD', status: 'tested' }], intelSnapshot: { id: 'i1', complete: true, sources: [{ name: 'osv', ok: true, fresh: true }] }, inventory: { gaps: [] }, providers: [{ id: 'p', status: 'ok' }], evidenceBinding: { ...bind, baseline: { ignoreRuleCount: 0, testCount: 10 } }, current: { ...bind, ignoreRuleCount: 0, testCount: 10 } });
const run = (o = {}) => evaluateGate({ ...base(), ...o });

describe('gate outcomes', () => {
  it('clean strict => PASS (repo evidence only, deployment pending)', () => {
    const g = run({ findings: [mkf()] });
    expect(g.outcome).toBe('SECURITY_PASS');
    expect(g.dimensions.deployment).toBe('pending');
    expect(g.closure.FIXED_AND_VERIFIED).toBe(1);
  });
  it('open suspected low blocks strict', () => expect(run({ findings: [mkf({ severity: 'low' }, 'suspected')] }).outcome).toBe('SECURITY_FAIL'));
  it('confirmed low blocks strict', () => expect(run({ findings: [mkf({ severity: 'low' }, 'confirmed')] }).outcome).toBe('SECURITY_FAIL'));
  it('confirmed unknown severity blocks strict', () => expect(run({ findings: [mkf({ severity: 'unknown' }, 'confirmed')] }).outcome).toBe('SECURITY_FAIL'));
  it('standard profile ignores low suspected but not confirmed', () => {
    expect(run({ profile: 'standard', findings: [mkf({ severity: 'low' }, 'suspected')] }).outcome).toBe('SECURITY_PASS');
    expect(run({ profile: 'standard', findings: [mkf({ severity: 'low' }, 'confirmed')] }).outcome).toBe('SECURITY_FAIL');
  });
  it('accepted-risk does not pass strict', () => {
    const f = { ...mkf({}, 'accepted-risk'), triage: { note: 'ok', by: 'owner' } };
    const g = run({ findings: [f] });
    expect(g.outcome).toBe('SECURITY_FAIL');
    expect(g.openFindings).toHaveLength(1);
  });
  it('false-positive closes only with evidence', () => {
    expect(run({ findings: [{ ...mkf({}, 'false-positive'), triage: { note: 'n' } }] }).outcome).toBe('SECURITY_FAIL');
    const fp = mkf({}, 'false-positive');
    expect(run({ findings: [{ ...fp, triage: { note: 'n', evidence: { kind: 'repro-test', path: 't', ref: fp.id } } }] }).outcome).toBe('SECURITY_PASS');
    // a receipt for another finding, or an imported finding closed by internal triage only, never closes
    expect(run({ findings: [{ ...fp, triage: { note: 'n', evidence: { kind: 'repro-test', path: 't', ref: 'SEC-other' } } }] }).outcome).toBe('SECURITY_FAIL');
    expect(run({ findings: [{ ...fp, imported: { scanner: 'ext' }, triage: { note: 'n', evidence: { kind: 'repro-test', path: 't', ref: fp.id } } }] }).outcome).not.toBe('SECURITY_PASS');
  });
  it('withdrawn advisory closes as not-affected-with-evidence', () => {
    const f = { ...mkf({}, 'not-applicable'), notAffected: { source: 'withdrawn', justification: 'advisory withdrawn', evidence: { withdrawn: '2026-01-01' } } };
    const g = run({ findings: [f] });
    expect(g.outcome).toBe('SECURITY_PASS');
    expect(g.closure.NOT_AFFECTED_WITH_EVIDENCE).toBe(1);
  });
  it('not-applicable without evidence is incomplete', () => expect(run({ findings: [mkf({}, 'not-applicable')] }).outcome).toBe('SECURITY_INCOMPLETE'));
  it('fixed but unverified is incomplete', () => expect(run({ findings: [mkf({}, 'fixed')] }).outcome).toBe('SECURITY_INCOMPLETE'));
});

describe('incompleteness', () => {
  it('stale intel => INCOMPLETE', () => {
    const g = run({ intelSnapshot: { complete: false, sources: [{ name: 'osv', ok: false }] } });
    expect(g.outcome).toBe('SECURITY_INCOMPLETE');
    expect(g.dimensions['intel-freshness']).toBe('incomplete');
  });
  it('missing intel => INCOMPLETE', () => expect(run({ intelSnapshot: null }).outcome).toBe('SECURITY_INCOMPLETE'));
  it('scanner failure is not a pass', () => expect(run({ providers: [{ id: 'p', status: 'timeout' }] }).outcome).toBe('SECURITY_INCOMPLETE'));
  it('not-tested required check => INCOMPLETE', () => expect(run({ coverage: [{ id: 'INJ-SQL', status: 'not-tested', reason: 'no provider' }] }).outcome).toBe('SECURITY_INCOMPLETE'));
  it('inventory gap => INCOMPLETE', () => {
    const g = run({ inventory: { gaps: [{ id: 'os-packages-unknown', layer: 'os' }] } });
    expect(g.outcome).toBe('SECURITY_INCOMPLETE');
    expect(g.dimensions.os).toBe('incomplete');
  });
  it('FAIL wins over INCOMPLETE', () => expect(run({ intelSnapshot: null, findings: [mkf({}, 'confirmed')] }).outcome).toBe('SECURITY_FAIL'));
});

describe('evidence binding and anti-artificial-PASS', () => {
  it('changed git head makes evidence stale', () => {
    const g = run({ current: { ...base().current, gitHead: 'other' } });
    expect(g.stale).toBe(true);
    expect(g.outcome).toBe('SECURITY_INCOMPLETE');
  });
  it('changed intel snapshot invalidates', () => expect(run({ current: { ...base().current, intelSnapshotId: 'i2' } }).stale).toBe(true));
  it('missing binding is stale', () => expect(run({ evidenceBinding: null }).outcome).toBe('SECURITY_INCOMPLETE'));
  it('ignore-rule growth => FAIL', () => expect(run({ current: { ...base().current, ignoreRuleCount: 2 } }).outcome).toBe('SECURITY_FAIL'));
  it('removed tests => FAIL', () => expect(run({ current: { ...base().current, testCount: 5 } }).outcome).toBe('SECURITY_FAIL'));
  it('severity downgrade without evidence => FAIL', () => {
    const f = { ...mkf({ severity: 'critical' }, 'verified'), severity: 'low' };
    expect(run({ findings: [f] }).outcome).toBe('SECURITY_FAIL');
  });
  it('failed batch validation => FAIL on protected-core', () => {
    const g = run({ batches: [{ id: 'b', validation: { ok: false, violations: ['protected file changed'] } }] });
    expect(g.outcome).toBe('SECURITY_FAIL');
    expect(g.dimensions['protected-core-integrity']).toBe('fail');
  });
  it('non-security findings never gate', () => expect(run({ findings: [{ ...mkf({}, 'suspected'), kind: 'non-security' }] }).outcome).toBe('SECURITY_PASS'));
  it('external discrepancy fails external-reconciliation', () => {
    const f = { ...mkf({}, 'suspected'), imported: { scanner: 'x' }, discrepancy: true };
    expect(run({ findings: [f] }).dimensions['external-reconciliation']).toBe('fail');
  });
  it('awaiting approval batch => WAITING', () => expect(run({ batches: [{ id: 'b', status: 'awaiting-approval' }] }).outcome).toBe('WAITING_FOR_OWNER_AUTHORIZATION'));
  it('assessment mode returns ASSESSMENT_COMPLETE when nothing blocks', () => expect(run({ mode: 'assessment' }).outcome).toBe('ASSESSMENT_COMPLETE'));
});

describe('gate requires evidence, not absence of bad news', () => {
  it('empty coverage, no providers, or an incomplete binding is never SECURITY_PASS', () => {
    expect(run({ coverage: [] }).reasons).toContain('coverage-missing');
    expect(run({ providers: [] }).outcome).toBe('SECURITY_INCOMPLETE');
    const g = evaluateGate({ findings: [], coverage: [], providers: [], intelSnapshot: { complete: true, sources: [] }, inventory: { gaps: [] }, evidenceBinding: {}, current: { requireProduction: true } });
    expect(g.outcome).toBe('SECURITY_INCOMPLETE'); expect(g.reasons.join()).toMatch(/evidence-binding-incomplete/);
  });
  it('false-positive with untyped evidence ({unrelated:true}) does not close', () => {
    expect(run({ findings: [{ ...mkf({}, 'false-positive'), triage: { note: 'n', evidence: { unrelated: true } } }] }).outcome).toBe('SECURITY_FAIL');
  });
  it('deployment is never pass without deployedVerified', () => {
    expect(run().dimensions.deployment).toBe('pending');
  });
});
