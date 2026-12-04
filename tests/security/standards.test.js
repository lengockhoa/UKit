import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { STANDARDS, REGISTRY, REGISTRY_VERSION, ASVS_LEVEL_DEFAULT, planCoverage } from '../../template_project/.claude/ukit/security/registry.mjs';
import { PROVIDERS, providerById, selectProviders, semgrepConfig, clean } from '../../template_project/.claude/ukit/security/providers.mjs';

const root = path.resolve('/tmp/proj');
const all = PROVIDERS.filter((p) => !p.builtin).map((p) => p.id);
const disc = { components: [{ kind: 'node', path: '.', lockfiles: ['package-lock.json'], manifests: ['package.json'] }], signals: ['code', 'deps', 'k8s', 'ai', 'docker'], languages: { py: 2 }, api: { openapi: ['openapi.json'] } };
const ctx = (x = {}) => ({ root, warn() {}, ...x });
const sel = (o = {}) => selectProviders({ discovery: disc, plan: null, depth: 'scan', available: all, allowNetwork: true, ...o });
const ids = (r) => r.selected.map((s) => s.id);

describe('registry standards', () => {
  it('lists the enterprise standards and version', () => {
    expect(REGISTRY_VERSION).toBe('2026.12.2');
    for (const k of ['ssdf', 'slsa', 'masvs', 'cyclonedx', 'spdx', 'cis', 'cvss', 'kev', 'vendor']) expect(STANDARDS[k]).toBeTruthy();
    expect(STANDARDS.ssdf).toMatch(/800-218/);
  });
  it('every check has evidence, verify and a level', () => {
    for (const c of REGISTRY) { expect(c.evidence, c.id).toBeTruthy(); expect(c.verify.length, c.id).toBeGreaterThan(0); expect([1, 2, 3]).toContain(c.level); }
  });
  it('new check ids exist', () => {
    for (const id of ['INJ-RCE', 'API-FILE-INCLUSION', 'API-RESOURCE-EXHAUSTION', 'API-RACE', 'DAT-AUDIT-LOG', 'SUP-RUNTIME-NATIVE', 'SUP-OS-PKG', 'SUP-TLS', 'AI-RAG-LEAK', 'SUP-SBOM-PROVENANCE', 'MOB-STORAGE', 'MOB-NETWORK']) expect(REGISTRY.some((c) => c.id === id), id).toBe(true);
    expect(REGISTRY.find((c) => c.id === 'SUP-OS-PKG').limitations).toMatch(/backport/);
  });
  it('level-3 checks are not-applicable at L2 and applicable at L3', () => {
    expect(ASVS_LEVEL_DEFAULT).toBe(2);
    const sig = ['code', 'http-server', 'web', 'deps', 'ci', 'ai', 'vector-db'];
    const l3 = REGISTRY.filter((c) => c.level === 3).map((c) => c.id); expect(l3.length).toBeGreaterThan(0);
    const at = (lvl) => Object.fromEntries(planCoverage({ signals: sig, asvsLevel: lvl }).map((p) => [p.id, p]));
    const d = at(); const h = at(3);
    for (const id of l3) { expect(d[id].status).toBe('not-applicable'); expect(d[id].reason).toMatch(/level/); expect(h[id].status).not.toBe('not-applicable'); }
  });
  it('mobile checks stay not-applicable without a mobile signal', () => {
    const p = Object.fromEntries(planCoverage({ signals: ['code'] }).map((x) => [x.id, x]));
    expect(p['MOB-STORAGE'].status).toBe('not-applicable');
    expect(planCoverage({ signals: ['mobile'] }).find((x) => x.id === 'MOB-STORAGE').status).not.toBe('not-applicable');
  });
});

describe('adapter selection', () => {
  it('grype skipped when osv-scanner covers deps, selected when deep', () => {
    expect(ids(sel())).not.toContain('grype');
    expect(sel().skipped.find((s) => s.id === 'grype')).toBeTruthy();
    expect(ids(sel({ depth: 'deep' }))).toContain('grype');
  });
  it('grype runs when osv is not installed', () => {
    expect(ids(sel({ available: ['grype', 'syft'] }))).toEqual(expect.arrayContaining(['grype', 'syft']));
  });
  it('never selected without authorization: lynis/openscap/garak/pyrit/schemathesis', () => {
    const r = sel({ depth: 'deep' });
    for (const id of ['lynis', 'openscap', 'garak', 'pyrit', 'schemathesis']) expect(ids(r), id).not.toContain(id);
    expect(ids(sel({ depth: 'deep', hostAuthorized: true }))).toEqual(expect.arrayContaining(['lynis', 'openscap']));
    expect(ids(sel({ target: 'http://localhost:3000' }))).toContain('schemathesis');
  });
  it('not installed -> not selected; host adapters declare host depth + authorization', () => {
    expect(ids(sel({ available: [] }))).not.toContain('bandit');
    for (const id of ['lynis', 'openscap']) expect(providerById(id)).toMatchObject({ defaultEnabled: false, depth: 'host', requiresAuthorization: true });
  });
  it('schemathesis/garak buildArgs require ctx.targetAuthorized === true', () => {
    for (const id of ['schemathesis', 'garak', 'pyrit']) expect(() => providerById(id).buildArgs(ctx({ target: 'http://x', discovery: disc }))).toThrow('unauthorized-target');
    const a = providerById('schemathesis').buildArgs(ctx({ target: 'http://x', targetAuthorized: true, discovery: disc })).args;
    expect(a).toEqual(expect.arrayContaining(['--checks', 'not_a_server_error', 'GET']));
  });
});

