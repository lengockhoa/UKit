import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { providerById, runProvider } from '../../template_project/.claude/ukit/security/providers.mjs';
import { refreshIntel } from '../../template_project/.claude/ukit/security/intel.mjs';
import { buildInventory } from '../../template_project/.claude/ukit/security/inventory.mjs';
import { importReport } from '../../template_project/.claude/ukit/security/import.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-sec-')); dirs.push(d); return d; };
const put = (r, f, t) => { fs.mkdirSync(path.dirname(path.join(r, f)), { recursive: true }); fs.writeFileSync(path.join(r, f), t); };
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const fake = (root, out) => {
  const f = path.join(root, 'bin');
  fs.writeFileSync(f, `#!/bin/sh\n[ "$1" = "--version" ] && { echo 10.0.0; exit 0; }\ncat <<'X'\n${out}\nX\nexit 1\n`, { mode: 0o755 });
  return f;
};

describe.skipIf(process.platform === 'win32')('package audit output', () => {
  const run = async (id, out) => { const root = tmp(); return runProvider(providerById(id), { root, bins: { [id]: fake(root, out) } }); };
  it('an error object is a failed run, not a clean one', async () => {
    const r = await run('npm-audit', JSON.stringify({ error: { code: 'ENOLOCK' } }));
    expect(r.status).toBe('failed');
  });
  it('yarn berry line records become findings', async () => {
    const line = (n) => JSON.stringify({ value: n, children: { ID: n, Issue: 'x', Severity: 'high', 'Vulnerable Versions': '<9', 'Tree Versions': ['1.0.0'] } });
    for (const names of [['lodash'], ['lodash', 'minimist']]) {
      const r = await run('yarn-audit', names.map(line).join('\n'));
      expect(r.status).toBe('ok');
      expect(r.findings.map((f) => f.package.name)).toEqual(names);
    }
  });
});

describe('builtin providers', () => {
  it('flags credentials behind quoted keys, := and =>', async () => {
    const v = 'q8Zr2LmX9vTn4KpW7yBd';
    for (const [f, t] of [['c.json', `{"password": "${v}"}`], ['a.js', `const c = { 'api_key': '${v}' };`], ['b.js', `cfg["client_secret"] = "${v}";`], ['m.go', `apiKey := "${v}"`], ['p.php', `['password' => '${v}']`]]) {
      const root = tmp(); put(root, f, `${t}\n`);
      const r = await runProvider(providerById('builtin-secrets'), { root, discovery: { files: [f] } });
      expect(r.findings, f).toHaveLength(1);
    }
  });
  it('a webhook URL with a random segment is a secret, a plain address is not', async () => {
    const random = ['aZ9kQ2mX7', 'pL4vB8nR1tY6'].join('');
    for (const [name, value, count] of [['webhookSecret', `https://hooks.acme.io/services/T0/B0/${random}`, 1], ['webhookSecret', `https://hooks.acme.io/12345/${random.replace('L', '-L')}`, 1],
      ['webhookToken', `https://hooks.acme.io/${['3f2b8c1d', '9a4e', '4c7b', '8d21', '5e6f7a8b9c0d'].join('-')}`, 1], ['tokenHelp', 'https://acme.io/docs/how-to-rotate-2fa-tokens', 0], ['tokenUrl', `https://login.acme.io/${random}/token`, 0], ['token', 'https://acme.io/oauth2/v2/authorize', 0]]) {
      const root = tmp(); put(root, 'a.js', `const ${name} = "${value}";\n`);
      const r = await runProvider(providerById('builtin-secrets'), { root, discovery: { files: ['a.js'] } });
      expect(r.findings, name).toHaveLength(count);
    }
  });
  it('judges Dockerfile USER and base tags per stage', async () => {
    const rules = async (t) => {
      const root = tmp(); put(root, 'Dockerfile', t);
      const r = await runProvider(providerById('builtin-config'), { root, discovery: { files: ['Dockerfile'], infra: { dockerfiles: ['Dockerfile'] } } });
      return r.findings.map((f) => f.ruleId);
    };
    expect(await rules('FROM node:20.1.0 AS build\nFROM build\nUSER node\n')).toEqual([]);
    expect(await rules('FROM node:20.1.0 AS base\nUSER node\nFROM base\n')).toEqual([]);
    expect(await rules('FROM node:20.1.0 AS build\nUSER node\nFROM nginx:1.25.3\n')).toEqual(['docker-root-user']);
    expect(await rules('FROM node:20.1.0\nUSER root:root\n')).toEqual(['docker-root-user']);
    expect(await rules('FROM registry.local:5000/team/app\nUSER node\n')).toEqual(['docker-unpinned-base']);
  });
});

