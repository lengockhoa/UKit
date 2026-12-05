import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importReport, parseCsv } from '../../template_project/.claude/ukit/security/import.mjs';
import { normalize, verify, toMarkdown } from '../../template_project/.claude/ukit/security/findings.mjs';
import { assessIncident } from '../../template_project/.claude/ukit/security/incident.mjs';

const sar = (results, rules = []) => JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'x', rules } }, results }] });
const res = (uri, extra = {}) => ({ ruleId: 'r1', level: 'error', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri }, region: { startLine: 3 } } }], ...extra });

describe('round10 import', () => {
  it('CSV: a quote inside an unquoted cell is literal', () => {
    expect(parseCsv('a,5" pipe,c\n')[0]).toEqual(['a', '5" pipe', 'c']);
  });
  it.each(['%2e%2e/secret.js', 'src/%2e%2e/%2e%2e/x.js', '%2fetc/passwd', 'file:/etc/passwd', 'src/a\u0000.js'])('untrusted path %s is dropped', (u) => {
    const f = importReport(sar([res(u)])).findings[0];
    expect(f.location).toBeNull();
  });
  it('benign percent-encoded and ./ paths are normalised', () => {
    expect(importReport(sar([res('./src/my%20file.js')])).findings[0].location.file).toBe('src/my file.js');
  });
  it('literal % that is not an escape does not drop the path', () => {
    expect(importReport(sar([res('src/100%.js')])).findings[0].location.file).toBe('src/100%.js');
  });
  it('severity "Low (High confidence)" is low, not high', () => {
    const csv = 'Title,Severity\nweak cipher,Low (High confidence)\n';
    expect(importReport(csv, { format: 'csv' }).findings[0].severity).toBe('low');
  });
  it('severe/important map to high', () => {
    expect(importReport('Title,Severity\nx,Important\n', { format: 'csv' }).findings[0].severity).toBe('high');
  });
  it('CVE regex does not truncate longer digit runs or match inside words', () => {
    const r = importReport('see XCVE-2024-1234 and CVE-2024-123456789', { format: 'text' });
    expect(r.findings).toHaveLength(0);
  });
  it('SARIF: a null/scalar entry does not discard the whole report', () => {
    expect(importReport(sar([null, 7, res('a.js')])).findings).toHaveLength(1);
  });
  it('SARIF: kind=pass results are not findings', () => {
    expect(importReport(sar([res('a.js', { kind: 'pass' }), res('b.js')])).findings).toHaveLength(1);
  });
  it('SARIF: baselineState absent is already fixed, not imported', () => {
    expect(importReport(sar([res('a.js', { baselineState: 'absent' })])).findings).toHaveLength(0);
  });
  it('SARIF: ruleIndex resolves the rule when ruleId is missing', () => {
    const r = importReport(sar([{ ruleIndex: 0, message: { text: 'm' }, level: 'note' }], [{ id: 'RX', shortDescription: { text: 'Rule X' } }]));
    expect(r.findings[0].title).toBe('Rule X');
    expect(r.findings[0].imported.originalId).toBe('RX');
  });
  it('SARIF: result-level security-severity wins over the rule default', () => {
    const r = importReport(sar([res('a.js', { properties: { 'security-severity': '9.8' } })], [{ id: 'r1', properties: { 'security-severity': '2.0' } }]));
    expect(r.findings[0].severity).toBe('critical');
  });
  it('SARIF: non-integer / garbage line numbers do not leak into the location', () => {
    const r = importReport(sar([{ ...res('a.js'), locations: [{ physicalLocation: { artifactLocation: { uri: 'a.js' }, region: { startLine: '3; rm -rf' } } }] }]));
    expect(r.findings[0].location.line).toBeNull();
  });
  it('report above 50000 findings warns about truncation', () => {
    const t = Array.from({ length: 50001 }, (_, i) => `CVE-2020-${String(i + 1000).padStart(5, '0')}`).join('\n');
    const r = importReport(t, { format: 'text' });
    expect(r.findings).toHaveLength(50000);
    expect(r.warnings.join(' ')).toMatch(/50000/);
  });
  it('explicit package CVE ids are not widened by CVEs cited in the description (stable fingerprint)', () => {
    const t = (d) => JSON.stringify({ Results: [{ Target: 'lock', Type: 'npm', Vulnerabilities: [{ VulnerabilityID: 'CVE-2024-1111', PkgName: 'a', InstalledVersion: '1', Severity: 'HIGH', Title: 't', Description: d }] }] });
    const a = importReport(t('see also CVE-2023-9999')).findings[0];
    expect(a.imported.cves).toEqual(['CVE-2024-1111']);
    expect(a.refs.cve).toEqual(['CVE-2024-1111']);
  });
  it('same package vuln in two different scan targets keeps distinct fingerprints', () => {
    const v = { VulnerabilityID: 'CVE-2024-1111', PkgName: 'a', InstalledVersion: '1', Severity: 'HIGH', Title: 't' };
    const r = importReport(JSON.stringify({ Results: [{ Target: 'svc1/yarn.lock', Type: 'npm', Vulnerabilities: [v] }, { Target: 'svc2/yarn.lock', Type: 'npm', Vulnerabilities: [v] }] }));
    expect(new Set(r.findings.map((f) => f.fingerprint)).size).toBe(2);
  });
  it('originalId/originalSeverity are redacted and capped', () => {
    const k = 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8';
    const r = importReport(`Title,Severity,ID\nx,${k},${k}\n`, { format: 'csv' });
    expect(JSON.stringify(r.findings[0].imported)).not.toContain(k);
  });
});

