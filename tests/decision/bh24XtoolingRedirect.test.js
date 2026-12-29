import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { createDecisionClient } from '../../src/decision/client.js';
import { probeGateway } from '../../src/core/gatewayProbe.js';
import * as hook from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const servers = [];
const dirs = [];
afterEach(async () => {
  for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise((r) => s.close(r)); }
  for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  servers.push(server);
  server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
});

async function redirectingGateway() {
  const reached = [];
  const other = await listen((req, res) => { reached.push(req.headers); req.resume(); res.end('{}'); });
  const gateway = await listen((req, res) => {
    req.resume();
    req.on('end', () => { res.writeHead(307, { location: `${other}/x` }); res.end(); });
  });
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-redirect-'));
  dirs.push(home);
  const env = { UKIT_DECISION_BASE_URL: `${gateway}/v1/`, UKIT_DECISION_API_KEY: 'fake-key', UKIT_DECISION_SCHEME: 'api-key' };
  return { reached, gateway, home, env };
}

const batch = { statePacket: { goal: 'x' }, questions: [{ decisionKey: 'q', kind: 'choice', instruction: 'pick', candidates: ['a', 'b'] }], deadlineMs: 5000 };

describe('a redirecting gateway never receives the key or the state elsewhere', () => {
  it('decision client', async () => {
    const { reached, home, env } = await redirectingGateway();
    const client = createDecisionClient({ env, homeDir: home, projectRoot: home });
    expect(await client.requestBatch(batch)).toMatchObject({ status: 'unsupported', fallbackCode: 'endpoint-rejected', httpStatus: 307 });
    expect(await client.healthProbe()).toMatchObject({ status: 'unavailable', httpStatus: 307 });
    expect(reached).toEqual([]);
  });

  it('shipped decision script', async () => {
    const { reached, home, env } = await redirectingGateway();
    const options = { env, homeDir: home, projectRoot: home };
    expect(await hook.requestBatch(batch, options)).toMatchObject({ status: 'unsupported', fallbackCode: 'endpoint-rejected', httpStatus: 307 });
    expect(await hook.runHealthProbe(options)).toMatchObject({ status: 'unavailable', httpStatus: 307 });
    expect(reached).toEqual([]);
  });

  it('gateway probe', async () => {
    const { reached, gateway } = await redirectingGateway();
    const report = await probeGateway({ baseUrl: gateway, apiKey: 'fake-key', env: {}, timeoutMs: 5000 });
    expect([report.streaming.error, report.nonStreaming.error]).toEqual(['HTTP 307', 'HTTP 307']);
    expect(reached).toEqual([]);
  });
});

describe('the one redirect a sender follows', () => {
  const answer = (status, location) => ({ status, headers: { get: () => location }, body: { cancel: async () => {} } });
  async function sent(from, status, location) {
    const urls = [];
    await hook.fetchWithOwnRedirect(async (url, init) => { urls.push(url); expect(init.redirect).toBe('manual'); return answer(urls.length === 1 ? status : 307, location); }, from, {});
    return urls.slice(1);
  }

  it.each([
    ['http://gw.test/v1', 308, 'https://gw.test/v1', ['https://gw.test/v1']],
    ['http://gw.test:8080/v1', 307, '/v1/', ['http://gw.test:8080/v1/']],
    ['https://gw.test/v1', 307, 'http://gw.test/v1', []],
    ['https://gw.test/v1', 307, 'https://other.test/v1', []],
    ['https://gw.test/v1', 308, 'https://gw.test:8443/v1', []],
    ['http://gw.test:8080/v1', 308, 'https://gw.test:8080/v1', []],
    ['https://gw.test/v1', 301, '/v1/', []],
  ])('from %s on %i to %s', async (from, status, location, expected) => {
    expect(await sent(from, status, location)).toEqual(expected);
  });

  it('says to set the final URL when it does not follow', async () => {
    const { home, env } = await redirectingGateway();
    const client = createDecisionClient({ env, homeDir: home, projectRoot: home });
    expect((await client.requestBatch(batch)).hint).toContain('final URL');
  });
});
