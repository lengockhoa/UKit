import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { refreshIntel } from '../../template_project/.claude/ukit/security/intel.mjs';

let server; let base; let cacheDir; let hits; let behavior;
const j = (res, obj, code = 200, hdr = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...hdr }); res.end(JSON.stringify(obj)); };
const read = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });
const VULNS = {
  'GHSA-react-0001-aaaa': { id: 'GHSA-react-0001-aaaa', aliases: ['CVE-2099-0001'], modified: '2026-01-01T00:00:00Z', summary: 'RCE in server components (React2Shell-style)', affected: [{ package: { ecosystem: 'npm', name: 'rsc-pkg' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '19.0.0' }, { fixed: '19.0.1' }] }] }] },
  'GHSA-wdrw-0000-0000': { id: 'GHSA-wdrw-0000-0000', modified: '2026-01-01T00:00:00Z', withdrawn: '2026-02-01T00:00:00Z', summary: 'withdrawn', affected: [{ package: { ecosystem: 'npm', name: 'other' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }] }] }] },
  'GHSA-onlyghsa-0001': { id: 'GHSA-onlyghsa-0001', modified: '2026-01-01T00:00:00Z', summary: 'no cve', affected: [{ package: { ecosystem: 'npm', name: 'nocve' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '2.0.0' }] }] }] },
};
const PKG_VULNS = { 'pkg:npm/rsc-pkg@19.0.0': ['GHSA-react-0001-aaaa'], 'pkg:npm/other@1.0.0': ['GHSA-wdrw-0000-0000'], 'pkg:npm/nocve@1.0.0': ['GHSA-onlyghsa-0001'] };
const inv = (...purls) => ({ components: purls.map((p) => { const m = /pkg:npm\/(.+)@(.+)$/.exec(p); return { purl: p, name: m[1], version: m[2], ecosystem: 'npm', versionKind: 'resolved', scope: 'prod', direct: true, component: '.', source: 'package-lock.json' }; }) });
const opts = (o = {}) => ({ cacheDir, backoffMs: 0, nvdDelayMs: 0, ...o });
// NVD CVE API stub: answers virtualMatchString by exact version like the real service (shapes copied from live NVD records)
const cpeRange = (criteria, from, to) => ({ vulnerable: true, criteria, versionStartIncluding: from, versionEndExcluding: to });
const NVD = [
  { hit: (q) => /^cpe:2\.3:a:php:php:8\.(1\.(\d|1\d|2[0-8])|2\.(\d|1\d)|3\.[0-7])$/.test(q), cve: { id: 'CVE-2024-4577', vulnStatus: 'Analyzed', published: '2024-06-09T20:15:11.683', lastModified: '2025-01-01T00:00:00.000', descriptions: [{ lang: 'en', value: 'PHP-CGI argument injection (Best-Fit) on Windows code pages' }], metrics: { cvssMetricV31: [{ cvssData: { baseSeverity: 'CRITICAL' } }] }, configurations: [{ operator: 'AND', nodes: [{ operator: 'OR', cpeMatch: [cpeRange('cpe:2.3:a:php:php:*:*:*:*:*:*:*:*', '8.1.0', '8.1.29'), cpeRange('cpe:2.3:a:php:php:*:*:*:*:*:*:*:*', '8.2.0', '8.2.20'), cpeRange('cpe:2.3:a:php:php:*:*:*:*:*:*:*:*', '8.3.0', '8.3.8')] }, { operator: 'OR', cpeMatch: [{ vulnerable: false, criteria: 'cpe:2.3:o:microsoft:windows:-:*:*:*:*:*:*:*' }] }] }] } },
  { hit: (q) => q === 'cpe:2.3:a:nodejs:node.js:20.11.1', cve: { id: 'CVE-2099-7001', vulnStatus: 'Analyzed', descriptions: [{ lang: 'en', value: 'node http issue' }], metrics: { cvssMetricV31: [{ cvssData: { baseSeverity: 'HIGH' } }] }, configurations: [{ nodes: [{ operator: 'OR', cpeMatch: [cpeRange('cpe:2.3:a:nodejs:node.js:*:*:*:*:-:*:*:*', '20.0.0', '20.19.5')] }] }] } },
];
const rt = (name, version) => ({ purl: `pkg:generic/${name}@${version}`, name, version, ecosystem: 'runtime', versionKind: 'declared', scope: 'build', direct: true, component: '.', source: 'composer.json' });

