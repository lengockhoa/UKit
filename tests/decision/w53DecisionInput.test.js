// V5-03 Auto Decision: decision input resolution and the observable effect of the production seam.
// The gateway transport is always a stub; homeDir is an isolated temp dir; no network is reached.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDecisionClient } from '../../src/decision/client.js';
import { buildStatePacket } from '../../src/decision/statePacket.js';
import { runShadowDecisions } from '../../src/decision/shadow.js';

const CONFIG = {
  decisionPlane: {
    enabled: true,
    stage: 'shadow',
    checkpoints: { default: 'unic-decision', english: 'unic-decision', unknownLanguage: 'unic-decision' },
    timeoutMs: 500,
  },
};
const ENV = { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' };
const QUESTION = { decisionKey: 'route.intent-kind.v1', kind: 'choice', instruction: 'Pick the intent kind.', candidates: ['fix', 'feature', 'docs'] };
const batch = (statePacket = { stateVersion: 1, taskClass: 'fix' }) => ({ batchId: 'b-w53', boundary: 'preflight', statePacket, questions: [QUESTION] });

function stub(model = 'gpt-6-luna', args = { 'route.intent-kind.v1': 'fix' }) {
  const calls = [];
  const transport = async (url, init) => {
    calls.push({ url, headers: init.headers, body: init.body });
    return {
      ok: true,
      status: 200,
      json: async () => ({ model, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c', type: 'function', function: { name: 'decide', arguments: JSON.stringify(args) } }] } }] }),
    };
  };
  return { transport, calls };
}

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-w53-in-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const client = (transport, env = ENV) => createDecisionClient({ config: CONFIG, transport, projectRoot: tmp, homeDir: tmp, env });
function writeUserGateway(obj) {
  fs.mkdirSync(path.join(tmp, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(tmp, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify(obj));
}
const lower = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));

describe('V5-03 configured decision capability resolution', () => {
  // V5-03 #43
  it('a user gatewayDecision.json capability is resolved and used with its own key scheme', async () => {
    writeUserGateway({ UKIT_DECISION_BASE_URL: 'https://file.example.test', UKIT_DECISION_API_KEY: 'file-key', UKIT_DECISION_SCHEME: 'api-key' });
    const { transport, calls } = stub();
    const r = await client(transport, { ANTHROPIC_API_KEY: 'anth-secret', ANTHROPIC_AUTH_TOKEN: 'anth-token' }).requestBatch(batch());
    expect(r.status).toBe('accepted');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://file.example.test/v1/chat/completions');
    const h = lower(calls[0].headers);
    expect(h['x-api-key']).toBe('file-key');
    expect(h.authorization).toBeUndefined();
    // the Claude credentials are never forwarded, and the resolved key never leaks into the result
    expect(JSON.stringify(calls[0])).not.toMatch(/anth-secret|anth-token/);
    expect(JSON.stringify(r)).not.toMatch(/file-key/);
  });

  // V5-03 #43
  it('env configuration wins over the file, strips a trailing v1 and uses a bearer token', async () => {
    writeUserGateway({ UKIT_DECISION_BASE_URL: 'https://file.example.test', UKIT_DECISION_API_KEY: 'file-key', UKIT_DECISION_SCHEME: 'api-key' });
    const { transport, calls } = stub();
    await client(transport, { UKIT_DECISION_BASE_URL: 'https://gw.example.test/v1', UKIT_DECISION_API_KEY: 'sek-1' }).requestBatch(batch());
    expect(calls[0].url).toBe('https://gw.example.test/v1/chat/completions');
    const h = lower(calls[0].headers);
    expect(h.authorization).toBe('Bearer sek-1');
    expect(h['x-api-key']).toBeUndefined();
  });

  // V5-03 #43 #250 #296
  it('a missing key makes zero provider calls and stays a visible unconfigured outcome, never a pass', async () => {
    const { transport, calls } = stub();
    const r = await client(transport, { UKIT_DECISION_BASE_URL: 'https://unic.example.test', ANTHROPIC_API_KEY: 'anth-secret' }).requestBatch(batch());
    expect(calls).toHaveLength(0);
    expect(r.status).toBe('unavailable');
    expect(r.fallbackCode).toBe('decision-key-unconfigured');
    expect(r.answers).toEqual([]);
  });
});

describe('V5-03 bounded and bound decision input', () => {
  // V5-03 #86
  it('large source material is bounded to an excerpt and unlisted raw sources are dropped before sending', async () => {
    const packet = buildStatePacket({
      taskClass: 'fix',
      summary: 'x'.repeat(5000),
      evidenceCodes: Array.from({ length: 100 }, (_, i) => `ev-${i}`),
      constraints: ['c'.repeat(500)],
      source: 'RAW-FILE-BODY '.repeat(2000),
    });
    expect(packet.summary).toHaveLength(280);
    expect(packet.evidenceCodes).toHaveLength(24);
    expect(packet.constraints[0]).toHaveLength(64);
    expect(packet.source).toBeUndefined();
    const { transport, calls } = stub();
    const r = await client(transport).requestBatch(batch(packet));
    expect(r.status).toBe('accepted');
    expect(calls[0].body).toContain('x'.repeat(280));
    expect(calls[0].body).not.toContain('x'.repeat(281));
    expect(calls[0].body).not.toContain('RAW-FILE-BODY');
  });

  // V5-03 #82 #93
  it('task, candidates, constraints, evidence and prior decisions reach the request and bind its fingerprint', async () => {
    const base = { taskClass: 'fix', candidateLabels: ['cand-a'], constraints: ['no-billing'], evidenceCodes: ['test-pass'], priorDecisionRefs: ['d-1'] };
    const { transport, calls } = stub();
    const c = client(transport);
    const r0 = await c.requestBatch(batch(buildStatePacket(base)));
    for (const v of ['cand-a', 'no-billing', 'test-pass', 'd-1', '"fix"']) expect(calls[0].body).toContain(v);
    const fp = (fields) => c.requestBatch(batch(buildStatePacket({ ...base, ...fields }))).then((x) => x.requestFingerprint);
    expect(await fp({})).toBe(r0.requestFingerprint);
    expect(await fp({ taskClass: 'feature' })).not.toBe(r0.requestFingerprint);
    expect(await fp({ candidateLabels: ['cand-b'] })).not.toBe(r0.requestFingerprint);
    expect(await fp({ constraints: ['no-auth'] })).not.toBe(r0.requestFingerprint);
    expect(await fp({ evidenceCodes: ['test-fail'] })).not.toBe(r0.requestFingerprint);
  });

  // V5-03 #289 #312
  it('a corrective change to the input triggers a fresh provider check instead of reusing the earlier result', async () => {
    let answer = 'feature';
    const calls = [];
    const transport = async (url, init) => {
      calls.push(init.body);
      const a = answer;
      return { ok: true, status: 200, json: async () => ({ model: 'm', choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'c', type: 'function', function: { name: 'decide', arguments: JSON.stringify({ 'route.intent-kind.v1': a }) } }] } }] }) };
    };
    const c = client(transport);
    const first = await c.requestBatch(batch(buildStatePacket({ taskClass: 'fix', evidenceCodes: ['test-fail'] })));
    answer = 'fix';
    const after = await c.requestBatch(batch(buildStatePacket({ taskClass: 'fix', evidenceCodes: ['test-pass'] })));
    expect(calls).toHaveLength(2);
    expect(after.requestFingerprint).not.toBe(first.requestFingerprint);
    expect(first.answers[0].value).toBe('feature');
    expect(after.answers[0].value).toBe('fix');
  });

  // V5-03 #100
  it('each result keeps the provenance of the model, checkpoint and contract that produced it', async () => {
    const a = await client(stub('gpt-6-luna').transport).requestBatch(batch());
    const b = await client(stub('other-model').transport).requestBatch(batch());
    expect(a).toMatchObject({ observedModel: 'gpt-6-luna', checkpoint: 'unic-decision' });
    expect(b.observedModel).toBe('other-model');
    expect(typeof a.contractVersion).toBe('string');
    expect(a.contractVersion).toBe(b.contractVersion);
    // same input -> same request fingerprint, so the differing model is the only provenance change
    expect(a.requestFingerprint).toBe(b.requestFingerprint);
  });
});

