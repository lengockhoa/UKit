// Gateway rejections expose the received HTTP status as `httpStatus` in BOTH
// the src client and its shipped mirror (unic-decision.mjs); fallbackCode stays.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createDecisionClient } from '../../src/decision/client.js';
import * as mirror from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const QUESTIONS = [{
  decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.',
  candidates: ['informational', 'mutation'],
}];
const batch = () => ({ batchId: 'b1', statePacket: { stateVersion: 1, taskClass: 'fix' }, questions: QUESTIONS });
const env = { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'tok' };
const config = { decisionPlane: { enabled: true, stage: 'shadow', circuitBreaker: { failureThreshold: 100, cooldownMs: 1000 } } };
const status = (s) => async () => ({ ok: false, status: s, text: async () => '{}' });

let tmp;
beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-httpstatus-')); });
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

const runners = {
  src: (transport) => createDecisionClient({ config, transport, projectRoot: tmp, homeDir: tmp, env }).requestBatch(batch()),
  mirror: (transport) => mirror.requestBatch(batch(), { config, transport, projectRoot: tmp, homeDir: tmp, env }),
};

describe.each(Object.keys(runners))('httpStatus on rejections (%s)', (name) => {
  it.each([
    [400, 'endpoint-rejected'], [401, 'auth-rejected'], [403, 'auth-rejected'],
    [404, 'endpoint-rejected'], [422, 'endpoint-rejected'], [413, 'gateway-error'], [503, 'gateway-error'],
  ])('HTTP %i keeps fallbackCode %s and reports httpStatus', async (code, fallback) => {
    const r = await runners[name](status(code));
    expect(r.fallbackCode).toBe(fallback);
    expect(r.httpStatus).toBe(code);
  });

  it('omits httpStatus when no HTTP status was received', async () => {
    const r = await runners[name](async () => { throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); });
    expect(r.fallbackCode).toBe('transport-error');
    expect('httpStatus' in r).toBe(false);
  });
});