describe('untrusted config and output', () => {
  it('semgrep rejects remote and escaping configs', () => {
    expect(() => semgrepConfig(ctx({ semgrepConfig: 'https://evil.example/r.yml' }))).toThrow();
    expect(() => semgrepConfig(ctx({ semgrepConfig: '../../etc/rules.yml' }))).toThrow();
    expect(() => semgrepConfig(ctx({ semgrepConfig: 'p/default' }))).toThrow();
    expect(semgrepConfig(ctx({ semgrepConfig: 'p/default', allowNetwork: true }))).toBe('p/default');
    expect(semgrepConfig(ctx())).toBe('.semgrep.yml');
  });
  it('caps 10k findings, drops escaping paths, strips ANSI', () => {
    const results = Array.from({ length: 10000 }, (_, i) => ({ test_id: 'B602', issue_text: `\u001b[31mbad${i}\u001b[0m`, issue_severity: 'HIGH', issue_confidence: 'HIGH', filename: i === 0 ? '../../etc/passwd' : 'a.py', line_number: 1 }));
    const f = providerById('bandit').parse(JSON.stringify({ results }), ctx());
    expect(f.length).toBe(5000);
    expect(f[0].file).toBeUndefined();
    expect(f[1].file).toBe('a.py');
    expect(JSON.stringify(f)).not.toMatch(/\u001b/);
    expect(clean('\u001b[1mx\u001b[0m')).toBe('x');
  });
});

describe('new adapter parsers', () => {
  it('grype + syft', () => {
    const f = providerById('grype').parse(JSON.stringify({ matches: [{ vulnerability: { id: 'GHSA-aaaa-bbbb-cccc', severity: 'High', fix: { versions: ['1.2.4'] } }, relatedVulnerabilities: [{ id: 'CVE-2024-0001' }], artifact: { name: 'lodash', version: '1.2.3', type: 'npm' } }] }), ctx());
    expect(f[0]).toMatchObject({ category: 'SUP-VULN-DEPS', severity: 'high', cve: ['CVE-2024-0001'], package: { name: 'lodash', fixedIn: ['1.2.4'] } });
    expect(providerById('syft').parse('{"bomFormat":"CycloneDX"}', ctx())).toEqual([]);
    expect(providerById('syft').caps).toEqual(['inventory']);
  });
  it('bandit maps to registry categories; checkov; kubescape', () => {
    expect(providerById('bandit').parse(JSON.stringify({ results: [{ test_id: 'B608', issue_text: 'sql', issue_severity: 'MEDIUM', issue_confidence: 'HIGH', filename: path.join(root, 'x.py'), line_number: 3, issue_cwe: { id: 89 } }] }), ctx())[0]).toMatchObject({ category: 'INJ-SQL', file: 'x.py', cwe: ['CWE-89'] });
    expect(providerById('checkov').parse(JSON.stringify({ check_type: 'dockerfile', results: { failed_checks: [{ check_id: 'CKV_DOCKER_2', check_name: 'HEALTHCHECK', file_path: '/Dockerfile', file_line_range: [1, 2] }] } }), ctx())[0]).toMatchObject({ category: 'SUP-DOCKERFILE', ruleId: 'CKV_DOCKER_2' });
    expect(providerById('kubescape').parse(JSON.stringify({ summaryDetails: { controls: { 'C-0057': { scoreFactor: 8 } } }, results: [{ resourceID: 'dep/x', controls: [{ controlID: 'C-0057', name: 'Privileged', status: { status: 'failed' } }, { controlID: 'C-1', status: { status: 'passed' } }] }] }), ctx()).map((x) => x.severity)).toEqual(['high']);
  });
  it('schemathesis, lynis, openscap, garak', () => {
    expect(providerById('schemathesis').parse(JSON.stringify({ failures: [{ method: 'GET', path: '/u', message: '500' }] }), ctx())[0].category).toBe('API-ERRORS');
    expect(providerById('lynis').parse('warning[]=SSH-7440|Weak sshd|\nsuggestion[]=X|Y|\n', ctx()).map((x) => x.severity)).toEqual(['medium', 'low']);
    expect(providerById('openscap').parse('<rule-result idref="r1" severity="high"><result>fail</result></rule-result><rule-result idref="r2"><result>pass</result></rule-result>', ctx())).toHaveLength(1);
    expect(providerById('garak').parse('{"probe":"promptinject","achieved":true,"detector":"d"}\nnot json\n{"probe":"x","achieved":false}', ctx())).toHaveLength(1);
    expect(providerById('pyrit').parse('', ctx())).toEqual([]);
  });
});
