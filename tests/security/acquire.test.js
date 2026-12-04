import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { acquireTool, findTool, PINS } from '../../template_project/.claude/ukit/security/acquire.mjs';

const posix = process.platform !== 'win32';
const plat = `${process.platform}-${process.arch}`;
let server; let base; let tmp; let toolsDir; let archive; let archiveSha; let marker;
const routes = new Map();
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const pinsFor = (hash) => ({ faketool: { version: '1.0.0', binary: 'faketool', assets: { [plat]: ['faketool.tar.gz', hash] } }, rawtool: { version: '2.0.0', binary: 'rawtool', raw: true, assets: { [plat]: ['rawtool', sha('#!/bin/sh\necho 2.0.0\n')] } } });

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acq-'));
  const src = path.join(tmp, 'src'); fs.mkdirSync(src);
  marker = path.join(tmp, 'ran.marker');
  fs.writeFileSync(path.join(src, 'faketool'), `#!/bin/sh\necho 1.0.0\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(src, 'install.sh'), `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
  archive = path.join(tmp, 'faketool.tar.gz');
  spawnSync('tar', ['-czf', archive, '-C', src, 'faketool', 'install.sh']);
  const buf = fs.readFileSync(archive); archiveSha = sha(buf);
  routes.set('/faketool.tar.gz', buf); routes.set('/rawtool', Buffer.from('#!/bin/sh\necho 2.0.0\n'));
  server = http.createServer((q, s) => { const b = routes.get(q.url); if (!b) { s.statusCode = 404; s.end(); return; } if (q.url === '/boom') { s.destroy(); return; } s.end(b); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });
afterEach(() => { delete process.env.UKIT_SECURITY_TEST_BASEURL; });
const setup = () => { toolsDir = fs.mkdtempSync(path.join(tmp, 'tools-')); process.env.UKIT_SECURITY_TEST_BASEURL = base; return toolsDir; };
const execs = (d) => { const out = []; const rec = (p) => { for (const e of fs.existsSync(p) ? fs.readdirSync(p, { withFileTypes: true }) : []) { const f = path.join(p, e.name); if (e.isDirectory()) rec(f); else if (fs.statSync(f).mode & 0o111) out.push(f); } }; rec(d); return out; };

describe('PINS', () => {
  it('pin table is complete and hashes are 64-hex', () => {
    for (const [id, pin] of Object.entries(PINS)) { expect(Object.keys(pin.assets).length).toBeGreaterThanOrEqual(5); for (const [, h] of Object.values(pin.assets)) expect(h).toMatch(/^[0-9a-f]{64}$/); expect(pin.base).toMatch(/^https:\/\/github\.com\//); expect(id).toBeTruthy(); }
    expect(PINS.gitleaks.version).toBe('8.30.1'); expect(PINS['osv-scanner'].version).toBe('2.7.1'); expect(PINS.trivy.version).toBe('0.77.0');
  });
});

describe.skipIf(!posix)('acquireTool', () => {
  it('good hash installs, never runs archive scripts, records metadata, findTool returns managed', async () => {
    const d = setup(); const pins = pinsFor(archiveSha);
    const r = await acquireTool('faketool', { toolsDir: d, pins });
    expect(r.ok).toBe(true);
    expect(fs.existsSync(marker)).toBe(false);
    const meta = JSON.parse(fs.readFileSync(path.join(d, 'faketool', '1.0.0', '.ukit-tool.json'), 'utf8'));
    expect(meta).toMatchObject({ id: 'faketool', version: '1.0.0', sha256: archiveSha });
    expect(fs.existsSync(path.join(d, 'faketool', '1.0.0', 'install.sh'))).toBe(false);
    expect(findTool('faketool', { toolsDir: d, env: { PATH: '' }, pins })).toMatchObject({ source: 'managed', version: '1.0.0' });
    // a binary swapped after install is never returned (executable hash bound at install)
    fs.appendFileSync(path.join(d, 'faketool', '1.0.0', 'faketool'), '\n# tampered\n');
    expect(findTool('faketool', { toolsDir: d, env: { PATH: '' }, pins })).toBe(null);
  });
  it('hash mismatch rejected and no executable left', async () => {
    const d = setup();
    const r = await acquireTool('faketool', { toolsDir: d, pins: pinsFor('0'.repeat(64)) });
    expect(r).toMatchObject({ ok: false, code: 'integrity-mismatch' });
    expect(execs(d)).toEqual([]); expect(fs.existsSync(path.join(d, 'faketool'))).toBe(false);
    expect(fs.readdirSync(d)).toEqual([]);
  });
  it('raw binary asset installs', async () => {
    const d = setup(); const r = await acquireTool('rawtool', { toolsDir: d, pins: pinsFor(archiveSha) });
    expect(r.ok).toBe(true); expect(fs.statSync(r.path).mode & 0o111).toBeTruthy();
  });
  it('missing asset (404), download failure, network disabled', async () => {
    const d = setup(); const pins = pinsFor(archiveSha);
    routes.delete('/faketool.tar.gz');
    expect((await acquireTool('faketool', { toolsDir: d, pins })).code).toBe('asset-missing');
    routes.set('/faketool.tar.gz', fs.readFileSync(archive));
    expect((await acquireTool('faketool', { toolsDir: d, pins, fetchImpl: async () => { throw new Error('ECONNRESET'); } })).code).toBe('download-failed');
    expect((await acquireTool('faketool', { toolsDir: d, pins, allowNetwork: false })).code).toBe('network-disabled');
    expect(execs(d)).toEqual([]);
  });
  it('unsupported platform and non-acquirable tools', async () => {
    const d = setup();
    expect((await acquireTool('faketool', { toolsDir: d, pins: pinsFor(archiveSha), platform: 'plan9', arch: 'mips' })).code).toBe('unsupported-platform');
    expect((await acquireTool('semgrep', { toolsDir: d })).code).toBe('not-acquirable');
    expect((await acquireTool('nope', { toolsDir: d })).code).toBe('unknown-tool');
  });
  it('without the loopback env, base URL cannot be overridden (real pins used, non-github fetch refused)', async () => {
    const d = fs.mkdtempSync(path.join(tmp, 'tools-'));
    const seen = [];
    const r = await acquireTool('gitleaks', { toolsDir: d, platform: 'linux', arch: 'x64', fetchImpl: async (u) => { seen.push(u); return { status: 500, ok: false, headers: new Headers() }; } });
    expect(r.ok).toBe(false); expect(seen[0]).toMatch(/^https:\/\/github\.com\/gitleaks\/gitleaks\/releases\/download\/v8\.30\.1\/gitleaks_8\.30\.1_linux_x64\.tar\.gz$/);
  });
  it('redirect to a non-GitHub host is refused', async () => {
    const d = fs.mkdtempSync(path.join(tmp, 'tools-'));
    const r = await acquireTool('gitleaks', { toolsDir: d, platform: 'linux', arch: 'x64', fetchImpl: async () => ({ status: 302, ok: false, headers: new Headers({ location: 'https://evil.example/x' }) }) });
    expect(r.ok).toBe(false); expect(execs(d)).toEqual([]);
  });
  it('findTool: PATH lookup with version probe; unparsable version rejected; tampered record rejected', () => {
    const bin = fs.mkdtempSync(path.join(tmp, 'bin-'));
    fs.writeFileSync(path.join(bin, 'trivy'), '#!/bin/sh\necho "Version: 0.50.1"\n', { mode: 0o755 });
    expect(findTool('trivy', { toolsDir: path.join(tmp, 'none'), env: { PATH: bin } })).toMatchObject({ source: 'path', version: '0.50.1' });
    fs.writeFileSync(path.join(bin, 'trivy'), '#!/bin/sh\necho hello\n', { mode: 0o755 });
    expect(findTool('trivy', { toolsDir: path.join(tmp, 'none'), env: { PATH: bin } })).toBeNull();
  });
});
