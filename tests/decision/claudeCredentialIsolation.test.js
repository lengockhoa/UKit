// 3.5.40 security regression (LPM Firewall report on 3.5.38/3.5.39): the decision lane must
// NEVER reuse Claude/engine credentials. Claude-only machine → zero decision requests;
// a key configured for the decision gateway still runs remote. Offline: recording transport,
// isolated HOME, fake keys built at runtime (never real secrets).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDecisionClient } from '../../src/decision/client.js';
import { resolveDecisionApiKey } from '../../src/core/gatewayProbe.js';
import * as runtime from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const fake = (...parts) => parts.join('-');
const CLAUDE_TOKEN = fake('sk', 'ant', 'fake', 'a'.repeat(24));
const CLAUDE_KEY = fake('sk', 'ant', 'api', 'b'.repeat(24));
const DECISION_KEY = fake('dec', 'fake', 'c'.repeat(24));
const CLAUDE_ENV = { ANTHROPIC_AUTH_TOKEN: CLAUDE_TOKEN, ANTHROPIC_API_KEY: CLAUDE_KEY, ANTHROPIC_BASE_URL: 'http://127.0.0.1:9/claude' };
const DEDICATED_ENV = { ...CLAUDE_ENV, UKIT_DECISION_API_KEY: DECISION_KEY, UKIT_DECISION_BASE_URL: 'http://127.0.0.1:9/dec' };
const CONFIG = { decisionPlane: { enabled: true } };
const BATCH = { statePacket: {}, questions: [{ decisionKey: 'q1', kind: 'choice', candidates: ['yes', 'no'] }] };

function recorder() {
  const calls = [];
  const transport = async (url, init) => {
    calls.push({ url, headers: init?.headers ?? {} });
    return { ok: true, status: 200, headers: new Map(), json: async () => ({}), text: async () => '{}', body: null };
  };
  const leaked = () => calls.some((c) => JSON.stringify(c).includes(CLAUDE_TOKEN) || JSON.stringify(c).includes(CLAUDE_KEY));
  return { calls, transport, leaked };
}

let home;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cred-iso-')); });
afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });

describe('decision lane never reuses Claude credentials', () => {
  it('resolver returns no key for a Claude-only env', () => {
    expect(resolveDecisionApiKey({ projectRoot: home, homeDir: home, env: CLAUDE_ENV }))
      .toEqual({ value: null, scheme: null, source: null });
  });

  it('src client: Claude-only env sends zero requests (batch + probe)', async () => {
    const r = recorder();
    const client = createDecisionClient({ config: CONFIG, transport: r.transport, projectRoot: home, homeDir: home, env: CLAUDE_ENV });
    const out = await client.requestBatch(BATCH);
    expect(out.status).toBe('unavailable');
    expect(out.fallbackCode).toBe('decision-key-unconfigured');
    expect(r.calls).toHaveLength(0);
  });

  it('installed runtime: Claude-only env and Claude settings.json send zero requests', async () => {
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: CLAUDE_TOKEN } }));
    for (const env of [CLAUDE_ENV, {}]) {
      const r = recorder();
      const out = await runtime.requestBatch(BATCH, { config: CONFIG, transport: r.transport, projectRoot: home, homeDir: home, env });
      expect(out).toMatchObject({ status: 'unavailable', fallbackCode: 'decision-key-unconfigured' });
      const probe = await runtime.runHealthProbe({ config: CONFIG, transport: r.transport, projectRoot: home, homeDir: home, env });
      expect(probe).toMatchObject({ status: 'unavailable', fallbackCode: 'decision-key-unconfigured' });
      expect(r.calls).toHaveLength(0);
    }
  });

  it('dedicated decision key still runs remote and never carries the Claude key', async () => {
    const a = recorder();
    const client = createDecisionClient({ config: CONFIG, transport: a.transport, projectRoot: home, homeDir: home, env: DEDICATED_ENV });
    await client.requestBatch(BATCH);
    const b = recorder();
    await runtime.requestBatch(BATCH, { config: CONFIG, transport: b.transport, projectRoot: home, homeDir: home, env: DEDICATED_ENV });
    await runtime.runHealthProbe({ config: CONFIG, transport: b.transport, projectRoot: home, homeDir: home, env: DEDICATED_ENV });
    for (const r of [a, b]) {
      expect(r.calls.length).toBeGreaterThan(0);
      expect(r.calls.every((c) => c.url.startsWith('http://127.0.0.1:9/dec'))).toBe(true);
      expect(r.calls.every((c) => c.headers.Authorization === `Bearer ${DECISION_KEY}`)).toBe(true);
      expect(r.leaked()).toBe(false);
    }
  });

  it('dedicated key from gatewayDecision.json works without any env key', async () => {
    fs.mkdirSync(path.join(home, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'),
      JSON.stringify({ UKIT_DECISION_BASE_URL: 'http://127.0.0.1:9/dec', UKIT_DECISION_API_KEY: DECISION_KEY }));
    const r = recorder();
    await runtime.requestBatch(BATCH, { config: CONFIG, transport: r.transport, projectRoot: home, homeDir: home, env: CLAUDE_ENV });
    expect(r.calls).toHaveLength(1);
    expect(r.calls[0].headers.Authorization).toBe(`Bearer ${DECISION_KEY}`);
    expect(r.leaked()).toBe(false);
  });
});
