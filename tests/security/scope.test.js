import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { authorizeTarget, CREDENTIAL_VALIDATION } from '../../template_project/.claude/ukit/security/scope.mjs';
import { probe, CREDENTIAL_VALIDATION as CV2 } from '../../template_project/.claude/ukit/security/runtime-probe.mjs';

let home; let proj; let server; let port; let hits;
const cfg = (targets) => { fs.mkdirSync(path.join(home, '.ukit'), { recursive: true }); fs.writeFileSync(path.join(home, '.ukit', 'config.json'), JSON.stringify({ security: { runtimeTargets: targets } })); };
beforeAll(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-')); proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  hits = [];
  server = http.createServer((q, s) => {
    hits.push({ m: q.method, u: q.url, cookie: q.headers.cookie, auth: q.headers.authorization });
    if (q.url === '/redir') { s.statusCode = 302; s.setHeader('location', 'http://169.254.169.254/latest'); s.end(); return; }
    if (q.url === '/redir-ok') { s.statusCode = 302; s.setHeader('location', '/'); s.end(); return; }
    if (q.url === '/') { s.setHeader('set-cookie', 'sid=abc123'); s.setHeader('server', 'nginx/1.18.0'); s.setHeader('access-control-allow-origin', q.headers.origin || '*'); s.setHeader('access-control-allow-credentials', 'true'); s.end('<html></html>'); return; }
    s.statusCode = 404; s.end('Error: boom\n    at handler (/app/node_modules/x/index.js:10:5)');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); port = server.address().port;
});
afterAll(() => { server.close(); fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(proj, { recursive: true, force: true }); });
const disc = () => ({ ports: [port] });
const auth = (u, o = {}) => authorizeTarget(u, { projectRoot: proj, discovery: disc(), homeDir: home, ...o });

describe('authorizeTarget', () => {
  it('denies remote hosts, bad schemes, userinfo, invalid ports', async () => {
    for (const u of ['https://example.com', 'ftp://127.0.0.1:' + port, `http://u:p@127.0.0.1:${port}`, 'http://127.0.0.1:0', 'nonsense']) expect((await auth(u)).ok).toBe(false);
    expect((await auth('https://example.com')).code).toBe('unauthorized-target');
  });
  it('denies undeclared loopback port; allows declared loopback passive', async () => {
    expect((await auth(`http://127.0.0.1:${port + 1}`)).ok).toBe(false);
    expect(await auth(`http://127.0.0.1:${port}`)).toMatchObject({ ok: true, basis: 'declared-loopback' });
    expect((await auth(`http://localhost:${port}`)).ok).toBe(true);
  });
  it('denies active without user allowlist, even on declared loopback', async () => {
    expect((await auth(`http://127.0.0.1:${port}`, { active: true })).ok).toBe(false);
  });
  it('metadata and private IPs denied', async () => {
    expect((await auth('http://169.254.169.254', { discovery: { ports: [80] } })).ok).toBe(false);
    expect((await auth('http://10.0.0.5:3000', { discovery: { ports: [3000] } })).ok).toBe(false);
  });
  it('user-level allowlist from HOME works; active needs active:true', async () => {
    cfg([{ origin: 'https://staging.invalid' }, { origin: `http://127.0.0.1:${port + 7}`, active: true }]);
    const lookup = async () => [{ address: '93.184.216.34' }];
    expect(await auth('https://staging.invalid', { lookup })).toMatchObject({ ok: true, basis: 'user-allowlist' });
    expect((await auth('https://staging.invalid', { lookup, active: true })).ok).toBe(false);
    expect((await auth(`http://127.0.0.1:${port + 7}`, { active: true })).ok).toBe(true);
    cfg([]);
  });
  it('project config cannot widen scope', async () => {
    fs.mkdirSync(path.join(proj, '.ukit'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'config.json'), JSON.stringify({ security: { runtimeTargets: [{ origin: 'https://example.com', active: true }] } }));
    expect((await auth('https://example.com', { lookup: async () => [{ address: '93.184.216.34' }] })).ok).toBe(false);
  });
  it('allowlisted name resolving to metadata still resolves only because allowlisted; loopback name to remote IP denied', async () => {
    expect((await auth(`http://localhost:${port}`, { lookup: async () => [{ address: '8.8.8.8' }] })).ok).toBe(false);
  });
  it('credential validation is hard-off', () => { expect(CREDENTIAL_VALIDATION).toBe(false); expect(CV2).toBe(false); });
});

describe('probe', () => {
  it('passive findings on an authorized loopback target; GET/HEAD only; no cookies/credentials sent', async () => {
    hits.length = 0;
    const r = await probe(`http://127.0.0.1:${port}/`, { projectRoot: proj, discovery: disc(), homeDir: home });
    expect(r.ok).toBe(true);
    const ids = r.findings.map((f) => f.ruleId);
    for (const i of ['csp-missing', 'cookie-flags', 'version-disclosure', 'cors-reflect', 'verbose-errors', 'clickjacking']) expect(ids).toContain(i);
    expect(hits.every((h) => ['GET', 'HEAD'].includes(h.m) && !h.cookie && !h.auth)).toBe(true);
    expect(JSON.stringify(r)).not.toContain('abc123');
  });
  it('unauthorized target is never requested', async () => {
    hits.length = 0;
    const r = await probe(`http://127.0.0.1:${port + 1}/`, { projectRoot: proj, discovery: disc(), homeDir: home });
    expect(r).toMatchObject({ ok: false, authorized: false, requests: 0 }); expect(hits).toEqual([]);
  });
  it('redirect out of scope is stopped and recorded; in-scope redirect followed; caps enforced', async () => {
    hits.length = 0;
    const r = await probe(`http://127.0.0.1:${port}/redir`, { projectRoot: proj, discovery: disc(), homeDir: home });
    expect(r.ok).toBe(false); expect(r.notes).toContain('redirect-out-of-scope');
    expect(hits.map((h) => h.u)).toEqual(['/redir']);
    const ok = await probe(`http://127.0.0.1:${port}/redir-ok`, { projectRoot: proj, discovery: disc(), homeDir: home });
    expect(ok.ok).toBe(true);
    const capped = await probe(`http://127.0.0.1:${port}/`, { projectRoot: proj, discovery: disc(), homeDir: home, maxRequests: 1 });
    expect(capped.requests).toBe(1); expect(capped.notes).toContain('request-cap-reached');
  });
});