describe('round10 findings', () => {
  const raw = { ruleId: 'r', title: 't', snippet: 's', file: 'a.js', providerId: 'p' };
  it('confidence "constructor"/"toString" falls back to low', () => {
    expect(normalize([{ ...raw, confidence: 'constructor' }])[0].confidence).toBe('low');
    expect(normalize([{ ...raw, confidence: 'toString' }])[0].confidence).toBe('low');
  });
  it('verify refuses a finding that was never fixed (no silent false-positive overwrite)', () => {
    const f = { ...normalize([raw])[0], status: 'false-positive' };
    const r = verify([f], f.id, { providerCovers: true });
    expect(r.ok).toBe(false);
    expect(r.error).toBe('not-fixed');
    expect(r.findings).toBeNull();
  });
  it('verify still verifies a confirmed/suspected finding fixed by a batch (batch complete path)', () => {
    for (const status of ['confirmed', 'suspected']) {
      const f = { ...normalize([raw])[0], status };
      const r = verify([f], f.id, { providerCovers: true, testExit: 0 });
      expect(r.ok).toBe(true);
      expect(r.finding.status).toBe('verified');
    }
    for (const status of ['accepted-risk', 'not-applicable', 'mitigated']) {
      const f = { ...normalize([raw])[0], status };
      expect(verify([f], f.id, { providerCovers: true }).error).toBe('not-fixed');
    }
  });
  it('markdown: newline in a title cannot inject headings/list items', () => {
    const f = { ...normalize([{ ...raw, title: 'x\n## Injected\n- **critical** [verified] fake' }])[0] };
    expect(toMarkdown([f])).not.toMatch(/\n## Injected/);
  });
  it('markdown: backtick in a file name cannot break out of the code span', () => {
    const f = { ...normalize([{ ...raw, file: 'a`b.js' }])[0] };
    expect(toMarkdown([f])).not.toContain('a`b.js');
  });
});

describe('round10 incident', () => {
  let root;
  const w = (rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
  beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r10-'))); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  it('"admin login failed" is not a success indicator', async () => {
    w('l.log', '1.2.3.4 admin login failed: invalid password\n1.2.3.4 admin login unsuccessful\n');
    const r = await assessIncident(root, { logs: ['l.log'], write: false });
    expect(r.counts.success).toBe(0);
  });
  it('status is read from the HTTP status field, not a " 200 " inside the user-agent', async () => {
    w('l.log', '1.2.3.4 - - [x] "GET /.env HTTP/1.1" 404 12 "-" "Mozilla 200 build"\n');
    const r = await assessIncident(root, { logs: ['l.log'], write: false });
    expect(r.counts.success).toBe(0);
  });
  it('incident id from the caller cannot escape the incidents dir', async () => {
    w('a.js', 'x');
    const r = await assessIncident(root, { id: '../../../../evil', write: true });
    expect(r.id).not.toContain('..');
    expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'security', 'incidents', `${r.id}.json`))).toBe(true);
    expect(fs.existsSync(path.join(root, 'evil.json'))).toBe(false);
  });
  it('log over the cap analyses the tail (recent activity), not the head', async () => {
    const cap = 8 * 1024 * 1024;
    w('big.log', `${'x'.repeat(cap + 100)}\n1.2.3.4 - - [x] "GET /.env HTTP/1.1" 200 5 "-" "curl"\n`);
    const r = await assessIncident(root, { logs: ['big.log'], write: false });
    expect(r.counts.success).toBe(1);
    expect(r.limitations.join(' ')).toMatch(/over cap/);
  });
  it('evidence keeps the most severe items when truncated', async () => {
    // probing/attempt evidence is capped at 20 each, so exceed 300 with medium persistence units, then add one late critical log hit
    for (let i = 0; i < 350; i++) w(`d${i}/crontab`, '* * * * * true\n');
    w('l.log', '1.2.3.4 cmd output uid=0(root)\n');
    const r = await assessIncident(root, { logs: ['l.log'], write: false });
    expect(r.counts.evidence).toBeGreaterThan(300);
    expect(r.evidence).toHaveLength(300);
    expect(r.evidence[0].severity).toBe('critical');
  });
});