describe('intel', () => {
  const comps = { components: [{ purl: 'pkg:npm/x@1.0.0', name: 'x', version: '1.0.0', ecosystem: 'npm' }] };
  const res = (d) => ({ status: 200, ok: true, headers: { get: () => null }, text: async () => JSON.stringify(d) });
  it('follows OSV next_page_token', async () => {
    const fetchImpl = async (u, init) => {
      if (u.endsWith('/v1/querybatch')) return res({ results: [JSON.parse(init.body).queries[0].page_token ? { vulns: [{ id: 'OSV-2' }] } : { vulns: [{ id: 'OSV-1' }], next_page_token: 'p2' }] });
      if (u.includes('/v1/vulns/')) return res({ id: u.split('/').pop(), affected: [{ package: { ecosystem: 'npm', name: 'x' }, versions: ['1.0.0'] }] });
      return res({ vulnerabilities: [], data: [] });
    };
    const s = await refreshIntel(comps, { cacheDir: tmp(), fetchImpl });
    expect(s.advisories.map((a) => a.id).sort()).toEqual(['OSV-1', 'OSV-2']);
  });
  it('backs off on 429 without retry-after', async () => {
    const at = [];
    const fetchImpl = async (u) => { if (u.endsWith('/v1/querybatch')) at.push(Date.now()); return { status: 429, ok: false, headers: { get: () => null }, text: async () => '' }; };
    await refreshIntel(comps, { cacheDir: tmp(), fetchImpl });
    expect(at[at.length - 1] - at[0]).toBeGreaterThanOrEqual(600);
  });
});

describe('inventory', () => {
  it('a root lockfile does not hide a nested package that is not a workspace', () => {
    const root = tmp();
    put(root, 'package.json', '{"name":"r"}');
    put(root, 'package-lock.json', '{"lockfileVersion":3,"packages":{"":{}}}');
    put(root, 'tools/x/package.json', '{"dependencies":{"lodash":"^4.0.0","minimist":"1.2.0"}}');
    const i = buildInventory(root);
    expect(i.components.some((c) => c.name === 'minimist')).toBe(true);
    expect(i.gaps.some((g) => g.path === 'tools/x/package.json')).toBe(true);
  });
  it('a workspace member stays covered by the root lockfile', () => {
    const root = tmp();
    put(root, 'package.json', '{"name":"r","workspaces":["packages/*"]}');
    put(root, 'yarn.lock', '');
    put(root, 'packages/a/package.json', '{"dependencies":{"lodash":"^4.0.0"}}');
    expect(buildInventory(root).gaps.some((g) => g.path === 'packages/a/package.json')).toBe(false);
  });
  it('a comment inside a continued RUN does not cut the package list', () => {
    const root = tmp();
    put(root, 'Dockerfile', 'FROM debian:12.1\nRUN apt-get install -y \\\n  # tls\n  openssl=3.0.11-1 \\\n  curl=7.88.1-10\n');
    expect(buildInventory(root).components.filter((c) => c.ecosystem === 'Debian').map((c) => c.name)).toEqual(['openssl', 'curl']);
  });
});

describe('external report import', () => {
  it('reads rapid7 severity on its 1-10 scale', () => {
    for (const [n, want] of [[8, 'critical'], [4, 'high'], [1, 'medium']]) {
      const x = `<NexposeReport><nodes><node address="h"><tests><test id="v" status="vulnerable-exploited"/></tests></node></nodes><VulnerabilityDefinitions><vulnerability id="v" title="T" severity="${n}"/></VulnerabilityDefinitions></NexposeReport>`;
      expect(importReport(x).findings[0].severity).toBe(want);
    }
  });
  it('reads a tenable severity object', () => {
    const d = { response: { results: [{ pluginID: '1', pluginName: 'P', severity: { id: '4', name: 'Critical' } }] } };
    expect(importReport(JSON.stringify(d), { format: 'tenable' }).findings[0].severity).toBe('critical');
  });
  it('leaves out sonarqube issues already fixed', () => {
    const i = (k, status, resolution) => ({ rule: `js:${k}`, message: k, severity: 'MAJOR', component: `p:${k}.js`, status, resolution });
    const r = importReport(JSON.stringify({ paging: {}, issues: [i('open', 'OPEN'), i('closed', 'CLOSED', 'FIXED'), i('wontfix', 'RESOLVED', 'WONTFIX')] }));
    expect(r.findings.map((f) => f.title)).toEqual(['open', 'wontfix']);
  });
});
