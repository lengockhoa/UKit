// MCP stdio server `ukit-codemode`: bad input never crashes the in-process handler; notifications/cancelled aborts only its call.
import { describe, expect, it } from 'vitest';
import { call, harness, waitUntil } from './_server-harness.js';

describe('bad input never crashes', () => {
  it('invalid JSON -> -32700 with null id', async () => {
    const reply = (await harness().send('{not json'))[0];
    expect(reply.error.code).toBe(-32700);
    expect(reply.id).toBeNull();
  });
  it('not a JSON-RPC 2.0 request -> -32600', async () => {
    const { send } = harness();
    expect((await send({ id: 1, method: 'ping' }))[0].error.code).toBe(-32600);
    expect((await send('[]'))[0].error.code).toBe(-32600);
    expect((await send('42'))[0].error.code).toBe(-32600);
    expect((await send({ jsonrpc: '2.0', id: { a: 1 }, method: 'ping' }))[0].error.code).toBe(-32600);
  });
  it('unknown method -> -32601, unknown notification is ignored', async () => {
    const { rpc, send } = harness();
    expect((await rpc('nope/nothing')).error.code).toBe(-32601);
    expect(await send({ jsonrpc: '2.0', method: 'nope/nothing' })).toEqual([]);
  });
  it('invalid params -> -32602', async () => {
    const { rpc } = harness();
    expect((await rpc('tools/call', { name: 'nope', arguments: {} })).error.code).toBe(-32602);
    expect((await rpc('tools/call', { arguments: {} })).error.code).toBe(-32602);
    expect((await rpc('tools/call', { name: 'run', arguments: 'x' })).error.code).toBe(-32602);
    expect((await rpc('tools/call', { name: 'run', arguments: {} })).error.code).toBe(-32602);
    expect((await rpc('tools/call', { name: 'run', arguments: { program: '  ' } })).error.code).toBe(-32602);
    expect((await rpc('tools/call', call('return 1', { expectedToolCalls: 'many' }))).error.code).toBe(-32602);
    expect((await rpc('ping', 'x')).error.code).toBe(-32602);
  });
  it('answers a batch as a batch', async () => {
    const out = await harness().send([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', id: 2, method: 'ping' }]);
    expect(out[0].map((r) => r.id)).toEqual([1, 2]);
  });
});

describe('cancellation', () => {
  it('notifications/cancelled aborts that call and sends no response for it', async () => {
    let signal;
    const { send, server, out } = harness({ exec: (req, deps) => new Promise((resolve) => { signal = deps.signal; deps.signal.addEventListener('abort', () => resolve({ status: 'stopped', category: 'cancelled' })); }) });
    const pending = send({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: call() });
    await waitUntil(() => signal, { what: 'executeProgram to start' });
    expect(signal.aborted).toBe(false);
    await send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } });
    expect(signal.aborted).toBe(true);
    expect(await pending).toEqual([]);
    expect(out).toEqual([]);
    await server.pending();
  });
  it('cancelling another request id leaves the call running', async () => {
    let signal; let finish;
    const { send } = harness({ exec: (req, deps) => new Promise((resolve) => { signal = deps.signal; finish = () => resolve({ status: 'ok' }); }) });
    const pending = send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call() });
    await waitUntil(() => signal, { what: 'executeProgram to start' });
    await send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } });
    expect(signal.aborted).toBe(false);
    finish();
    expect((await pending)[0].result.content[0].text).toContain('"ok"');
  });
});
