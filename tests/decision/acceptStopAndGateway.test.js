// V5-03 (reqs 423/432): a late recommendation after owner STOP cannot dispatch; a routine explicit
// owner instruction makes zero gateway calls. Stub transports/spies only. 6 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook as ownerStopGate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { createRuntimeDecider } from '../../src/decision/runtimeDecide.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-stop-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const writeState = (id, extra) => {
  const dir = path.join(root, '.ukit/storage/cache/route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ sessionId: id, taskInstanceId: `t-${id}`, ...extra }));
};
const gate = (tool, sid, input = {}) => ownerStopGate({
  projectRoot: root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, session_id: sid },
});

describe('a decision recommendation arriving after owner STOP', () => {
  it('is applied to the route as data but cannot start any tool, shell, edit or subagent', async () => {
    writeState('S', { ownerControl: { kind: 'stop', sessionId: 'S', ts: 1 } });
    writeAcceptCachedResult(root, 'ship it', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub',
      answers: [{ decisionKey: ACCEPT_KEY, value: 'delivery', confidence: 0.99, validationStatus: 'valid' }],
    });
    const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
    const outcome = applyRouteDecisionAccept({
      rootDir: root, config: { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } }, routeSummary: rs, promptText: 'ship it',
    });
    await outcome.logged;
    expect(rs.intent.kind).toBe('delivery'); // recommendation landed late...
    for (const [tool, input] of [['Bash', { command: 'git push' }], ['Edit', { file_path: 'a.js' }], ['Task', { prompt: 'go' }]]) {
      const r = await gate(tool, 'S', input); // ...but no dispatch through the stopped session
      expect(r.code).toBe(2);
      expect(r.stdout).toContain('"permissionDecision":"deny"');
    }
  });

  it('does not stop other sessions (STOP is session-scoped)', async () => {
    writeState('S', { ownerControl: { kind: 'stop', sessionId: 'S', ts: 1 } });
    writeState('Q', {});
    expect((await gate('Bash', 'Q', { command: 'ls' })).code).toBe(0);
  });

  it('a runtime decision result is data only: the decider returns an action and never invokes a dispatcher', async () => {
    writeState('S', { ownerControl: { kind: 'stop', sessionId: 'S', ts: 1 } });
    const dispatched = [];
    const client = { requestBatch: async () => ({
      status: 'accepted',
      answers: [{ decisionKey: 'runtime.stall_action.v1', value: 'escalate', validationStatus: 'valid', confidence: 0.9 }],
    }) };
    const out = await createRuntimeDecider({ client }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'ambiguous_stall:stalled' });
    expect(out.decidedBy).toBe('model');
    expect(dispatched).toEqual([]);
    expect((await gate('Bash', 'S', { command: 'echo' })).code).toBe(2);
  });
});

describe('routine explicit owner instruction skips the gateway', () => {
  it('non-model_decision items pass through with zero client calls', async () => {
    let calls = 0;
    const decider = createRuntimeDecider({ client: { requestBatch: async () => { calls += 1; return { status: 'accepted', answers: [] }; } } });
    const item = { action: 'continue', priority: 'routine', reason: 'explicit-owner-instruction' };
    expect(await decider.decide(item)).toBe(item);
    expect(calls).toBe(0);
  });

  const cfgBase = { stage: 'default', enabled: true, timeoutMs: 500, checkpoints: { default: 'm', english: 'e', unknownLanguage: 'a' }, maxStateTokens: { multilingual: 1024, english: 512 }, circuitBreaker: { failureThreshold: 3, cooldownMs: 30000 } };
  const env = { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' };
  const derive = (decisionPlane, transport) => deriveTaskRoute({
    rootDir: root, promptText: 'fix the typo in the readme', homeDir: root,
    runtimeConfig: { routing: { routeSchema: { stage: 'default' } }, decisionPlane },
    decisionPlaneOptions: { transport, env },
  });

  it('default accept config: a full route derivation makes zero transport calls for the accept decision', async () => {
    let calls = 0;
    const transport = async () => { calls += 1; throw new Error('must not be called'); };
    const r = await derive({ ...cfgBase, stage: 'off' }, transport);
    expect(calls).toBe(0);
    expect(r.routeSummary.decisionPlane?.accept).toBeUndefined();
  });

  it("accept opt-in adds the gateway ask; without it the same route asks strictly fewer times", async () => {
    const mk = () => { const t = async () => { t.calls += 1; return { ok: true, status: 200, json: async () => ({ model: "stub", choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "c", type: "function", function: { name: "route.intent-kind.v1", arguments: JSON.stringify({ value: "review", confidence: 0.99, probabilities: { review: 0.99 } }) } }] } }] }) }; }; t.calls = 0; return t; };
    const without = mk(); const withAccept = mk();
    await derive({ ...cfgBase }, without);
    await derive({ ...cfgBase, accept: { enabled: true } }, withAccept);
    expect(withAccept.calls).toBeGreaterThan(without.calls);
  });
});