const HOST = { fingerprint: 'h1', lanes: ['local-fix', 'shared-edit'], modelRoles: ['lite', 'code', 'smart'], modelIds: { lite: 'm-lite', code: 'm-code', smart: 'm-smart' }, modelEfforts: { lite: ['low'], code: ['low', 'medium', 'high'], smart: ['low', 'medium', 'high', 'max'] }, verificationDepths: ['sanity', 'targeted', 'impact', 'full'] };
const ROUTE = { intent: { kind: 'mutation' }, execution: { mode: 'local-fix', rigor: null, riskFloor: 'none', modelTier: 'code' }, capabilityPolicy: { required: ['impact'], recommended: ['related-tests'] } };
const PF_ARGS = { 'preflight.execution-lane.v1': 'shared-edit', 'preflight.model-role.v1': 'smart', 'preflight.reasoning-effort.v1': 'max', 'preflight.rigor.v1': 'r3', 'preflight.capabilities.v1': 'required+recommended', 'preflight.verification-depth.v1': 'full', 'preflight.lease.v1': '1' };
function seam(stage, env = ENV) {
  const s = stub('gpt-6-luna', PF_ARGS);
  const run = () => runShadowDecisions({ route: ROUTE, transport: s.transport, hostCapabilities: HOST, config: { decisionPlane: { ...CONFIG.decisionPlane, stage } }, env, homeDir: tmp });
  return { run, calls: s.calls };
}

