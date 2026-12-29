import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDecisionClient } from '../../src/decision/client.js';
import { requestBatch } from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const answer = JSON.stringify({ model: 'served-model', choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [{ id: '1', type: 'function', function: { name: 'decide', arguments: '{"k":"a"}' } }] } }] });
const batch = { statePacket: { a: 1 }, questions: [{ decisionKey: 'k', kind: 'choice', instruction: 'pick', candidates: ['a', 'b'] }], deadlineMs: 20000 };

let dir;
let server;
let requests;
let respond;
let options;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-decision-body-'));
  requests = 0;
  server = http.createServer((req, res) => { req.resume(); req.on('end', () => { requests += 1; respond(res); }); });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  options = { config: {}, projectRoot: dir, homeDir: dir, env: { UKIT_DECISION_BASE_URL: `http://127.0.0.1:${server.address().port}`, UKIT_DECISION_API_KEY: 'k' } };
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => { server.close(resolve); });
  fs.rmSync(dir, { recursive: true, force: true });
});

const cutOff = (res) => {
  res.writeHead(200, { 'content-type': 'application/json', 'content-length': answer.length });
  res.write(answer.slice(0, 40), () => res.socket.destroy());
};
const whole = (res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(answer); };

describe.each([
  ['client', () => { const c = createDecisionClient(options); return () => c.requestBatch(batch); }],
  ['installed script', () => () => requestBatch(batch, options)],
])('gateway body handling: %s', (_name, make) => {
  it('asks once more when the connection is lost in the middle of the answer', async () => {
    respond = (res) => (requests === 1 ? cutOff(res) : whole(res));
    expect((await make()()).status).toBe('accepted');
    expect(requests).toBe(2);
  });

  it('reports a transport error and opens the circuit when every answer is cut off', async () => {
    respond = cutOff;
    const ask = make();
    expect(await ask()).toMatchObject({ status: 'unavailable', fallbackCode: 'transport-error' });
    await ask();
    await ask();
    const before = requests;
    expect((await ask()).fallbackCode).toBe('circuit-open');
    expect(requests).toBe(before);
  });

  it('keeps the served model name of a chunked answer', async () => {
    const chunk = (delta, finish_reason = null) => `data: ${JSON.stringify({ object: 'chat.completion.chunk', model: 'served-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    respond = (res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(chunk({ role: 'assistant', tool_calls: [{ index: 0, id: '1', type: 'function', function: { name: 'decide', arguments: '{"k":' } }] }));
      res.end(`${chunk({ tool_calls: [{ index: 0, function: { arguments: '"a"}' } }] }, 'tool_calls')}data: [DONE]\n\n`);
    };
    expect(await make()()).toMatchObject({ status: 'accepted', observedModel: 'served-model' });
  });
});
