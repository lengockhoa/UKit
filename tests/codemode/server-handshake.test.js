// MCP stdio server `ukit-codemode`: handshake in both protocol eras (legacy initialize, stateless 2026-07-28 discover).
import { describe, expect, it } from 'vitest';
import { negotiate } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { call, harness, textOf } from './_server-harness.js';

describe('legacy era handshake', () => {
  it('echoes a supported client version', async () => {
    const { rpc } = harness();
    for (const v of ['2025-03-26', '2025-06-18', '2025-11-25']) expect((await rpc('initialize', { protocolVersion: v })).result.protocolVersion).toBe(v);
  });
  it('answers the newest legacy version for an unknown one', async () => {
    const { rpc } = harness();
    expect((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe('2025-11-25');
    expect(negotiate(undefined)).toBe('2025-11-25');
  });
  it('reports serverInfo and a tools capability', async () => {
    const r = (await harness().rpc('initialize', { protocolVersion: '2025-06-18' })).result;
    expect(r.serverInfo.name).toBe('ukit-codemode');
    expect(r.capabilities.tools).toBeDefined();
  });
  it('rejects initialize without protocolVersion', async () => {
    expect((await harness().rpc('initialize', {})).error.code).toBe(-32602);
  });
  it('sends nothing for notifications/initialized and answers ping', async () => {
    const { send, rpc } = harness();
    expect(await send({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual([]);
    expect((await rpc('ping')).result).toEqual({});
  });
});

describe('stateless 2026-07-28 era', () => {
  it('server/discover returns serverInfo, capabilities and tools', async () => {
    const r = (await harness().rpc('server/discover')).result;
    expect(r.serverInfo.name).toBe('ukit-codemode');
    expect(r.capabilities.tools).toBeDefined();
    expect(r.tools.map((t) => t.name)).toEqual(['run', 'api']);
    expect(r.supportedVersions).toContain('2026-07-28');
  });
  it('tools/call works without a prior initialize', async () => {
    const reply = await harness().rpc('tools/call', call());
    expect(reply.result.isError).toBeUndefined();
    expect(textOf(reply).status).toBe('ok');
  });
});
