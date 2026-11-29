// In-process provider stub on 127.0.0.1 (never the real gateway) shared by the failure-matrix tests.
import http from 'node:http';

// Synthetic key (assembled so no vendor-shaped literal sits in source).
export const SYNTH_KEY = ['sk', 'test', 'SYNTHETIC', '0'.repeat(22)].join('-');

const servers = new Set();

// handler(req, res, body, n) -> may return a promise; n is the 1-based request number.
export async function startStub(handler) {
  const stub = { reqs: [], handler, url: '', port: 0, server: null };
  stub.server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      let body = null;
      try { body = JSON.parse(raw); } catch { /* keep null */ }
      stub.reqs.push({ method: req.method, url: req.url, headers: req.headers, raw, body });
      try { await stub.handler(req, res, body, stub.reqs.length); } catch { res.destroy(); }
    });
  });
  await new Promise((r) => stub.server.listen(0, '127.0.0.1', r));
  stub.port = stub.server.address().port;
  stub.url = `http://127.0.0.1:${stub.port}`;
  servers.add(stub.server);
  return stub;
}

export async function stopAllStubs() {
  for (const s of servers) {
    s.closeAllConnections?.();
    await new Promise((r) => s.close(r));
  }
  servers.clear();
}

// A port that nothing listens on (bind, then release).
export async function deadPort() {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  return port;
}

export const json = (res, obj, status = 200, type = 'application/json') => {
  res.statusCode = status;
  res.setHeader('content-type', type);
  res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
};

// Abrupt reset after headers + a partial body were flushed.
export function resetMidResponse(res) {
  res.writeHead(200, { 'content-type': 'application/json', 'content-length': '5000' });
  res.write('{"data":[{"index":0,');
  setImmediate(() => res.socket?.destroy());
}
