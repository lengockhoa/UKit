// v4 M3: decision results carry the typed contract version and the model id the
// gateway reports it served (observed), never the requested alias; absent → UNKNOWN.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDecisionClient } from '../../src/decision/client.js';
import * as src from '../../src/decision/protocol.js';
import * as shipped from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: { default: 'unic-decision/m', english: 'unic-decision/e', unknownLanguage: 'unic-decision/a' },
    timeoutMs: 200,
    maxStateTokens: { multilingual: 1024, english: 512 },
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30_000 },
  },
};
const QUESTIONS = [{ decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick.', candidates: ['fix', 'docs'] }];

function response(model) {
  const body = {
    choices: [{
      finish_reason: 'tool_calls',
      message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'route.intent-kind.v1', arguments: JSON.stringify({ value: 'fix', probabilities: { fix: 0.9, docs: 0.1 } }) } }] },
    }],
  };
  if (model !== undefined) body.model = model;
  return { ok: true, status: 200, json: async () => body };
}

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-obs-model-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

async function run(model) {
  const client = createDecisionClient({
    config: CONFIG,
    transport: async () => response(model),
    projectRoot: tmp,
    homeDir: tmp,
    env: { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' },
  });
  return client.requestBatch({ batchId: 'b1', boundary: 'preflight', statePacket: { stateVersion: 1, taskClass: 'fix' }, questions: QUESTIONS });
}

describe('decision observed model + contract version', () => {
  it('records the served model id from the response', async () => {
    const r = await run('gpt-6-luna');
    expect(r.status).toBe('accepted');
    expect(r.observedModel).toBe('gpt-6-luna');
    expect(r.contractVersion).toBe(src.DECISION_CONTRACT_VERSION);
    expect(r.checkpoint).not.toBe(r.observedModel);
  });

  it.each([[undefined], [''], ['   '], [42], [null]])('reports UNKNOWN when the response has no usable model (%p)', async (model) => {
    const r = await run(model);
    expect(r.observedModel).toBe('UNKNOWN');
  });

  it('shipped runtime twin exposes the same contract version and observation rule', () => {
    expect(shipped.DECISION_CONTRACT_VERSION).toBe(src.DECISION_CONTRACT_VERSION);
    for (const body of [{ model: 'gpt-6-luna' }, { model: ' x ' }, {}, null, { model: 7 }, { model: 'y'.repeat(300) }]) {
      expect(shipped.observedModelOf(body)).toBe(src.observedModelOf(body));
    }
    expect(src.observedModelOf({ model: 'y'.repeat(300) })).toHaveLength(128);
  });
});
