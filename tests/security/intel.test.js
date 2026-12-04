import { describe, it, expect } from 'vitest';
import { compareVersions, compareSemver, comparePep440, compareDpkg, compareApk, compareMaven, normalizeVuln, mergeAdvisories, evalAffected, matchInventory, lookupNamed } from '../../template_project/.claude/ukit/security/intel.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const comp = (ecosystem, name, version, extra = {}) => ({ purl: `pkg:x/${name}@${version}`, ecosystem, name, version, versionKind: 'resolved', component: '.', source: 'lock', ...extra });
const vuln = (id, eco, name, events, extra = {}) => ({ id, modified: '2026-01-01T00:00:00Z', summary: `${id} summary`, affected: [{ package: { ecosystem: eco, name }, ranges: [{ type: eco === 'npm' || eco === 'runtime' ? 'SEMVER' : 'ECOSYSTEM', events }] }], ...extra });
const match = (c, vs) => matchInventory({ components: [c] }, vs.map((v) => normalizeVuln(v)));

describe('comparators', () => {
  it('semver incl prerelease', () => {
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBe(-1); expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
    expect(compareSemver('v1.10.0', '1.9.9')).toBe(1); expect(compareSemver('2.0.0', '2.0')).toBe(0);
    expect(compareVersions('Go', 'v1.2.3', 'v1.2.10')).toBe(-1);
  });
  it('pep440', () => {
    expect(comparePep440('1.0rc1', '1.0')).toBe(-1); expect(comparePep440('1.0.post1', '1.0')).toBe(1); expect(comparePep440('1!0.1', '2.0')).toBe(1); expect(comparePep440('1.0.dev1', '1.0a1')).toBe(-1);
  });
  it('dpkg with epoch and tilde', () => {
    expect(compareDpkg('1.1.1f-1ubuntu2.20', '1.1.1f-1ubuntu2.19')).toBe(1); expect(compareDpkg('1:1.0', '2.0')).toBe(1); expect(compareDpkg('1.0~rc1-1', '1.0-1')).toBe(-1);
    expect(compareDpkg('1.0-1', '1.0-1')).toBe(0);
  });
  it('apk, maven', () => {
    expect(compareApk('3.0.8-r3', '3.0.8-r4')).toBe(-1); expect(compareApk('1.2.3_rc1-r0', '1.2.3-r0')).toBe(-1); expect(compareApk('1.2.4', '1.2.3_p1')).toBe(1);
    expect(compareMaven('1.0-alpha', '1.0')).toBe(-1); expect(compareMaven('2.10', '2.9')).toBe(1); expect(compareMaven('1.0', '1.0.0')).toBe(0);
  });
});

describe('OSV range evaluation', () => {
  it('introduced/fixed/last_affected/versions', () => {
    const r = (ev) => ({ package: { ecosystem: 'npm', name: 'p' }, ranges: [{ type: 'SEMVER', events: ev }] });
    expect(evalAffected('1.5.0', r([{ introduced: '1.0.0' }, { fixed: '1.6.0' }]))).toMatchObject({ affected: true, fixed: ['1.6.0'] });
    expect(evalAffected('1.6.0', r([{ introduced: '1.0.0' }, { fixed: '1.6.0' }])).affected).toBe(false);
    expect(evalAffected('0.9.0', r([{ introduced: '1.0.0' }, { fixed: '1.6.0' }])).affected).toBe(false);
    expect(evalAffected('2.0.0', r([{ introduced: '0' }, { last_affected: '2.0.0' }])).affected).toBe(true);
    expect(evalAffected('2.0.1', r([{ introduced: '0' }, { last_affected: '2.0.0' }])).affected).toBe(false);
    expect(evalAffected('1.5.0', r([{ introduced: '0' }, { fixed: '2.0.0' }, { introduced: '1.4.0' }, { fixed: '1.5.0' }])).affected).toBe(false);
    expect(evalAffected('3.0.0', { package: { ecosystem: 'npm', name: 'p' }, versions: ['3.0.0'] }).affected).toBe(true);
    expect(evalAffected('1.0.0', { package: {}, ranges: [{ type: 'GIT', events: [{ introduced: '0' }] }] })).toBeNull();
  });
});

