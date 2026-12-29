// @test-serial: compares how long two page visits take.
import { it, expect } from 'vitest';
import http from 'node:http';
import { tmpProject, run, chromiumPath } from './_uiux.js';

it.skipIf(!chromiumPath())('a page behind a redirect is not waited on until the 10 s network limit', async () => {
  const server = http.createServer((q, s) => { if (q.url === '/') { s.writeHead(302, { location: '/login' }); s.end(); } else { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!doctype html><html lang="en"><title>t</title><main><h1>Login</h1></main></html>'); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r)); const p = tmpProject({ 'package.json': '{}' });
  const time = async (url) => { const t = Date.now(); const r = await run(p.root, ['verify', '--url', `http://127.0.0.1:${server.address().port}${url}`, '--viewports', '1280x800', '--json']); expect(r.json.evidence.screenshots).toHaveLength(1); return Date.now() - t; };
  try { await time('/login'); const direct = await time('/login'); expect(await time('/')).toBeLessThan(direct + 6000); } finally { server.closeAllConnections?.(); server.close(); p.cleanup(); }
}, 90000);
