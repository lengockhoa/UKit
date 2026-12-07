// Shared harness for CLI/e2e tests: realistic multi-language fixture + local fake intel server (loopback only).
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { git } from './_fixture.js';
import { cloneTree } from '../helpers/fastFixture.js';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';

const AK = `AK${'IAIOSFODNN7EXAMPLE'}`;
export const FIX = {
  'package.json': '{"name":"shop","version":"1.0.0","dependencies":{"rsc-pkg":"19.0.0"}}\n',
  'package-lock.json': JSON.stringify({ name: 'shop', lockfileVersion: 3, packages: { '': { name: 'shop', dependencies: { 'rsc-pkg': '19.0.0' } }, 'node_modules/rsc-pkg': { version: '19.0.0' } } }),
  'src/core/engine.js': 'export function settle(a, r) {\n  return a * r;\n}\n',
  'src/routes/user.js': 'export function run(req) {\n  return eval(req.query.code);\n}\n',
  'src/routes/key.js': `export const KEY = "${AK}";\n`,
  'src/pricing/calc.js': 'export function price(b, d) {\n  return b - d - d;\n}\n',
  'app/main.py': 'import os\n\ndef hello():\n    return os.getenv("X")\n',
  'web/index.php': '<?php\necho htmlspecialchars($_GET["q"]);\n',
  'Dockerfile': 'FROM node:22\nUSER node\n',
  'tests/user.test.js': 'it("x", () => {});\n',
  '.gitignore': 'node_modules\n',
};
export const REGISTRY = { version: 1, protected: ['src/core/**'], businessLogic: ['src/pricing/**'], unprotected: ['src/routes/**'], confirmedBy: 'owner', confirmedAt: '2026-12-01' };
const j = (res, o, c = 200) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
const ADV = { id: 'GHSA-rsc0-0001-aaaa', aliases: ['CVE-2099-0001'], modified: '2026-01-01T00:00:00Z', summary: 'RCE in rsc-pkg', affected: [{ package: { ecosystem: 'npm', name: 'rsc-pkg' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '19.0.1' }] }] }] };

export async function startIntel() {
  const st = { hits: 0, advisories: { 'pkg:npm/rsc-pkg@19.0.0': [] }, fail: false, remoteHosts: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); st.hits++;
    if (st.fail) return j(res, {}, 500);
    const body = []; req.on('data', (c) => body.push(c));
    req.on('end', () => {
      if (u.pathname === '/osv/v1/querybatch') { const q = JSON.parse(Buffer.concat(body).toString() || '{"queries":[]}'); return j(res, { results: q.queries.map((x) => ({ vulns: (st.advisories[x.package.purl] ?? []).map((id) => ({ id, modified: '2026-01-01T00:00:00Z' })) })) }); }
      if (u.pathname.startsWith('/osv/v1/vulns/')) return decodeURIComponent(u.pathname.split('/').pop()) === ADV.id ? j(res, ADV) : j(res, {}, 404);
      if (u.pathname === '/kev.json') return j(res, { vulnerabilities: [] });
      if (u.pathname === '/epss') return j(res, { data: [] });
      if (u.pathname.startsWith('/eol/')) return j(res, []);
      if (u.pathname === '/nvd') return j(res, { totalResults: 0, vulnerabilities: [] });
      return j(res, {}, 404);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.UKIT_SECURITY_INTEL_BASEURL = `http://127.0.0.1:${server.address().port}`;
  st.publish = () => { st.advisories['pkg:npm/rsc-pkg@19.0.0'] = [ADV.id]; };
  st.close = async () => { delete process.env.UKIT_SECURITY_INTEL_BASEURL; await new Promise((r) => server.close(r)); };
  return st;
}

// Golden git repo per fixture key (built once per process with real git), cloned copy-on-write per project.
// A clone keeps .git, so each project still has its own real repository; paths are not embedded in git objects.
const goldens = new Map();
process.on('exit', () => { for (const g of goldens.values()) fs.rmSync(g, { recursive: true, force: true }); });
function golden(registry, extra) {
  const key = JSON.stringify([registry, extra]);
  if (goldens.has(key)) return goldens.get(key);
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sec-gold-')));
  git(root, 'init', '-q', '-b', 'main'); git(root, 'config', 'user.email', 't@t'); git(root, 'config', 'user.name', 't');
  for (const [p, c] of Object.entries({ ...FIX, ...extra })) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), c); }
  if (registry) { fs.mkdirSync(path.join(root, '.ukit/security'), { recursive: true }); fs.writeFileSync(path.join(root, '.ukit/security/protected-core.json'), JSON.stringify(registry)); }
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'init');
  goldens.set(key, root);
  return root;
}

export function makeProject({ registry = REGISTRY, extra = {} } = {}) {
  const root = fs.realpathSync(cloneTree(golden(registry, extra), path.join(fs.realpathSync(os.tmpdir()), `sec-cli-${process.pid}-${crypto.randomBytes(6).toString('hex')}`)));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-home-'));
  return { root, home, cleanup: () => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); } };
}

export async function run(p, args, { env = {}, fetchImpl } = {}) {
  let out = '';
  const code = await main(args, { cwd: p.root, homeDir: p.home, env: { ...process.env, ...env }, fetchImpl: fetchImpl ?? globalThis.fetch, stdout: (s) => { out += s; } });
  let json = null; if (args.includes('--json')) { try { json = JSON.parse(out); } catch { /* text */ } }
  return { code, out, json };
}

/** Hash every file except .ukit/storage/security (the only allowed write area). */
export function treeHash(root) {
  const h = crypto.createHash('sha256');
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (r === '.git' || r === '.ukit/storage') continue;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else h.update(`${r}:${fs.readFileSync(path.join(d, e.name)).toString('hex')}\n`);
    }
  };
  walk(root, ''); return h.digest('hex');
}
export const AWS_KEY = AK;