describe('advisory handling', () => {
  it('React2Shell-style npm server package: smallest fix in same major, transitive', () => {
    const v = vuln('GHSA-aaaa-bbbb-cccc', 'npm', 'react-server-dom-webpack', [{ introduced: '19.0.0' }, { fixed: '19.0.1' }, { introduced: '19.1.0' }, { fixed: '19.1.2' }, { introduced: '20.0.0' }, { fixed: '20.0.1' }], { aliases: ['CVE-2099-0001'] });
    const [m] = match(comp('npm', 'react-server-dom-webpack', '19.1.0'), [v]);
    expect(m).toMatchObject({ providerId: 'intel', ruleId: 'GHSA-aaaa-bbbb-cccc', cve: ['CVE-2099-0001'], smallestFixedVersion: '19.1.2', majorUpgradeRequired: false });
    expect(m.package).toMatchObject({ ecosystem: 'npm', name: 'react-server-dom-webpack', version: '19.1.0', fixedIn: ['19.1.2'] });
    expect(match(comp('npm', 'react-server-dom-webpack', '19.1.2'), [v])).toEqual([]);
  });
  it('major upgrade flagged when only a higher major fixes', () => {
    const [m] = match(comp('npm', 'p', '1.2.0'), [vuln('GHSA-x-y-z', 'npm', 'p', [{ introduced: '0' }, { fixed: '2.0.0' }])]);
    expect(m).toMatchObject({ smallestFixedVersion: '2.0.0', majorUpgradeRequired: true });
  });
  it('advisory without CVE keeps GHSA as primary', () => {
    const [m] = match(comp('npm', 'p', '1.0.0'), [vuln('GHSA-only-0000-0001', 'npm', 'p', [{ introduced: '0' }])]);
    expect(m.cve).toEqual([]); expect(m.ghsa).toEqual(['GHSA-only-0000-0001']); expect(m.smallestFixedVersion).toBeNull();
  });
  it('multiple ids for the same vuln merge into one finding; latest modified wins', () => {
    const a = normalizeVuln(vuln('GHSA-1111-2222-3333', 'npm', 'p', [{ introduced: '0' }, { fixed: '1.1.0' }], { aliases: ['CVE-2099-5'] }));
    const b = normalizeVuln(vuln('OSV-2099-77', 'npm', 'p', [{ introduced: '0' }, { fixed: '1.1.0' }], { aliases: ['CVE-2099-5', 'GHSA-1111-2222-3333'], modified: '2026-03-01T00:00:00Z' }));
    const merged = mergeAdvisories([a, b]);
    expect(merged).toHaveLength(1); expect(merged[0].ids).toEqual(expect.arrayContaining(['GHSA-1111-2222-3333', 'OSV-2099-77', 'CVE-2099-5'])); expect(merged[0].modified).toBe('2026-03-01T00:00:00Z');
    expect(matchInventory({ components: [comp('npm', 'p', '1.0.0')] }, [a, b])).toHaveLength(1);
  });
  it('withdrawn and disputed flags propagate', () => {
    const w = vuln('GHSA-w-w-w', 'npm', 'p', [{ introduced: '0' }], { withdrawn: '2026-02-01T00:00:00Z' });
    const d = vuln('GHSA-d-d-d', 'npm', 'p', [{ introduced: '0' }], { details: '** DISPUTED ** vendor disagrees' });
    const [mw] = match(comp('npm', 'p', '1.0.0'), [w]); const [md] = match(comp('npm', 'p', '1.0.0'), [d]);
    expect(mw).toMatchObject({ withdrawn: true, severity: 'info' }); expect(md).toMatchObject({ disputed: true, withdrawn: false });
  });
  it('updated advisory exposes new modified stamp and changed fixed version', () => {
    const c = comp('npm', 'p', '1.0.5');
    const [m1] = match(c, [vuln('GHSA-m-m-m', 'npm', 'p', [{ introduced: '0' }, { fixed: '1.0.5' }])]);
    expect(m1).toBeUndefined();
    const [m2] = match(c, [vuln('GHSA-m-m-m', 'npm', 'p', [{ introduced: '0' }, { fixed: '1.0.9' }], { modified: '2026-06-01T00:00:00Z' })]);
    expect(m2).toMatchObject({ advisoryModified: '2026-06-01T00:00:00Z', smallestFixedVersion: '1.0.9' });
  });
  it('Ubuntu openssl backport: 2.20 fixed, 2.19 affected (dpkg not upstream compare)', () => {
    const v = vuln('UBUNTU-CVE-2099-9', 'Ubuntu:20.04:LTS', 'openssl', [{ introduced: '0' }, { fixed: '1.1.1f-1ubuntu2.20' }]);
    const aff = (ver) => match({ purl: `pkg:deb/ubuntu/openssl@${ver}?distro=ubuntu-20.04`, ecosystem: 'Ubuntu', name: 'openssl', version: ver, versionKind: 'declared', component: '.', source: 'Dockerfile' }, [v]);
    expect(aff('1.1.1f-1ubuntu2.19')).toHaveLength(1); expect(aff('1.1.1f-1ubuntu2.19')[0].smallestFixedVersion).toBe('1.1.1f-1ubuntu2.20');
    expect(aff('1.1.1f-1ubuntu2.20')).toEqual([]);
  });
  it('PHP and Node runtime advisories match via generic runtime ecosystem', () => {
    const php = vuln('PHP-RT-1', 'runtime', 'php', [{ introduced: '8.2.0' }, { fixed: '8.2.30' }], { aliases: ['CVE-2099-100'] });
    const node = vuln('NODE-RT-1', 'runtime', 'node', [{ introduced: '20.0.0' }, { fixed: '20.19.5' }]);
    expect(match(comp('runtime', 'php', '8.2.10'), [php])[0].smallestFixedVersion).toBe('8.2.30');
    expect(match(comp('runtime', 'node', '20.11.1'), [node])[0].package.name).toBe('node');
    expect(match(comp('runtime', 'node', '22.0.0'), [node])).toEqual([]);
  });
  it('unsupported runtime (EOL) advisory kind maps to SUP-EOL', () => {
    const eol = { id: 'EOL:nodejs:14', ids: ['EOL:nodejs:14'], aliases: [], cve: [], ghsa: [], summary: 'nodejs 14 EOL', modified: '', withdrawn: false, disputed: false, severity: 'medium', kind: 'eol', affected: [{ package: { ecosystem: 'runtime', name: 'node' }, versions: ['14.21.3'] }] };
    expect(matchInventory({ components: [comp('runtime', 'node', '14.21.3')] }, [eol])[0].category).toBe('SUP-EOL');
  });
  it('unresolved ranges are never matched; malformed input does not throw', () => {
    expect(matchInventory({ components: [comp('runtime', 'node', '>=20', { range: true })] }, [])).toEqual([]);
    expect(() => matchInventory(null, null)).not.toThrow(); expect(normalizeVuln(null)).toBeNull(); expect(mergeAdvisories(undefined)).toEqual([]);
  });
});

describe('lookupNamed (generic, alias data only)', () => {
  it('resolves nickname via namedAliases map and cached advisory summaries', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-named-')); fs.mkdirSync(path.join(dir, 'osv-vuln'));
    const write = (n, data) => fs.writeFileSync(path.join(dir, 'osv-vuln', n + '.json'), JSON.stringify({ schemaVersion: 1, data }));
    write('a', { id: 'GHSA-n-n-n', aliases: ['CVE-2099-42'], summary: 'Remote code execution in server (Node2Shell)', modified: 'x' });
    write('b', { id: 'GHSA-o-o-o', aliases: ['CVE-2099-43'], summary: 'unrelated' });
    try {
      expect(lookupNamed('node2shell', { cacheDir: dir }).ids).toEqual(expect.arrayContaining(['GHSA-n-n-n', 'CVE-2099-42']));
      const viaMap = lookupNamed('PHP2Shell', { cacheDir: dir, namedAliases: { php2shell: ['CVE-2099-43'] } });
      expect(viaMap.ids).toEqual(expect.arrayContaining(['CVE-2099-43', 'GHSA-o-o-o']));
      expect(lookupNamed('nothing', { cacheDir: dir }).ids).toEqual([]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
