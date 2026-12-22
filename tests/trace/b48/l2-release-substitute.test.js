// @test-size medium
// Scenario J on the real release verifier: a real `npm pack` tarball published in a real (local, in-process) npm registry.
// npm itself reads the registry and installs from it; nothing is stubbed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './l2-project.mjs';

const NAME = '@ngockhoale/ukit'; const V = '9.8.7';
const sri = (b) => `sha512-${crypto.createHash('sha512').update(b).digest('base64')}`;

describe('UVE part 2: a registry artifact that is not the tested package', () => {
  let dir; let root; let tested; let other; let server; let base; let env;
  let reg; // what the registry advertises and serves: { latest, integrityOf, bytes }
  const run = (cmd, args, cwd) => new Promise((ok) => {
    const c = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32' }); let out = ''; let err = '';
    c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('close', (status) => ok({ status, out, err }));
  });
  const pack = async (from, to) => {
    fs.mkdirSync(to); const r = await run('npm', ['pack', '--ignore-scripts', '--pack-destination', to], from);
    if (r.status !== 0) throw new Error(r.err);
    return fs.readFileSync(path.join(to, fs.readdirSync(to)[0]));
  };
  const verify = () => run(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs'), '--post-publish'], root);
  const install = async (n) => { const at = path.join(dir, n); fs.mkdirSync(at); fs.writeFileSync(path.join(at, 'package.json'), '{"name":"user","version":"1.0.0"}'); const r = await run('npm', ['install', `${NAME}@${V}`, '--ignore-scripts', '--no-audit', '--no-fund', '--cache', path.join(at, 'cache')], at); return { ...r, file: path.join(at, 'node_modules', NAME, 'index.js') }; };

  beforeAll(async () => {
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l2-registry-'))); root = path.join(dir, 'candidate'); fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: NAME, version: V, files: ['index.js'] }));
    fs.writeFileSync(path.join(root, 'index.js'), 'module.exports = "tested";\n');
    fs.writeFileSync(path.join(dir, 'npmrc'), '');
    server = http.createServer((q, s) => {
      if (q.url.endsWith('.tgz')) { s.setHeader('content-type', 'application/octet-stream'); s.end(reg.bytes); return; }
      s.setHeader('content-type', 'application/json');
      s.end(JSON.stringify({ name: NAME, 'dist-tags': { latest: reg.latest ?? V }, versions: { [V]: { name: NAME, version: V, dist: { tarball: `${base}/ukit-${V}.tgz`, integrity: sri(reg.integrityOf) } } } }));
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok)); base = `http://127.0.0.1:${server.address().port}`;
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_config_/i.test(k)));
    env = { ...clean, TMPDIR: dir, TEMP: dir, TMP: dir, npm_config_registry: base, npm_config_userconfig: path.join(dir, 'npmrc'), npm_config_update_notifier: 'false', npm_config_fetch_retries: '0' };
    tested = await pack(root, path.join(dir, 'a'));
    // same name, same version, one changed line
    const alt = path.join(dir, 'alt'); fs.cpSync(root, alt, { recursive: true }); fs.writeFileSync(path.join(alt, 'index.js'), 'module.exports = "swapped";\n');
    other = await pack(alt, path.join(dir, 'b'));
  }, 120_000);
  afterAll(async () => { await new Promise((ok) => (server ? server.close(ok) : ok())); if (dir) fs.rmSync(dir, { recursive: true, force: true }); });

  it('the tested package published unchanged passes, installs, and carries the tested bytes', async () => {
    reg = { integrityOf: tested, bytes: tested };
    const r = await verify();
    expect(r.out).toContain('integrity      = match'); expect(r.out).toContain('All release checks passed'); expect(r.status).toBe(0);
    const i = await install('ok'); expect(i.err).not.toContain('EINTEGRITY'); expect(i.status).toBe(0);
    expect(fs.readFileSync(i.file, 'utf8')).toContain('"tested"');
  }, 120_000);
  it('UVE-P2:L647 UVE-P2:L649 another tarball under the same name and version is detected and never reported as passed', async () => {
    reg = { integrityOf: other, bytes: other };
    const r = await verify();
    expect(r.out).toContain(`npm registry   = ${V}`); // name and version alone look right
    expect(r.out).toContain(`registry ${sri(other)} != local pack ${sri(tested)}`);
    expect(r.err).toContain('tarball integrity does not match this candidate');
    expect(r.out).not.toContain('All release checks passed'); expect(r.status).toBe(1);
  }, 120_000);
  it('a registry that advertises the tested hash but serves other bytes installs nothing', async () => {
    reg = { integrityOf: tested, bytes: other };
    const i = await install('swapped');
    expect(i.status).not.toBe(0); expect(i.err).toContain('EINTEGRITY'); expect(fs.existsSync(i.file)).toBe(false);
  }, 120_000);
  it('UVE-P2:L601 a version that is not available, or not the one users get, is refused', async () => {
    reg = { integrityOf: tested, bytes: tested, latest: '9.8.6' };
    const old = await verify(); expect(old.status).toBe(1); expect(old.out).not.toContain('All release checks passed');
    await new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
    const down = await verify(); server = null;
    expect(down.err).toContain('registry version <unavailable>'); expect(down.status).toBe(1);
  }, 120_000);
});
