// @test-size medium
// b30 lane vi — UVE:435 (docs/release/v5-trace/UVE.json, textSha 8cd9ba91bbe53358):
//   "Preserve established security checks and live vulnerability intelligence requirements where applicable."
// The established security checks are pinned by tests/trace/b29/c3-release-gate.test.js
// ([C3-guard-security-435]); this file proves the LIVE vulnerability-intelligence clause through the
// real shipped surface template_project/.claude/ukit/security/intel.mjs — the module the /ukit:security
// flow (template_project/.claude/ukit/security/security.mjs, driven by the discover-security skill and
// .claude/commands/ukit/security.md) imports and runs. No fabricated scan submissions: advisories come
// only from the loopback fixture feed the surface itself sanctions (endpoints() accepts
// UKIT_SECURITY_INTEL_BASEURL on http loopback only), and every offline/failed retrieval fails closed —
// the snapshot is never presented as a safe pass. Cases: 5.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { refreshIntel, lookupNamed } from '../../../template_project/.claude/ukit/security/intel.mjs';
import { buildInventory } from '../../../template_project/.claude/ukit/security/inventory.mjs';
import { main } from '../../../template_project/.claude/ukit/security/security.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const SECURITY = path.join(REPO, 'template_project/.claude/ukit/security/security.mjs');
const SKILL = path.join(REPO, 'template_project/.claude/skills/discover-security/SKILL.md');
const CMD_DOC = path.join(REPO, 'template_project/.claude/commands/ukit/security.md');

// One OSV advisory (unknown to any real feed) served on loopback; the fixture feed is the only
// source of advisories — the surface under test fabricates nothing on its own.
const ADV = {
  id: 'GHSA-rsc0-0001-aaaa', aliases: ['CVE-2099-0001'], modified: '2026-01-01T00:00:00Z',
  summary: 'RCE in rsc-pkg', database_specific: { severity: 'medium' },
  affected: [{ package: { ecosystem: 'npm', name: 'rsc-pkg' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '19.0.1' }] }] }],
};
const RUNTIME_NODE = { purl: 'pkg:generic/nodejs@22.0.0', name: 'nodejs', version: '22.0.0', versionKind: 'declared', ecosystem: 'runtime', scope: 'build', direct: true, component: '.', source: 'fixture' };

