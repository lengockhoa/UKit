import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { importReport } from '../../template_project/.claude/ukit/security/import.mjs';
import { toMarkdown } from '../../template_project/.claude/ukit/security/findings.mjs';
import { refreshIntel } from '../../template_project/.claude/ukit/security/intel.mjs';

const sar = (results, rules = []) => JSON.stringify({ version: '2.1.0', runs: [{ tool: { driver: { name: 'x', rules } }, results }] });

describe('round10 sol fixes 2: SARIF rules', () => {
  it('ruleIndex addresses the ORIGINAL rules array (null slot before the rule)', () => {
    const rules = [null, { id: 'real', shortDescription: { text: 'Real rule title' } }];
    const f = importReport(sar([{ ruleIndex: 1, level: 'error', message: { text: 'm' } }], rules)).findings[0];
    expect(f.title).toBe('Real rule title');
  });
  it('non-string tag next to a valid CWE tag keeps the CWE', () => {
    const rules = [{ id: 'r', properties: { tags: [{ x: 1 }, null, 7, 'external/cwe/cwe-79'] } }];
    const f = importReport(sar([{ ruleId: 'r', level: 'error', message: { text: 'm' } }], rules)).findings[0];
    expect(f.refs.cwe).toEqual(['CWE-79']);
  });
});

describe('round10 sol fixes 2: percent decoding only for URI fields', () => {
  it('gitleaks File keeps a literal %20 name', () => {
    const g = JSON.stringify([{ RuleID: 'k', Description: 'd', File: 'src/a%20b.js', StartLine: 1, Match: 'x', Secret: 'y' }]);
    expect(importReport(g, { format: 'gitleaks' }).findings[0].location.file).toBe('src/a%20b.js');
  });
  it('SARIF uri decodes %20', () => {
    const r = { ruleId: 'r', level: 'error', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/a%20b.js' } } }] };
    expect(importReport(sar([r])).findings[0].location.file).toBe('src/a b.js');
  });
  it('SARIF %2e%2e is still rejected', () => {
    const r = { ruleId: 'r', level: 'error', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri: '%2e%2e/x.js' } } }] };
    expect(importReport(sar([r])).findings[0].location).toBeNull();
  });
  it('gitleaks literal %2e%2e is just a name, not traversal', () => {
    const g = JSON.stringify([{ RuleID: 'k', Description: 'd', File: '%2e%2e/x.js', StartLine: 1, Match: 'x', Secret: 'y' }]);
    expect(importReport(g, { format: 'gitleaks' }).findings[0].location.file).toBe('%2e%2e/x.js');
  });
});

describe('round10 sol fixes 2: markdown code spans', () => {
  const base = { severity: 'high', status: 'confirmed', id: 'F1', title: 't', checkId: 'X', fingerprint: 'f' };
  it('backtick in package name cannot break out of the span', () => {
    const md = toMarkdown([{ ...base, package: { name: 'ev`il', version: '1.0.0' } }]);
    expect(md).toContain("`ev'il@1.0.0`");
  });
  it('backtick in package version cannot break out of the span', () => {
    const md = toMarkdown([{ ...base, package: { name: 'p', version: '1`x' } }]);
    expect(md).toContain("`p@1'x`");
  });
});

describe('round10 sol fixes 2: NVD pacing abort', () => {
  let tmp;
  beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r10s-')); });
  afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
  it('abort during pacing sleep returns promptly with no further NVD fetch', async () => {
    const ac = new AbortController(); const urls = [];
    const J = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json' } });
    const fetchImpl = async (url) => {
      urls.push(String(url));
      if (/nvd/.test(String(url))) return J({ totalResults: 0, vulnerabilities: [] });
      return J({ results: [] });
    };
    process.env.UKIT_SECURITY_INTEL_BASEURL = 'http://127.0.0.1:1';
    const inv = { components: ['node', 'python'].map((n) => ({ purl: `pkg:generic/${n}@1.2.3`, ecosystem: 'runtime', name: n, version: '1.2.3', source: 'x', component: '.', versionKind: 'resolved' })) };
    const t0 = Date.now();
    const p = refreshIntel(inv, { cacheDir: tmp, fetchImpl, signal: ac.signal, nvdDelayMs: 20000, nvdApiKey: undefined });
    const waitFirst = async () => { for (let i = 0; i < 200 && !urls.some((u) => /virtualMatchString/.test(u)); i++) await new Promise((r) => setTimeout(r, 10)); };
    await waitFirst(); const before = urls.filter((u) => /virtualMatchString/.test(u)).length;
    ac.abort();
    await p;
    delete process.env.UKIT_SECURITY_INTEL_BASEURL;
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(urls.filter((u) => /virtualMatchString/.test(u)).length).toBe(before);
  });
});
