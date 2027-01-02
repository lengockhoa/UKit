// MCP stdio server `ukit-codemode`: tools/call `run` results — status mapping, result text, request facts forwarded.
import { describe, expect, it } from 'vitest';
import { call, harness, statusOf, textOf } from './_server-harness.js';

describe('tools/call results', () => {
  for (const [status, isError] of [['ok', false], ['fallback', false], ['error', true], ['denied', true], ['stopped', true]]) {
    it(`status ${status} -> isError ${isError}`, async () => {
      const reply = await harness({ exec: statusOf(status) }).rpc('tools/call', call());
      expect(reply.result.isError === true).toBe(isError);
      expect(textOf(reply).status).toBe(status);
    });
  }
  it('puts compact JSON of the result contract in one text block', async () => {
    const reply = await harness().rpc('tools/call', call());
    expect(reply.result.content).toHaveLength(1);
    expect(reply.result.content[0].text).toBe(JSON.stringify({ contract: 'ukit.codemode.result/1', status: 'ok', value: 1, session: 'unverified' }));
  });
  it('forwards program, expectedToolCalls and host facts to executeProgram', async () => {
    let seen;
    const { rpc } = harness({ env: { OMP_SESSION_ID: 'sess-1', ANTHROPIC_MODEL: 'm-x' }, exec: async (req) => { seen = req; return { status: 'ok' }; },
      extra: { registry: { observeModel: (o) => ({ key: `k:${o.reportedModel}` }) } } });
    const reply = await rpc('tools/call', call('return 2;', { expectedToolCalls: 5 }));
    expect(seen).toMatchObject({ program: 'return 2;', projectRoot: '/p', sessionId: 'sess-1', integration: 'omp', modelKey: 'k:m-x', taskShape: { expectedToolCalls: 5 } });
    expect(textOf(reply).session).toBeUndefined();
  });
  it('detects the integration from the environment and marks an unknown session', async () => {
    const seen = [];
    for (const env of [{ CLAUDECODE: '1' }, { CODEX_HOME: '/x' }, {}]) {
      await harness({ env, exec: async (req) => { seen.push(req); return { status: 'ok' }; } }).rpc('tools/call', call());
    }
    expect(seen.map((r) => r.integration)).toEqual(['claude-code', 'codex', 'unknown']);
    expect(seen[2].sessionId.startsWith('srv-')).toBe(true);
    expect(seen[2].modelKey).toBeNull();
  });
  it('turns a throwing executeProgram into a JSON-RPC internal error, not a crash', async () => {
    const reply = await harness({ exec: async () => { throw new Error('boom'); } }).rpc('tools/call', call());
    expect(reply.error.code).toBe(-32603);
  });
});