let st; let server; let base; const bases = [];
beforeEach(async () => {
  st = { fail: false, published: false, kev: [], epss: [], eol: {} };
  const j = (res, o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  server = http.createServer((req, res) => {
    if (st.fail) return j(res, {}, 500);
    const u = new URL(req.url, 'http://x'); const body = [];
    req.on('data', (c) => body.push(c));
    req.on('end', () => {
      if (u.pathname === '/osv/v1/querybatch') {
        const q = JSON.parse(Buffer.concat(body).toString() || '{"queries":[]}');
        return j(res, { results: q.queries.map((x) => ({ vulns: st.published && x.package.purl === 'pkg:npm/rsc-pkg@19.0.0' ? [{ id: ADV.id, modified: ADV.modified }] : [] })) });
      }
      if (u.pathname.startsWith('/osv/v1/vulns/')) return decodeURIComponent(u.pathname.split('/').pop()) === ADV.id ? j(res, ADV) : j(res, {}, 404);
      if (u.pathname === '/kev.json') return j(res, { vulnerabilities: st.kev });
      if (u.pathname === '/epss') return j(res, { data: st.epss });
      if (u.pathname.startsWith('/eol/')) return j(res, st.eol[decodeURIComponent(u.pathname.split('/').pop()).replace(/\.json$/, '')] ?? []);
      if (u.pathname === '/nvd') return j(res, { totalResults: 0, vulnerabilities: [] });
      return j(res, {}, 404);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.UKIT_SECURITY_INTEL_BASEURL = `http://127.0.0.1:${server.address().port}`;
});
afterEach(async () => {
  delete process.env.UKIT_SECURITY_INTEL_BASEURL;
  await new Promise((r) => server.close(r));
  for (const b of bases) fs.rmSync(b, { recursive: true, force: true });
  bases.length = 0;
});
const newBase = () => { const b = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b30-vi-'))); bases.push(b); return b; };

// a real project fixture; the inventory comes from the real inventory builder, not a hand list
function makeProject(withRegistry = true) {
  const root = newBase();
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"shop","version":"1.0.0","dependencies":{"rsc-pkg":"19.0.0"}}\n');
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop', dependencies: { 'rsc-pkg': '19.0.0' } }, 'node_modules/rsc-pkg': { version: '19.0.0' } } }));
  fs.mkdirSync(path.join(root, 'src/routes'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/routes/user.js'), 'export function run(req) {\n  return eval(req.query.code);\n}\n');
  if (withRegistry) {
    fs.mkdirSync(path.join(root, '.ukit/security'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/security/protected-core.json'), JSON.stringify({ version: 1, protected: ['src/core/**'], businessLogic: [], unprotected: ['src/routes/**'], confirmedBy: 'owner', confirmedAt: '2026-12-01' }));
  }
  return root;
}
const inventoryOf = (root, extra = []) => { const inv = buildInventory(root); inv.components.push(...extra); return inv; };
const thrower = () => { throw new Error('network used'); };
const runCli = async (root, args) => {
  let out = '';
  const home = newBase();
  const code = await main(args, { cwd: root, homeDir: home, env: { ...process.env }, fetchImpl: globalThis.fetch, stdout: (s) => { out += s; } });
  let json = null; if (args.includes('--json')) { try { json = JSON.parse(out); } catch { /* text */ } }
  return { code, out, json };
};

describe('b30 vi: the live vulnerability-intelligence surface (intel.mjs via /ukit:security) — UVE:435', () => {
  it('[vi-435-offline-fail-closed] offline the live surface fails closed: no cache means no advisory and no match (nothing fabricated), a fresh cache is served with zero network calls and identical matches, and a stale cache is flagged, never presented as safe', async () => {
    const root = makeProject(false);
    const inv = inventoryOf(root);
    // offline + no cache: complete=false, zero advisories, zero matches, no source fabricated
    const none = await refreshIntel(inv, { network: 'off', cacheDir: newBase(), fetchImpl: thrower });
    expect(none.complete).toBe(false);
    expect(none.advisories).toEqual([]);
    expect(none.matches).toEqual([]);
    expect(none.sources.some((s) => s.name === 'osv' && s.ok === false && String(s.error).includes('network-off'))).toBe(true);
    expect(JSON.stringify(none.sources)).not.toContain('network used'); // the offline path never even touched fetch
    // offline + fresh cache: the cached snapshot is served deterministically with zero network calls
    st.published = true; st.epss = [{ cve: 'CVE-2099-0001', epss: '0.42', percentile: '0.93', date: '2026-01-01' }];
    const cache = newBase();
    const live = await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch });
    expect(live.complete).toBe(true); expect(live.stale).toBe(false);
    expect(live.matches.length).toBeGreaterThan(0);
    const cached = await refreshIntel(inv, { network: 'off', cacheDir: cache, fetchImpl: thrower });
    expect(cached.complete).toBe(true);
    expect(cached.matches).toEqual(live.matches); // byte-identical verdicts offline
    expect(JSON.stringify(cached.sources)).not.toContain('network used');
    // offline + stale cache: the data is still served (never dropped) but the snapshot refuses to call itself safe
    const stale = await refreshIntel(inv, { network: 'off', cacheDir: cache, maxAgeHours: 0, fetchImpl: thrower });
    expect(stale.complete && !stale.stale).toBe(false);
    expect(stale.matches.map((m) => m.ruleId)).toEqual(live.matches.map((m) => m.ruleId));
  });

  it('[vi-435-live-contract] the live mechanism\'s real contract: OSV advisory + alias merge + EPSS enrichment + runtime EOL feed become findings carrying fixed-in/upgrade guidance, deterministically on a cache re-run', async () => {
    const root = makeProject(false);
    st.published = true;
    st.epss = [{ cve: 'CVE-2099-0001', epss: '0.42', percentile: '0.93', date: '2026-01-01' }];
    st.eol.nodejs = [{ cycle: '22', eol: '2025-01-01' }]; // past date -> the runtime feed fires
    const inv = inventoryOf(root, [RUNTIME_NODE]);
    const snap = await refreshIntel(inv, { cacheDir: newBase(), fetchImpl: globalThis.fetch });
    // snapshot contract
    expect(snap.id).toMatch(/^[0-9a-f]{16}$/);
    expect(Number.isFinite(Date.parse(snap.takenAt))).toBe(true);
    expect(snap.complete).toBe(true); expect(snap.stale).toBe(false);
    expect(snap.sources.length).toBeGreaterThan(0);
    expect(snap.sources.every((s) => s.ok === true && s.fresh !== false)).toBe(true);
    // advisory contract: OSV id, alias-graph merge to the CVE, EOL synthetic advisory
    const ids = snap.advisories.map((a) => a.id);
    expect(ids).toContain('GHSA-rsc0-0001-aaaa');
    expect(ids).toContain('EOL:nodejs:22');
    const ghsa = snap.advisories.find((a) => a.id === 'GHSA-rsc0-0001-aaaa');
    expect(ghsa.cve).toEqual(['CVE-2099-0001']);
    // the dependency match: full RawFinding-like contract with fix guidance
    const m = snap.matches.find((x) => x.package?.name === 'rsc-pkg');
    expect(m).toMatchObject({
      providerId: 'intel', category: 'SUP-VULN-DEPS', severity: 'medium', ruleId: 'GHSA-rsc0-0001-aaaa',
      cve: ['CVE-2099-0001'], ghsa: ['GHSA-rsc0-0001-aaaa'], kev: false,
      package: { ecosystem: 'npm', name: 'rsc-pkg', version: '19.0.0', fixedIn: ['19.0.1'] },
      smallestFixedVersion: '19.0.1', majorUpgradeRequired: false,
    });
    expect(m.message).toContain('rsc-pkg@19.0.0');
    expect(m.title).toContain('RCE in rsc-pkg');
    expect(m.epss).toMatchObject({ score: 0.42, percentile: 0.93 });
    expect(m.file).toBeTruthy(); // bound to the real inventory source, not floating
    // the runtime match: EOL feed -> SUP-EOL with the end-of-life message
    const eol = snap.matches.find((x) => x.category === 'SUP-EOL');
    expect(eol.package.name).toBe('nodejs');
    expect(eol.title).toContain('end of life');
    // deterministic cache re-run: identical matches, no re-fabrication
    const cache = newBase();
    const first = await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch });
    const second = await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch });
    expect(second.matches).toEqual(first.matches);
  });

  it('[vi-435-named-lookup] a named vulnerability resolves only through cached advisory aliases or the user alias map — an unknown name yields zero ids, never an invented one', async () => {
    const root = makeProject(false);
    st.published = true;
    const cache = newBase();
    const inv = inventoryOf(root);
    await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch }); // seeds the osv-vuln cache
    const byAlias = lookupNamed('RSC zero-day', { cacheDir: cache, namedAliases: { 'rsc zero-day': 'CVE-2099-0001' } });
    expect(byAlias.ids).toEqual(expect.arrayContaining(['CVE-2099-0001', 'GHSA-rsc0-0001-aaaa']));
    const byNickname = lookupNamed('RCE in rsc-pkg', { cacheDir: cache, namedAliases: {} });
    expect(byNickname.ids).toContain('GHSA-rsc0-0001-aaaa');
    const unknown = lookupNamed('totally-unknown-nickname', { cacheDir: cache, namedAliases: {} });
    expect(unknown.ids).toEqual([]);
    const empty = lookupNamed('rsc zero-day', { cacheDir: newBase(), namedAliases: {} }); // no cache -> no invention
    expect(empty.ids).toEqual([]);
  });

  it('[vi-435-kev-escalation] KEV enrichment upgrades a matching advisory: category SUP-KEV, the KEV date bound, and a low/medium severity escalated — an advisory outside KEV keeps its live severity', async () => {
    const root = makeProject(false);
    st.published = true;
    st.kev = [{ cveID: 'CVE-2099-0001', dateAdded: '2026-02-02' }];
    st.eol.nodejs = [{ cycle: '22', eol: '2025-01-01' }];
    const inv = inventoryOf(root, [RUNTIME_NODE]);
    const snap = await refreshIntel(inv, { cacheDir: newBase(), fetchImpl: globalThis.fetch });
    const m = snap.matches.find((x) => x.package?.name === 'rsc-pkg');
    expect(m.category).toBe('SUP-KEV');
    expect(m.kev).toBe(true);
    expect(m.kevDateAdded).toBe('2026-02-02');
    expect(m.severity).toBe('high'); // escalated from the advisory's medium
    expect(snap.matches.find((x) => x.category === 'SUP-EOL').package.name).toBe('nodejs');
  });

  it('[vi-435-upstream-fail] a failing upstream never fakes a complete snapshot: an empty cache yields zero fabricated matches; a cached snapshot keeps its data but is flagged incomplete+stale', async () => {
    const root = makeProject(false);
    const inv = inventoryOf(root);
    // empty cache + failing upstream: nothing fabricated
    st.fail = true;
    const none = await refreshIntel(inv, { cacheDir: newBase(), fetchImpl: globalThis.fetch, backoffMs: 0 });
    expect(none.complete).toBe(false);
    expect(none.advisories).toEqual([]);
    expect(none.matches).toEqual([]);
    expect(none.sources.some((s) => s.ok === false)).toBe(true);
    // cached data + failing upstream: the cache is served flagged, the snapshot never claims live completeness
    st.fail = false; st.published = true;
    const cache = newBase();
    const seeded = await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch, backoffMs: 0 });
    expect(seeded.complete).toBe(true);
    st.fail = true;
    const degraded = await refreshIntel(inv, { cacheDir: cache, fetchImpl: globalThis.fetch, force: true, backoffMs: 0 });
    expect(degraded.complete).toBe(false);
    expect(degraded.stale).toBe(true);
    expect(degraded.matches.map((m) => m.ruleId)).toEqual(seeded.matches.map((m) => m.ruleId));
    expect(degraded.sources.some((s) => s.ok === false)).toBe(true);
  });

  it('[vi-435-flow-hookup] the /ukit:security flow actually drives the real intel surface: a live advisory reaches the scan report as a finding and `intel` reports live+complete, while offline the flow refuses a pass', async () => {
    // the skill/command wiring names the orchestrator, and the orchestrator imports the intel module
    const secSrc = fs.readFileSync(SECURITY, 'utf8');
    expect(secSrc).toContain("from './intel.mjs'");
    expect(secSrc).toContain('refreshIntel');
    expect(fs.readFileSync(SKILL, 'utf8')).toMatch(/security\.mjs/);
    expect(fs.existsSync(CMD_DOC)).toBe(true);
    // end to end through the real CLI entry (the command the skill tells the agent to run)
    const root = makeProject(true);
    // offline first (no cache yet): the flow marks intel incomplete and the gate refuses a pass — never "safe"
    const offline = await runCli(root, ['scan', '--offline', '--json']);
    expect(offline.json.intel.complete).toBe(false);
    expect(offline.json.gate.reasons.join(' ')).toMatch(/intel/);
    expect(offline.json.outcome.gate).not.toBe('SECURITY_PASS');
    expect(offline.code).toBe(2);
    const intelOff = await runCli(root, ['intel', '--offline', '--json']);
    expect(intelOff.code).toBe(2);
    expect(intelOff.json.complete).toBe(false);
    // then live through the loopback feed: intel complete and the advisory becomes a scan finding
    st.published = true;
    const scan = await runCli(root, ['scan', '--json']);
    expect(scan.json.intel.complete).toBe(true);
    expect(scan.json.intel.stale).toBe(false);
    expect(scan.json.findings.some((f) => f.provenance?.[0]?.providerId === 'intel' && f.package?.name === 'rsc-pkg')).toBe(true);
    const intelSub = await runCli(root, ['intel']);
    expect(intelSub.code).toBe(0);
    expect(intelSub.out).toContain('live+complete');
  });
});
