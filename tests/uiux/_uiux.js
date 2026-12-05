// Shared helpers for uiux tests: tmp project, CLI runner, local fixture server.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { main } from '../../template_project/.claude/ukit/uiux/uiux.mjs';
import { discoverBrowserCapabilities } from '../../template_project/.claude/ukit/uiux/browser.mjs';

export const FIXDIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export function tmpProject(files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uiux-t-')));
  for (const [p, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), c); }
  return { root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
export async function run(root, args, env = {}) {
  let out = ''; const code = await main([...args, '--root', root], { cwd: root, env: { ...process.env, ...env }, stdout: (s) => { out += s; } });
  let json = null; if (args.includes('--json')) { try { json = JSON.parse(out); } catch { /* not json */ } }
  return { code, out, json };
}
export const chromiumPath = () => { const c = discoverBrowserCapabilities(os.tmpdir(), process.env); return c.canRender ? c.chromium.path : null; };
export async function serveFixtures(extra = {}) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/redirect') { res.writeHead(302, { location: 'http://example.invalid/' }); return res.end(); }
    const name = u.pathname.slice(1) || 'poor.html'; const f = path.join(FIXDIR, path.basename(name));
    if (extra[name]) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(extra[name]); }
    if (fs.existsSync(f)) { const ct = { '.css': 'text/css', '.js': 'text/javascript' }[path.extname(f)] ?? 'text/html'; res.writeHead(200, { 'content-type': ct }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end('nf');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}
