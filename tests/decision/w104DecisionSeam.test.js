// @test-size small
// V5-03 decision seam: runtime decider turns advice into a selected operation, falls back with a visible
// code on every failure, sends a bounded packet, and the src adapters are the shipped canonical modules.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as srcAccept from '../../src/decision/accept.js';
import * as canonAccept from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import * as srcLease from '../../src/decision/lease.js';
import * as canonLease from '../../template_project/.claude/ukit/runtime/decision-lease.mjs';
import { createRuntimeDecider, RUNTIME_DECISIONS } from '../../src/decision/runtimeDecide.js';
import { buildStatePacket, redactStatePacket, assertStateBudget } from '../../src/decision/statePacket.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const KEY = 'runtime.stall_action.v1';
const item = (extra = {}) => ({ action: 'model_decision', decisionKey: KEY, reason: 'stalled', eventType: 'timeout', batchId: 'b-1', ...extra });
const clientOf = (result) => {
  const calls = [];
  return { calls, requestBatch: async (req) => { calls.push(req); if (result instanceof Error) throw result; return result; } };
};
const good = (value, extra = {}) => ({ status: 'accepted', batchId: 'b-1', checkpoint: 'cp-9', requestFingerprint: 'fp-1', answers: [{ decisionKey: KEY, validationStatus: 'valid', value, ...extra }] });

describe('V5-03 decision advice reaches a selected operation', () => {
  // V5-03 #241
  it('a valid model answer becomes the selected action while a failed call selects the conservative fallback', async () => {
    const ok = await createRuntimeDecider({ client: clientOf(good('request_nudge')) }).decide(item());
    expect(ok).toMatchObject({ decidedBy: 'model', action: 'request_nudge', value: 'request_nudge' });
    const bad = await createRuntimeDecider({ client: clientOf({ status: 'timeout' }) }).decide(item());
    expect(bad).toMatchObject({ decidedBy: 'fallback', action: 'continue_observe', code: 'timeout' });
    expect(ok.action).not.toBe(bad.action);
  });

  // V5-03 #281
  it('the question offered to the model carries only the registered candidate actions for the evidence kind', async () => {
    const client = clientOf(good('continue_observe'));
    await createRuntimeDecider({ client }).decide(item());
    const q = client.calls[0].questions[0];
    const reg = RUNTIME_DECISIONS.find((d) => d.decisionKey === KEY);
    expect(q.candidates).toEqual(reg.candidates);
    expect(q.decisionKey).toBe(KEY);
    expect(client.calls[0].boundary).toBe('runtime');
  });

  // V5-03 #299
  it('the request and terminal result capture the batch, inputs, checkpoint and fingerprint', async () => {
    const client = clientOf(good('escalate', { confidence: 0.9 }));
    const r = await createRuntimeDecider({ client }).decide(item({ nodeId: 'n1' }));
    expect(client.calls[0].batchId).toBe('b-1');
    expect(client.calls[0].statePacket).toMatchObject({ decisionKey: KEY, reason: 'stalled', eventType: 'timeout', nodeId: 'n1' });
    expect(r).toMatchObject({ batchId: 'b-1', checkpoint: 'cp-9', requestFingerprint: 'fp-1', confidence: 0.9 });
  });

  // V5-03 #295
  it('injected failures of every kind resolve to a fallback and never throw', async () => {
    const cases = [
      [new Error('boom'), 'invalid'],
      [{ status: 'timeout' }, 'timeout'],
      [{ status: 'abstained' }, 'abstained'],
      [{ status: 'unavailable' }, 'unavailable'],
      [{ status: 'unsupported' }, 'unavailable'],
      [{ status: 'blocked-sensitive' }, 'invalid'],
      [{ status: 'accepted', answers: [] }, 'invalid'],
      [good('escalate', { confidence: 0.01 }), 'low_confidence'],
    ];
    for (const [res, code] of cases) {
      const r = await createRuntimeDecider({ client: clientOf(res) }).decide(item());
      expect(r, code).toMatchObject({ decidedBy: 'fallback', code });
    }
  });

  // V5-03 #293
  it('an unregistered key is never sent and the diagnostic code names why', async () => {
    const client = clientOf(good('x'));
    const r = await createRuntimeDecider({ client }).decide(item({ decisionKey: 'runtime.unknown.v1' }));
    expect(client.calls).toHaveLength(0);
    expect(r).toMatchObject({ decidedBy: 'fallback', code: 'invalid', action: 'escalate' });
  });

  // V5-03 #241
  it('items that are not model decisions pass through without a gateway call', async () => {
    const client = clientOf(good('x'));
    const local = { action: 'continue_observe', decisionKey: KEY };
    expect(await createRuntimeDecider({ client }).decide(local)).toBe(local);
    expect(client.calls).toHaveLength(0);
  });
});

describe('V5-03 decision input is bounded and gated before transport', () => {
  // V5-03 #281
  it('the state packet drops non-whitelisted fields such as prompts and paths', () => {
    const p = buildStatePacket({ taskClass: 'bug', prompt: 'secret prompt', path: '/etc/passwd', diff: '+x', summary: 's' });
    expect(Object.keys(p).sort()).toEqual(['stateVersion', 'summary', 'taskClass']);
  });

  // V5-03 #295
  it('a secret in the packet is blocked with labels only and an oversize packet throws state-too-large', () => {
    const secret = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');
    const r = redactStatePacket(buildStatePacket({ summary: `key ${secret}` }));
    expect(r.status).toBe('blocked-sensitive');
    expect(JSON.stringify(r)).not.toContain(secret);
    expect(Array.isArray(r.labels)).toBe(true);
    expect(() => assertStateBudget({ a: 'z'.repeat(4000) }, 'english')).toThrow(/state-too-large/);
    expect(() => assertStateBudget({ summary: 'ok' }, 'english')).not.toThrow();
  });
});

describe('V5-03 adapters resolve to the canonical shipped implementation', () => {
  // V5-03 #254
  // V5-03 #300
  // V5-02 #445
  it('the src decision adapters re-export the identical functions of the template_project modules', () => {
    expect(srcAccept.decideAcceptance).toBe(canonAccept.decideAcceptance);
    expect(srcAccept.resolveAcceptPolicy).toBe(canonAccept.resolveAcceptPolicy);
    for (const k of Object.keys(canonLease)) expect(srcLease[k], k).toBe(canonLease[k]);
    expect(fs.readFileSync(path.join(ROOT, 'src/decision/accept.js'), 'utf8')).toMatch(/export \* from '\.\.\/\.\.\/template_project\/\.claude\/ukit\/index\/decision-accept\.mjs'/);
  });

  // V5-03 #290
  it('the package files list ships both the src adapter and the canonical template module', () => {
    const files = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).files;
    expect(files).toContain('src/');
    expect(files).toContain('template_project/');
    // heldOutEval.js only scores the model for a maintainer script; nothing installed loads it.
    const excluded = files.filter((f) => f.startsWith('!') && f !== '!src/decision/heldOutEval.js');
    expect(excluded.some((f) => /decision-accept|decision-lease|src\/decision/.test(f))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'template_project/.claude/ukit/index/decision-accept.mjs'))).toBe(true);
  });
});
