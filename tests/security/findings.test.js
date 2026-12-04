import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalize, dedupe, mergeState, triage, verify, priority, toSarif, toMarkdown, fingerprint } from '../../template_project/.claude/ukit/security/findings.mjs';

const T = '2026-12-04T00:00:00.000Z';
const raw = (o = {}) => ({ providerId: 'builtin-sast', ruleId: 'r1', category: 'INJ-CMD', title: 'exec', severity: 'high', confidence: 'medium', file: 'src/a.js', line: 3, snippet: 'exec(`ls ${x}`)', message: 'm', ...o });
const one = (o, ctx) => normalize([raw(o)], { now: T, ...ctx })[0];
const FAKE = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';

describe('fingerprints', () => {
  it('is stable across line shifts', () => {
    expect(one({ line: 3 }).fingerprint).toBe(one({ line: 40 }).fingerprint);
  });
  it('distinguishes identical snippets at different occurrences', () => {
    const [a, b] = normalize([raw({ line: 3 }), raw({ line: 9 })], { now: T });
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });
  it('differs by file', () => {
    expect(one({ file: 'b.js' }).fingerprint).not.toBe(one().fingerprint);
  });
  it('dependency key ignores file lines and uses advisory', () => {
    const p = { ecosystem: 'npm', name: 'x', version: '1.0.0', fixedIn: ['1.0.1'] };
    expect(fingerprint({ package: p, ghsa: ['GHSA-aaaa'], cve: ['CVE-2020-1'] })).toBe(fingerprint({ package: p, ghsa: ['GHSA-aaaa'], line: 5 }));
  });
});

describe('normalize / initial status', () => {
  it('scanner medium finding is suspected', () => expect(one().status).toBe('suspected'));
  it('high-confidence secret is confirmed and snippet redacted', () => {
    const f = one({ category: 'DAT-HARDCODED-SECRET', confidence: 'high', snippet: `token = "${FAKE}"` });
    expect(f.status).toBe('confirmed');
    expect(JSON.stringify(f)).not.toContain(FAKE);
  });
  it('imported always suspected', () => {
    expect(one({ category: 'DAT-HARDCODED-SECRET', confidence: 'high' }, { imported: true }).status).toBe('suspected');
  });
  it('unknown severity preserved as unknown', () => expect(one({ severity: 'weird' }).severity).toBe('unknown'));
  it('non-object input skipped', () => expect(normalize([null, 3, 'x'], {})).toEqual([]));
});

describe('dedupe / mergeState', () => {
  it('merges two tools on same line, raises confidence', () => {
    const a = one({ providerId: 'p1', confidence: 'low' });
    const b = one({ providerId: 'p2', ruleId: 'r9', confidence: 'low' });
    const [m, ...rest] = dedupe([a, b]);
    expect(rest).toHaveLength(0);
    expect(m.provenance).toHaveLength(2);
    expect(m.confidence).toBe('medium');
  });
  it('FP classification persists across runs', () => {
    const f = one();
    const t = triage([f], f.id, 'false-positive', { by: 'owner', note: 'test fixture only', at: T });
    const merged = mergeState(t.findings, [one({ line: 50 })], { scanScope: 'full' });
    expect(merged[0].status).toBe('false-positive');
    expect(merged[0].triage.note).toBe('test fixture only');
  });
  it('unobserved in full scan => fixed, not verified', () => {
    const f = one();
    expect(mergeState([f], [], { scanScope: 'full', scannedFiles: ['src/a.js'] })[0].status).toBe('fixed');
  });
  it('unobserved because not scanned stays unchanged', () => {
    const f = one();
    expect(mergeState([f], [], { scanScope: 'changed', scannedFiles: ['other.js'] })[0].status).toBe('suspected');
  });
  it('fixed finding that reappears is reopened with history', () => {
    const f = { ...one(), status: 'fixed' };
    const m = mergeState([f], [one()], {})[0];
    expect(m.status).toBe('suspected');
    expect(m.history.length).toBeGreaterThan(1);
  });
});

