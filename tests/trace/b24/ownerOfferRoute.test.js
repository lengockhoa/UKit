// @test-size medium
// Proves: the real route entry (deriveTaskRoute) hands the owner the two-option text on a tie, and nothing on a clear leader. Cases: 1.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deriveTaskRoute } from '../../../src/index/taskRouting.js';

let tmp; let home;
beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b24-offer-route-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-b24-offer-home-'));
  await fs.writeFile(path.join(tmp, 'package.json'), '{"name":"x"}\n');
});
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); await fs.rm(home, { recursive: true, force: true }); });

const env = { ANTHROPIC_BASE_URL: 'https://unic.example.test', UKIT_DECISION_API_KEY: 'token-abc' };
const transportFor = (value, probabilities) => async () => ({
  ok: true, status: 200,
  json: async () => ({ choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [
    { id: 'call_1', type: 'function', function: { name: 'route.intent-kind.v1', arguments: JSON.stringify({ value, confidence: 0.95, probabilities }) } },
  ] } }] }),
});
const route = (transport) => deriveTaskRoute({
  rootDir: tmp, homeDir: home, promptText: 'Fix this writeFileAtomic EACCES bug',
  runtimeConfig: { routing: { routeSchema: { stage: 'default' } }, decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } },
  decisionPlaneOptions: { transport, env },
});

describe('owner is shown the two eligible tradeoffs on a real route', () => {
  it('[b24-284-visible] a tie reaches the owner as two options, recommended first; a clear leader shows none', async () => {
    const tie = await route(transportFor('review', { review: 0.46, investigation: 0.44, mutation: 0.05 }));
    const line = (tie.degradedWarnings ?? []).find((w) => w.includes('equivalent options'));
    expect(line, JSON.stringify(tie.degradedWarnings)).toBe('decision-plane accept: equivalent options, owner picks (Recommended first): review | investigation');
    const clear = await route(transportFor('review', { review: 0.9, investigation: 0.05 }));
    expect((clear.degradedWarnings ?? []).join('\n')).not.toContain('equivalent options');
  });
});
