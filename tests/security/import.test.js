import { describe, it, expect } from 'vitest';
import { importReport, detectFormat, correlate, compareImports, parseXml } from '../../template_project/.claude/ukit/security/import.mjs';
import { normalize } from '../../template_project/.claude/ukit/security/findings.mjs';

const FAKE = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
const imp = (t, f = 'auto') => importReport(t, { format: f });
const sarif = JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'Semgrep', rules: [{ id: 'r1', shortDescription: { text: 'cmd inj' }, properties: { 'security-severity': '8.1' } }] } }, results: [{ ruleId: 'r1', level: 'error', message: { text: `leaked ${FAKE}` }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a.js' }, region: { startLine: 4 } } }] }] }] });
const nessus = '<?xml version="1.0"?><NessusClientData_v2><Report><ReportHost name="10.0.0.5"><ReportItem pluginID="1234" pluginName="OpenSSL bug" port="443" severity="4"><cve>CVE-2024-0001</cve><solution>Upgrade</solution></ReportItem></ReportHost></Report></NessusClientData_v2>';
const trivy = JSON.stringify({ Results: [{ Target: 'package-lock.json', Type: 'npm', Vulnerabilities: [{ VulnerabilityID: 'CVE-2024-1111', PkgName: 'lodash', InstalledVersion: '4.17.0', FixedVersion: '4.17.21', Severity: 'HIGH', Title: 't' }] }] });

describe('formats', () => {
  it('SARIF', () => {
    const r = imp(sarif);
    expect(r.format).toBe('sarif');
    const f = r.findings[0];
    expect(f.status).toBe('suspected');
    expect(f.severity).toBe('high');
    expect(f.location).toMatchObject({ file: 'src/a.js', line: 4 });
    expect(f.provenance[0].providerId).toBe('import:sarif');
    expect(f.imported.reportId).toMatch(/^[a-f0-9]{64}$/);
  });
  it('redacts secrets in evidence', () => {
    expect(JSON.stringify(imp(sarif).findings)).not.toContain(FAKE);
  });
  it('Nessus XML', () => {
    const r = imp(nessus);
    expect(r.format).toBe('nessus');
    expect(r.findings[0].refs.cve).toContain('CVE-2024-0001');
    expect(r.findings[0].imported).toMatchObject({ originalId: '1234', asset: '10.0.0.5' });
  });
  it('Qualys CSV', () => {
    const r = imp('QID,Title,Severity,CVE ID,IP\n11111,"Bad, thing",4,CVE-2023-9999,10.1.1.1\n');
    expect(r.format).toBe('qualys');
    expect(r.findings[0].severity).toBe('high');
    expect(r.findings[0].title).toBe('Bad, thing');
  });
  it('Burp XML', () => {
    const r = imp('<issues><issue><name>XSS</name><host>http://x</host><path>/a</path><severity>High</severity><confidence>Certain</confidence></issue></issues>');
    expect(r.format).toBe('burp');
    expect(r.findings[0].severity).toBe('high');
  });
  it('ZAP JSON and XML', () => {
    const j = imp(JSON.stringify({ site: [{ '@name': 'http://t', alerts: [{ pluginid: '10', alert: 'CSP', riskcode: '2', instances: [{ uri: 'http://t/x' }] }] }] }));
    expect(j.format).toBe('zap');
    expect(j.findings[0].severity).toBe('medium');
    const x = imp('<OWASPZAPReport><site><alerts><alertitem><pluginid>1</pluginid><alert>A</alert><riskcode>3</riskcode></alertitem></alerts></site></OWASPZAPReport>');
    expect(x.format).toBe('zap-xml');
    expect(x.findings[0].severity).toBe('high');
  });
  it('Trivy JSON -> dependency finding', () => {
    const f = imp(trivy).findings[0];
    expect(f.package).toMatchObject({ name: 'lodash', version: '4.17.0', fixedIn: ['4.17.21'] });
  });
  it('OSV JSON', () => {
    const r = imp(JSON.stringify({ results: [{ source: { path: 'yarn.lock' }, packages: [{ package: { name: 'a', version: '1.0.0', ecosystem: 'npm' }, vulnerabilities: [{ id: 'GHSA-abcd-efgh-jklm', aliases: ['CVE-2024-2222'], summary: 's' }] }] }] }));
    expect(r.format).toBe('osv');
    expect(r.findings[0].refs.cve).toContain('CVE-2024-2222');
  });
  it('Gitleaks JSON: secret redacted', () => {
    const r = imp(JSON.stringify([{ RuleID: 'github-pat', Description: 'GitHub PAT', File: 'src/c.js', StartLine: 2, Match: `t=${FAKE}`, Secret: FAKE }]));
    expect(r.format).toBe('gitleaks');
    expect(r.findings[0].status).toBe('suspected');
    expect(JSON.stringify(r.findings)).not.toContain(FAKE);
  });
  it('Snyk OS JSON', () => {
    const r = imp(JSON.stringify({ vulnerabilities: [{ id: 'SNYK-1', title: 'Proto', severity: 'high', packageName: 'm', version: '1.0.0', identifiers: { CVE: ['CVE-2022-1'] }, fixedIn: ['1.0.1'] }], packageManager: 'npm' }));
    expect(r.format).toBe('snyk');
    expect(r.findings[0].refs.cve).toContain('CVE-2022-1');
  });
  it('SonarQube issues JSON', () => {
    const r = imp(JSON.stringify({ issues: [{ rule: 'js:S1', message: 'm', severity: 'CRITICAL', component: 'proj:src/a.js', line: 9 }] }));
    expect(r.format).toBe('sonarqube');
    expect(r.findings[0].location).toMatchObject({ file: 'src/a.js', line: 9 });
  });
  it('generic CSV and plain text', () => {
    expect(imp('title,severity,cve,host\nFoo,medium,CVE-2021-1234,h1\n').findings[0].severity).toBe('medium');
    const t = imp('Report says CVE-2021-44228 and cve-2024-0001 are present. CVE-2021-44228 again.');
    expect(t.format).toBe('text');
    expect(t.findings).toHaveLength(2);
  });
  it('paths outside project or absolute are dropped', () => {
    const s = sarif.replace('src/a.js', '/etc/passwd');
    expect(imp(s).findings[0].location).toBeNull();
    expect(imp(sarif.replace('src/a.js', '../../x')).findings[0].location).toBeNull();
  });
});

describe('safety', () => {
  it('rejects DOCTYPE/ENTITY XML without throwing', () => {
    const r = imp('<!DOCTYPE x [<!ENTITY a "b">]><NessusClientData_v2/>', 'nessus');
    expect(r.findings).toEqual([]);
    expect(r.warnings[0]).toMatch(/doctype/);
    expect(() => parseXml('<!ENTITY x "y"><a/>')).toThrow();
  });
  it('malformed / empty / non-string input returns [] + warnings', () => {
    for (const t of ['{bad json', '', 'nothing here', null, 42]) {
      const r = importReport(t);
      expect(r.findings).toEqual([]);
      expect(r.warnings.length).toBeGreaterThan(0);
    }
    expect(importReport('{"x":', { format: 'sarif' }).findings).toEqual([]);
    expect(importReport('x', { format: 'bogus' }).findings).toEqual([]);
  });
  it('size cap enforced', () => {
    expect(importReport('a'.repeat(20 * 1024 * 1024 + 1)).warnings[0]).toMatch(/cap/);
  });
  it('detectFormat', () => {
    expect(detectFormat(sarif)).toBe('sarif');
    expect(detectFormat(trivy)).toBe('trivy');
    expect(detectFormat('<foo/>')).toBeNull();
  });
});

describe('correlate / compare', () => {
  const internal = normalize([{ providerId: 'osv-scanner', ruleId: 'GHSA-x', category: 'SUP-VULN-DEPS', title: 'lodash', severity: 'high', confidence: 'high', cve: ['CVE-2024-1111'], package: { ecosystem: 'npm', name: 'lodash', version: '4.17.0', fixedIn: [] } }], { now: 'T' });
  it('correlates by CVE + package', () => {
    const r = correlate(imp(trivy).findings, internal);
    expect(r.links).toHaveLength(1);
    expect(r.imported[0].relatedFindings).toContain(internal[0].id);
  });
  it('correlates by file+rule', () => {
    const a = imp(sarif).findings;
    const i = normalize([{ providerId: 'x', ruleId: 'r1', file: 'src/a.js', title: 't', severity: 'low', confidence: 'low', snippet: 'q' }], { now: 'T' });
    expect(correlate(a, i).links).toHaveLength(1);
  });
  it('compare: closed, stillOpen, new', () => {
    const before = [...imp(trivy).findings, ...imp(nessus).findings];
    const after = [...imp(trivy).findings, ...imp(sarif).findings];
    const c = compareImports(before, after);
    expect(c.closed).toHaveLength(1);
    expect(c.stillOpen).toHaveLength(1);
    expect(c.new).toHaveLength(1);
  });
  it('UKit-fixed but still in external scan => discrepancy', () => {
    const fixed = [{ ...internal[0], status: 'verified' }];
    const t = imp(trivy).findings;
    const c = compareImports(t, t, fixed);
    expect(c.discrepancies).toHaveLength(1);
    expect(c.stillOpen[0].discrepancy).toBe(true);
  });
});
