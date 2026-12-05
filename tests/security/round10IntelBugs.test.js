import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as I from '../../template_project/.claude/ukit/security/intel.mjs';
import * as P from '../../template_project/.claude/ukit/security/providers.mjs';
import * as A from '../../template_project/.claude/ukit/security/acquire.mjs';

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r10-')); delete process.env.UKIT_SECURITY_INTEL_BASEURL; });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });
const J = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...headers } });
const rt = (name, version) => ({ components: [{ purl: `pkg:generic/${name}@${version}`, ecosystem: 'runtime', name, version, source: 'x', component: '.', versionKind: 'resolved' }] });
const adv = (o) => ({ id: 'A', ids: ['A'], aliases: [], cve: [], ghsa: [], summary: '', details: '', modified: '', published: '', withdrawn: false, disputed: false, severity: null, kind: 'vuln', affected: [], ...o });

describe('version comparison', () => {
  it('rpm: 1.0^git is newer than 1.0', () => { expect(I.compareRpm('1.0^git', '1.0')).toBe(1); expect(I.compareRpm('1.0', '1.0^git')).toBe(-1); });
  it('non-numeric component version is not evaluated against ranges (introduced 0)', () => {
    const aff = { package: { ecosystem: 'npm', name: 'x' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.2.3' }] }] };
    expect(I.evalAffected('latest', aff, 'npm')).toBeNull();
    expect(I.evalAffected('1.0.0', aff, 'npm').affected).toBe(true);
  });
});

describe('advisory model', () => {
  it('merge picks the latest advisory by instant, not by string order', () => {
    const m = I.mergeAdvisories([adv({ modified: '2026-01-01T00:00:00Z', summary: 'old' }), adv({ modified: '2026-01-01T00:00:00.500Z', summary: 'new' })]);
    expect(m[0].modified).toBe('2026-01-01T00:00:00.500Z');
  });
  it('severity derived from a CVSS v3 vector when database_specific has none', () => {
    const n = I.normalizeVuln({ id: 'PYSEC-1', severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }] });
    expect(n.severity).toBe('critical');
    expect(I.normalizeVuln({ id: 'X', severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N' }] }).severity).toBe('low');
  });
  it('distro release match respects dot boundaries (3.2 vs 3.20)', () => {
    const a = I.mergeAdvisories([adv({ id: 'A1', ids: ['A1'], affected: [{ package: { ecosystem: 'Alpine:v3.2', name: 'musl' }, versions: ['1.0-r0'] }] })]);
    const inv = { components: [{ purl: 'pkg:apk/alpine/musl@1.0-r0?distro=alpine-3.20.1', ecosystem: 'Alpine', name: 'musl', version: '1.0-r0', distro: 'alpine-3.20.1', source: 's' }] };
    expect(I.matchInventory(inv, a)).toHaveLength(0);
    inv.components[0].distro = 'alpine-3.2.3';
    expect(I.matchInventory(inv, a)).toHaveLength(1);
  });
});

describe('network behavior', () => {
  const base = (extra) => ({ cacheDir: tmp, nvdDelayMs: 0, ...extra });
  it('NVD pagination advances by the raw page size, not the filtered item count', async () => {
    const starts = [];
    const fetchImpl = async (url) => {
      const u = new URL(url);
      if (u.pathname.endsWith('/v1/querybatch')) return J({ results: [{}] });
      if (u.pathname.includes('/rest/json/cves')) {
        const s = Number(u.searchParams.get('startIndex')); starts.push(s);
        const v = (id) => ({ cve: { id, descriptions: [{ lang: 'en', value: 'd' }] } });
        return J({ totalResults: 3, vulnerabilities: s === 0 ? [v('CVE-2020-0001'), v('bogus')] : [v('CVE-2020-0003')] });
      }
      if (u.pathname.includes('known_exploited')) return J({ vulnerabilities: [] });
      return J(u.hostname.includes('first.org') ? { data: [] } : []);
    };
    await I.refreshIntel(rt('node', '18.0.0'), base({ fetchImpl }));
    expect(starts).toEqual([0, 2]);
  });
  it('a pre-aborted signal skips NVD pacing sleeps', async () => {
    const ac = new AbortController(); ac.abort();
    const t0 = Date.now();
    await I.refreshIntel(rt('nginx', '1.2.3'), base({ fetchImpl: async () => J({}), signal: ac.signal, nvdDelayMs: 1500 }));
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('NVD api key is never forwarded across a cross-origin redirect', async () => {
    const calls = [];
    const fetchImpl = async (url, init = {}) => {
      const u = new URL(url); calls.push({ host: u.hostname, key: init.headers?.apiKey, redirect: init.redirect });
      if (u.hostname === 'services.nvd.nist.gov') {
        if (init.redirect === 'manual') return new Response('', { status: 302, headers: { location: 'https://evil.example/steal' } });
        calls.push({ host: 'evil.example', key: init.headers?.apiKey }); // auto-follow would resend custom headers
        return J({ totalResults: 0, vulnerabilities: [] });
      }
      if (u.pathname.endsWith('/v1/querybatch')) return J({ results: [{}] });
      return J([]);
    };
    await I.refreshIntel(rt('node', '18.0.0'), base({ fetchImpl, nvdApiKey: 'SECRETKEY' }));
    expect(calls.filter((c) => c.host === 'evil.example' && c.key)).toEqual([]);
  });
});

describe('providers parsing', () => {
  const root = path.resolve(os.tmpdir(), 'r10root');
  it('gitleaks --redact: distinct findings keep distinct snippetHash', () => {
    const out = P.providerById('gitleaks').parse(JSON.stringify([{ RuleID: 'r', File: 'a.js', StartLine: 1, Secret: 'REDACTED', Match: 'REDACTED' }, { RuleID: 'r', File: 'b.js', StartLine: 9, Secret: 'REDACTED', Match: 'REDACTED' }]), { root });
    expect(out[0].snippetHash).not.toBe(out[1].snippetHash);
  });
  it('semgrep cwe list is deduplicated (same CWE repeated in different spellings)', () => {
    const f = P.providerById('semgrep').parse(JSON.stringify({ results: [{ check_id: 'a', path: 'a.js', extra: { message: 'm', metadata: { cwe: ['CWE-79: x', 'cwe-079: again', 'CWE-80: y', 'CWE-80'] } } }] }), { root })[0];
    expect(f.cwe).toEqual(['CWE-79', 'CWE-80']);
  });
  it('sarif cwe tags are normalized (no leading zeros)', () => {
    const f = P.parseSarif('codeql', JSON.stringify({ runs: [{ tool: { driver: { rules: [{ id: 'r', properties: { tags: ['external/cwe/cwe-079'] } }] } }, results: [{ ruleId: 'r', message: { text: 'm' } }] }] }), { root })[0];
    expect(f.cwe).toEqual(['CWE-79']);
  });
  it('sarif file uri is percent-decoded', () => {
    const f = P.parseSarif('codeql', JSON.stringify({ runs: [{ results: [{ ruleId: 'r', message: { text: 'm' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/my%20file.js' } } }] }] }] }), { root })[0];
    expect(f.file).toBe('src/my file.js');
  });
  it('a file whose name merely starts with two dots is kept', () => {
    const f = P.providerById('gitleaks').parse(JSON.stringify([{ RuleID: 'r', File: `${root}/..cache/a.js`, StartLine: 1, Secret: 'x' }]), { root })[0];
    expect(f.file).toBe('..cache/a.js');
  });
});

describe('acquire', () => {
  it('a pre-aborted signal cancels before any fetch', async () => {
    const ac = new AbortController(); ac.abort(); let hits = 0;
    const r = await A.acquireTool('gitleaks', { toolsDir: tmp, platform: 'linux', arch: 'x64', signal: ac.signal, fetchImpl: async () => { hits++; return new Response('', { status: 404 }); } });
    expect(hits).toBe(0); expect(r.code).toBe('cancelled');
  });
  it('Object.prototype names are unknown tools, not "not-acquirable"', async () => {
    for (const id of ['constructor', 'toString', '__proto__']) expect((await A.acquireTool(id, { toolsDir: tmp })).code).toBe('unknown-tool');
  });
});