describe('V5-03 production decision seam has an observable effect', () => {
  // V5-03 #301 #308
  it('stage off makes zero provider calls; an active stage makes exactly one call for the whole preflight', async () => {
    const off = seam('off');
    expect(await off.run()).toBeNull();
    expect(off.calls).toHaveLength(0);
    const sh = seam('shadow');
    const r = await sh.run();
    expect(sh.calls).toHaveLength(1);
    expect(r.receipt.decisionKeys).toHaveLength(7);
    const can = seam('canary');
    const rc = await can.run();
    expect(can.calls).toHaveLength(1);
    expect(rc.preflight.status).toBe('validated');
  });

  // V5-03 #241 #256
  it('canary applies the advised lane, role and effort while shadow only records them', async () => {
    const sh = await seam('shadow').run();
    const can = await seam('canary').run();
    // shadow: observation only, the deterministic route is untouched
    expect(sh.preflight).toBeNull();
    expect(sh.receipt.agreement.differingKeys).toContain('preflight.execution-lane.v1');
    // canary: the selected operation follows the advice, not the deterministic local-fix/code baseline
    expect(can.preflight).toMatchObject({ status: 'validated', executionLane: 'shared-edit', executionModelRole: 'smart', reasoningEffort: 'max' });
    expect(ROUTE.execution.mode).toBe('local-fix');
  });

  // V5-03 #91 #213
  it('the receipt records trigger, input batch, returned outcome and the side effect on the route', async () => {
    const r = await seam('canary').run();
    expect(r.receipt).toMatchObject({ stage: 'canary', checkpoint: 'unic-decision', outcomeClass: 'accepted', fallbackCode: null });
    expect(r.receipt.batchId).toMatch(/^pf-[0-9a-f]+$/);
    expect(r.receipt.decisionKeys).toContain('preflight.model-role.v1');
    expect(r.receipt.agreement).toMatchObject({ agree: 1, differ: 6, noAnswer: 0 });
    // fallback path: the same seam records why it fell back and which deterministic bundle took effect
    const fb = await seam('canary', { UKIT_DECISION_BASE_URL: 'https://unic.example.test' }).run();
    expect(fb.receipt).toMatchObject({ outcomeClass: 'unavailable', fallbackCode: 'decision-key-unconfigured' });
    expect(fb.preflight).toMatchObject({ status: 'fallback', executionLane: 'local-fix' });
  });

  // V5-03 #319 #250
  it('a missing gateway key keeps the routing observation visibly unavailable with its prerequisite code', async () => {
    const s = seam('canary', {});
    const r = await s.run();
    expect(s.calls).toHaveLength(0);
    expect(r.receipt.outcomeClass).not.toBe('accepted');
    expect(r.receipt.fallbackCode).toBe('decision-key-unconfigured');
    expect(r.preflight.status).toBe('fallback');
  });
});