describe('triage rules', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sec-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'x\ny\nexec(`ls ${x}`)\n');
  fs.writeFileSync(path.join(root, 'repro.test.js'), '// reproduces INJ-CMD\n'); fs.writeFileSync(path.join(root, 'other.test.js'), 'it("x")\n');
  const f = one();
  it('confirmed needs evidence', () => expect(triage([f], f.id, 'confirmed', { root }).error).toBe('evidence-required'));
  it('confirmed with matching location ok', () => {
    const r = triage([f], f.id, 'confirmed', { root, evidence: { kind: 'location' }, at: T });
    expect(r.ok).toBe(true);
    expect(r.finding.history.at(-1).status).toBe('confirmed');
    expect(r.finding.originalClassification.status).toBe('suspected');
  });
  it('location mismatch rejected', () => {
    fs.writeFileSync(path.join(root, 'src/a.js'), 'x\ny\nchanged\n');
    expect(triage([f], f.id, 'confirmed', { root, evidence: { kind: 'location' } }).ok).toBe(false);
  });
  it('AI-origin needs repro-test', () => {
    const ai = one({ providerId: 'ai-review' });
    expect(triage([ai], ai.id, 'confirmed', { root, evidence: { kind: 'location' } }).ok).toBe(false);
    expect(triage([ai], ai.id, 'confirmed', { root, evidence: { kind: 'repro-test', path: 'repro.test.js' } }).ok).toBe(true);
    // an existing but unrelated test is not a receipt for this finding
    expect(triage([ai], ai.id, 'confirmed', { root, evidence: { kind: 'repro-test', path: 'other.test.js' } }).error).toBe('repro-test-unrelated');
  });
  it('direct verified rejected', () => expect(triage([f], f.id, 'verified', { note: 'x' }).error).toMatch(/verify/));
  it('FP and accepted-risk need note', () => {
    expect(triage([f], f.id, 'false-positive', {}).error).toBe('note-required');
    expect(triage([f], f.id, 'accepted-risk', {}).error).toBe('note-required');
  });
  it('secret FP needs not-a-credential reason; critical accepted-risk needs owner', () => {
    const s = one({ category: 'DAT-HARDCODED-SECRET', confidence: 'high' });
    expect(triage([s], s.id, 'false-positive', { note: 'looks ok' }).ok).toBe(false);
    expect(triage([s], s.id, 'false-positive', { note: 'placeholder, not a credential' }).ok).toBe(true);
    const c = one({ severity: 'critical' });
    expect(triage([c], c.id, 'accepted-risk', { note: 'n', by: 'agent' }).ok).toBe(false);
  });
  it('secret fixed keeps rotation requirement', () => {
    const s = one({ category: 'DAT-HARDCODED-SECRET', confidence: 'high', remediation: 'Remove it.' });
    expect(triage([s], s.id, 'fixed', {}).finding.remediation).toMatch(/rotation/i);
    expect(toMarkdown([triage([s], s.id, 'fixed', {}).finding])).toMatch(/rotation required/);
  });
  it('does not mutate input', () => {
    triage([f], f.id, 'fixed', {});
    expect(f.status).toBe('suspected');
  });
});

describe('verify flow', () => {
  const f = { ...one(), status: 'fixed' };
  it('absent + covering provider => verified', () => expect(verify([f], f.id, { providerCovers: true }).finding.status).toBe('verified'));
  it('present => confirmed', () => expect(verify([f], f.id, { rescanFingerprints: [f.fingerprint], providerCovers: true }).finding.status).toBe('confirmed'));
  it('no covering provider or failed test stays fixed', () => {
    expect(verify([f], f.id, { providerCovers: false }).finding.status).toBe('fixed');
    expect(verify([f], f.id, { providerCovers: true, testExit: 1 }).finding.status).toBe('fixed');
  });
});

describe('priority / output', () => {
  it('priority bounded, no cvss fabricated', () => {
    const f = one({ severity: 'critical', confidence: 'high', kev: true });
    expect(priority(f)).toBeLessThanOrEqual(100);
    expect(f.cvss).toBeUndefined();
    expect(f.kev).toBe(true);
    expect(one().kev).toBeNull();
  });
  it('SARIF 2.1.0 shape with fingerprints', () => {
    const f = one();
    const s = toSarif([f, one({ providerId: 'other', file: '/etc/passwd' })]);
    expect(s.version).toBe('2.1.0');
    expect(s.runs).toHaveLength(2);
    expect(s.runs[0].results[0].partialFingerprints['ukitFingerprint/v1']).toBe(f.fingerprint);
    expect(s.runs[0].results[0].locations[0].physicalLocation.region.startLine).toBe(3);
    expect(s.runs[1].results[0].locations).toBeUndefined();
    expect(toSarif([]).runs).toHaveLength(1);
  });
  it('markdown has non-security section and class grouping', () => {
    const a = { ...one(), remediationClass: 'A' };
    const d = { ...one({ file: 'z.js' }), kind: 'non-security', title: 'dead code' };
    const md = toMarkdown({ findings: [a, d] });
    expect(md).toContain('NON_SECURITY_FINDINGS — NOT MODIFIED');
    expect(md).toContain('Class A');
    expect(md.indexOf('dead code')).toBeGreaterThan(md.indexOf('NON_SECURITY'));
  });
});

describe('audit hardening', () => {
  it('one location reported by two providers keeps one ID; distinct sinks keep distinct stable IDs', () => {
    const a = raw({ providerId: 'p1' }); const b = raw({ providerId: 'p2', ruleId: 'r2' });
    const d = dedupe(normalize([a, b], { now: T }));
    expect(d).toHaveLength(1); expect(d[0].provenance.map((x) => x.providerId).sort()).toEqual(['p1', 'p2']);
    const two = normalize([a, { ...a }], { now: T }).map((f) => f.id);
    expect(new Set(two).size).toBe(2);
    expect(dedupe(normalize([b, a], { now: T }))[0].id).toBe(d[0].id);
  });
  it('secrets in structured fields and triage evidence are redacted at intake', () => {
    const f = one({ businessImpact: `leaks ${FAKE}`, rootCause: FAKE, verification: [{ cmd: FAKE }], component: FAKE });
    expect(JSON.stringify(f)).not.toContain(FAKE);
    const t = triage([f], f.id, 'mitigated', { note: 'waf', evidence: { kind: 'note', detail: FAKE, secret: FAKE } });
    expect(JSON.stringify(t.findings)).not.toContain(FAKE);
  });
});