beforeEach(async () => {
  hits = {}; behavior = {};
  cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-intel-'));
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); const key = u.pathname; hits[key] = (hits[key] ?? 0) + 1;
    if (behavior.fail) return j(res, {}, 500);
    if (behavior.rateLimit && !behavior.limited) { behavior.limited = true; return j(res, {}, 429, { 'retry-after': '0' }); }
    if (key === '/osv/v1/querybatch') { const q = JSON.parse(await read(req)); return j(res, { results: behavior.empty ? [] : q.queries.map((x) => ({ vulns: (PKG_VULNS[x.package.purl] ?? []).map((id) => ({ id, modified: VULNS[id].modified })) })) }); }
    if (key.startsWith('/osv/v1/vulns/')) { const id = decodeURIComponent(key.split('/').pop()); const v = behavior.vulns?.[id] ?? VULNS[id]; return v ? j(res, v) : j(res, {}, 404); }
    if (key === '/kev.json') return j(res, { vulnerabilities: [{ cveID: 'CVE-2099-0001', dateAdded: '2026-01-05' }, { cveID: 'CVE-2024-4577', dateAdded: '2024-06-12' }] });
    if (key === '/epss') return j(res, { data: [{ cve: 'CVE-2099-0001', epss: '0.91', percentile: '0.99', date: '2026-01-06' }] });
    if (key === '/eol/php.json') return j(res, [{ cycle: '8.3', eol: '2027-12-31' }]);
    if (key === '/eol/nodejs.json') return j(res, [{ cycle: '14', eol: '2023-04-30' }, { cycle: '22', eol: '2027-04-30' }]);
    if (key === '/nvd') { if (behavior.nvdFail) return j(res, {}, 503); const cpe = u.searchParams.get('virtualMatchString'); const list = NVD.filter((x) => x.hit(cpe)).map((x) => ({ cve: x.cve })); return j(res, { totalResults: list.length, vulnerabilities: list }); }
    return j(res, {}, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`; process.env.UKIT_SECURITY_INTEL_BASEURL = base;
});
afterEach(async () => { delete process.env.UKIT_SECURITY_INTEL_BASEURL; await new Promise((r) => server.close(r)); fs.rmSync(cacheDir, { recursive: true, force: true }); });

describe('refreshIntel over local server', () => {
  it('fetches, matches, enriches with KEV and EPSS, snapshot complete', async () => {
    const s = await refreshIntel(inv('pkg:npm/rsc-pkg@19.0.0'), opts());
    expect(s.complete).toBe(true); expect(s.stale).toBe(false);
    expect(s.sources.map((x) => x.name)).toEqual(expect.arrayContaining(['osv', 'cisa-kev', 'first-epss']));
    expect(s.matches).toHaveLength(1);
    expect(s.matches[0]).toMatchObject({ ghsa: ['GHSA-react-0001-aaaa'], cve: ['CVE-2099-0001'], kev: true, smallestFixedVersion: '19.0.1' });
    expect(s.matches[0].epss).toMatchObject({ score: 0.91, percentile: 0.99 });
  });
  it('advisory without CVE and withdrawn advisory', async () => {
    const s = await refreshIntel(inv('pkg:npm/nocve@1.0.0', 'pkg:npm/other@1.0.0'), opts());
    const by = Object.fromEntries(s.matches.map((m) => [m.package.name, m]));
    expect(by.nocve).toMatchObject({ cve: [], ghsa: ['GHSA-onlyghsa-0001'], kev: null, epss: null }); expect(by.other.withdrawn).toBe(true);
  });
  it('second run within maxAge uses cache (no new requests); force refetches', async () => {
    const i = inv('pkg:npm/rsc-pkg@19.0.0'); await refreshIntel(i, opts()); const n = hits['/osv/v1/querybatch'];
    await refreshIntel(i, opts()); expect(hits['/osv/v1/querybatch']).toBe(n);
    await refreshIntel(i, opts({ force: true })); expect(hits['/osv/v1/querybatch']).toBe(n + 1);
  });
  it('modified advisory invalidates cached copy and is reported in changed[]', async () => {
    const i = inv('pkg:npm/rsc-pkg@19.0.0'); const t0 = Date.now(); await refreshIntel(i, opts({ now: t0 }));
    behavior.vulns = { 'GHSA-react-0001-aaaa': { ...VULNS['GHSA-react-0001-aaaa'], modified: '2026-05-01T00:00:00Z', affected: [{ package: { ecosystem: 'npm', name: 'rsc-pkg' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '19.0.0' }, { fixed: '19.0.7' }] }] }] } };
    const s = await refreshIntel(i, opts({ now: t0 + 48 * 3600e3 }));
    expect(s.changed).toContain('GHSA-react-0001-aaaa'); expect(s.matches[0]).toMatchObject({ advisoryModified: '2026-05-01T00:00:00Z', smallestFixedVersion: '19.0.7' });
  });
  it('failed retrieval is incomplete, never safe', async () => {
    behavior.fail = true; const s = await refreshIntel(inv('pkg:npm/rsc-pkg@19.0.0'), opts());
    expect(s.complete).toBe(false); expect(s.matches).toEqual([]); expect(s.sources.find((x) => x.name === 'osv')).toMatchObject({ ok: false });
  });
  it('empty/short response is incomplete', async () => {
    behavior.empty = true; const s = await refreshIntel(inv('pkg:npm/rsc-pkg@19.0.0'), opts());
    expect(s.complete).toBe(false);
  });
  it('stale cache served when network fails -> stale and incomplete', async () => {
    const i = inv('pkg:npm/rsc-pkg@19.0.0'); const t0 = Date.now(); await refreshIntel(i, opts({ now: t0 }));
    behavior.fail = true; const s = await refreshIntel(i, opts({ now: t0 + 48 * 3600e3 }));
    expect(s.stale).toBe(true); expect(s.complete).toBe(false); expect(s.matches).toHaveLength(1);
  });
  it('network off: no requests; cached data still usable, empty cache incomplete', async () => {
    const i = inv('pkg:npm/rsc-pkg@19.0.0'); const empty = await refreshIntel(i, opts({ network: 'off' }));
    expect(empty.complete).toBe(false); expect(Object.keys(hits)).toHaveLength(0);
    await refreshIntel(i, opts()); const warm = await refreshIntel(i, opts({ network: 'off' }));
    expect(warm.matches).toHaveLength(1); expect(warm.complete).toBe(true);
  });
  it('429 with Retry-After is retried', async () => {
    behavior.rateLimit = true; const s = await refreshIntel(inv('pkg:npm/rsc-pkg@19.0.0'), opts());
    expect(s.complete).toBe(true); expect(s.matches).toHaveLength(1);
  });
  it('unsupported runtime (EOL) and Node runtime CVE via the generic NVD CPE match', async () => {
    const i = { components: [
      { purl: 'pkg:generic/node@14.21.3', name: 'node', version: '14.21.3', ecosystem: 'runtime', versionKind: 'declared', scope: 'build', direct: true, component: '.', source: '.nvmrc' },
      { purl: 'pkg:generic/node@20.11.1', name: 'node', version: '20.11.1', ecosystem: 'runtime', versionKind: 'declared', scope: 'build', direct: true, component: 'svc', source: 'svc/.nvmrc' }] };
    const s = await refreshIntel(i, opts());
    expect(s.matches.find((m) => m.category === 'SUP-EOL' && m.package.version === '14.21.3')).toBeTruthy();
    expect(s.matches.find((m) => m.package.version === '20.11.1')).toMatchObject({ cve: ['CVE-2099-7001'], severity: 'high', smallestFixedVersion: '20.19.5' });
  });
  it('PHP2Shell-class runtime CVE comes out of the plain CVE check: 8.3.7 hit (KEV-enriched), 8.3.8 clean', async () => {
    const s = await refreshIntel({ components: [rt('php', '8.3.7'), rt('php', '8.3.8')] }, opts());
    expect(s.complete).toBe(true);
    const m = s.matches.filter((x) => x.cve.includes('CVE-2024-4577'));
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ package: { version: '8.3.7' }, severity: 'critical', kev: true, category: 'SUP-KEV', smallestFixedVersion: '8.3.8', advisoryKind: 'vuln' });
    expect(m[0].title).toMatch(/only with: microsoft windows/);
    expect(s.advisories.some((a) => /PATCH-BEHIND|NODEJS-SECURITY/.test(a.id))).toBe(false);
  });
  it('runtime CVE lookup failure is incomplete, never a clean runtime', async () => {
    behavior.nvdFail = true; const s = await refreshIntel({ components: [rt('php', '8.3.7')] }, opts());
    expect(s.complete).toBe(false); expect(s.sources.find((x) => x.name === 'nvd')).toMatchObject({ ok: false });
  });
  it('ignores non-loopback base URL override and writes cache atomically (no tmp files)', async () => {
    await refreshIntel(inv('pkg:npm/rsc-pkg@19.0.0'), opts());
    const all = fs.readdirSync(cacheDir, { recursive: true }); expect(all.some((f) => String(f).endsWith('.tmp'))).toBe(false); expect(all.length).toBeGreaterThan(0);
    process.env.UKIT_SECURITY_INTEL_BASEURL = 'http://example.com'; let called = false;
    const s = await refreshIntel(inv('pkg:npm/zzz@1.0.0'), opts({ fetchImpl: async (u) => { called = String(u).startsWith('https://api.osv.dev'); throw new Error('offline'); } }));
    expect(called).toBe(true); expect(s.complete).toBe(false);
  });
});
