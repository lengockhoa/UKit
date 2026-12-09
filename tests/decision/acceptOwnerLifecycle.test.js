// V5-03 (reqs 423/427/431): owner-instruction lifecycle end to end with a transport spy (no live gateway).
// (c) late recommendation after STOP is already covered by acceptStopAndGateway.test.js
// ("is applied to the route as data but cannot start any tool, shell, edit or subagent"). 3 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import {
  applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-owner-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const cfgBase = { stage: 'default', enabled: true, timeoutMs: 500, checkpoints: { default: 'm', english: 'e', unknownLanguage: 'a' }, maxStateTokens: { multilingual: 1024, english: 512 }, circuitBreaker: { failureThreshold: 3, cooldownMs: 30000 } };
const env = { UKIT_DECISION_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'k' };
const derive = (promptText, decisionPlane, transport) => deriveTaskRoute({
  rootDir: root, promptText, homeDir: root,
  runtimeConfig: { routing: { routeSchema: { stage: 'default' } }, decisionPlane },
  decisionPlaneOptions: { transport, env },
});
const spy = () => { const t = async () => { t.calls += 1; throw new Error('spy: no model call expected'); }; t.calls = 0; return t; };

describe('owner lifecycle', () => {
  it('routine explicit owner instruction (decision plane off) routes end to end with zero model calls', async () => {
    const t = spy();
    const r = await derive('fix the typo in the readme', { ...cfgBase, stage: 'off' }, t);
    expect(r.routeSummary).toBeTruthy();
    expect(t.calls).toBe(0);
  });

  it('accept path: pending recommendation for an earlier prompt is invalidated by an owner steering prompt', async () => {
    writeAcceptCachedResult(root, 'refactor the parser', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub',
      answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.99, validationStatus: 'valid' }],
    });
    const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
    const out = applyRouteDecisionAccept({
      rootDir: root, config: { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } },
      routeSummary: rs, promptText: 'stop, instead rename the config flag',
    });
    await out.logged;
    expect(out.applied).toBe(false);
    expect(rs.intent.kind).toBe('mutation');
  });

  it('full route derivation after steering: stale cached answer for the old prompt is not applied', async () => {
    writeAcceptCachedResult(root, 'refactor the parser', {
      status: 'accepted', contractVersion: 'c1', observedModel: 'stub',
      answers: [{ decisionKey: ACCEPT_KEY, value: 'delivery', confidence: 0.99, validationStatus: 'valid' }],
    });
    const t = spy();
    const r = await derive('fix the typo in the readme', { ...cfgBase, accept: { enabled: true } }, t);
    expect(r.routeSummary.intent?.kind).not.toBe('delivery');
    expect(r.routeSummary.decisionPlane?.accept?.applied).not.toBe(true);
  });
});
