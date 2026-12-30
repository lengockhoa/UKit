// `ukit mission plan reconcile` may call a publish absent only when the registry says so.
// A real `npm` process runs against a local HTTP registry (or a closed port); npm is never stubbed.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { probeRegistryDestination, reconcile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const PKG = 'ukit-registry-state-fixture';
let dir; let server; let base;

// The probe is synchronous, so the registry must live in its own process.
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-registry-state-'));
  const src = `const http=require('http');http.createServer((q,r)=>{const j=(c,b)=>{r.writeHead(c,{'content-type':'application/json'});r.end(JSON.stringify(b))};
    if(q.url.startsWith('/deny/'))return j(401,{error:'auth'});
    if(q.url.startsWith('/down/'))return j(503,{error:'down'});
    if(q.url.startsWith('/ok/${PKG}'))return j(200,{name:'${PKG}','dist-tags':{latest:'1.0.0'},versions:{'1.0.0':{name:'${PKG}',version:'1.0.0',dist:{tarball:'http://x/x.tgz',shasum:'0'}}}});
    j(404,{error:'not_found'})}).listen(0,'127.0.0.1',function(){console.log(this.address().port)})`;
  server = spawn(process.execPath, ['-e', src], { stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve) => server.stdout.once('data', (d) => resolve(String(d).trim())));
  base = `http://127.0.0.1:${port}`;
});
afterAll(() => { server?.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

function withRegistry(url, fn) {
  const set = { npm_config_registry: url, npm_config_fetch_retries: '0', npm_config_cache: path.join(dir, 'cache'), npm_config_userconfig: path.join(dir, 'none') };
  const old = Object.fromEntries(Object.keys(set).map((k) => [k, process.env[k]]));
  Object.assign(process.env, set);
  try { return fn(); } finally { for (const [k, v] of Object.entries(old)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}
const probe = (url, v = '1.0.0') => withRegistry(url, () => probeRegistryDestination(`${PKG}@${v}`));
const closedPort = () => new Promise((resolve) => { const s = http.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

describe('registry destination state', () => {
  it('reports a served version as present', () => {
    expect(probe(`${base}/ok/`)).toMatchObject({ consulted: true, exists: true });
  });
  it('reports an unknown version or package as absent', () => {
    expect(probe(`${base}/ok/`, '9.9.9')).toMatchObject({ consulted: true, exists: false });
    expect(probe(`${base}/none/`)).toMatchObject({ consulted: true, exists: false });
  });
  it('reports auth, server and connection failures as unknown', async () => {
    expect(probe(`${base}/deny/`).consulted).toBe(false);
    expect(probe(`${base}/down/`).consulted).toBe(false);
    expect(probe(`http://127.0.0.1:${await closedPort()}/`)).toMatchObject({ consulted: false, why: expect.stringContaining('ECONNREFUSED') });
  });
  it('reconcile never calls an unreachable publish absent, and never disputes the release record', async () => {
    const st = { releases: [{ version: '1.0.0' }], jobs: [], mutations: [{ id: 'm1', action: 'npm publish', target: PKG, status: 'unknown' }] };
    const run = (url) => withRegistry(url, () => reconcile(st, { version: '1.0.0', destination: { packageName: PKG, registry: probeRegistryDestination } }));
    const offline = run(`http://127.0.0.1:${await closedPort()}/`);
    expect(offline.mismatches).toHaveLength(1);
    expect(offline.actions).toEqual([expect.stringContaining('run ukit mission plan receipt m1 success|absent')]);
    const absent = run(`${base}/none/`);
    expect(absent.mismatches).toHaveLength(2);
    expect(absent.actions.join(' ')).toContain('the destination lacks the effect');
  });
});
