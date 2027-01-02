// MCP server resource limits: bounded in-flight `run` calls (overflow answered with category 'unavailable', never queued without
// bound), capacity kept for cancel/ping/api while saturated, and startup sweepOrphans. ~10 cases.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createServer, MAX_PENDING_RUNS } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { CM } from './_helpers.js';

function harness({ exec, extra = {} } = {}) {
  const out = [];
  const server = createServer({ projectRoot: '/p', env: {}, write: (m) => out.push(m), deps: { executeProgram: exec, policy: { readCodeModeConfig: () => ({}) }, ...extra } });
  const rpc = (method, params, id) => server.handleLine(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
  return { server, out, rpc };
}
const run = (id) => ({ name: 'run', arguments: { program: `return ${id};` } });
const textOf = (reply) => JSON.parse(reply.result.content[0].text);
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

describe('bounded in-flight runs (367)', () => {
  it('never executes more than the cap at once under a burst, and answers overflow with category unavailable', async () => {
    const g = gate(); let live = 0; let peak = 0;
    const exec = async () => { live += 1; peak = Math.max(peak, live); await g.p; live -= 1; return { contract: 'ukit.codemode.result/1', status: 'ok', value: 1 }; };
    const { rpc, out, server } = harness({ exec, extra: { maxPendingRuns: 3 } });
    const jobs = Array.from({ length: 10 }, (_, i) => rpc('tools/call', run(i), i + 1));
    await new Promise((r) => setTimeout(r, 30));
    expect(peak).toBe(3);
    const refused = out.map(textOf);
    expect(refused).toHaveLength(7);
    for (const r of refused) expect(r).toMatchObject({ status: 'fallback', category: 'unavailable', strategy: 'traditional', reasons: ['busy'] });
    expect(refused[0].guidance).toMatch(/ordinary Read\/Grep\/Glob/);
    g.open(); await Promise.all(jobs); await server.pending();
    expect(out).toHaveLength(10);
    expect(peak).toBe(3);
  });
  it('defaults to MAX_PENDING_RUNS and recovers capacity once runs finish', async () => {
    const g = gate();
    const { rpc, out } = harness({ exec: async () => { await g.p; return { status: 'ok', value: 1 }; } });
    const first = Array.from({ length: MAX_PENDING_RUNS }, (_, i) => rpc('tools/call', run(i), i + 1));
    await rpc('tools/call', run('x'), 100);
    expect(textOf(out.shift())).toMatchObject({ category: 'unavailable' });
    g.open(); await Promise.all(first); out.length = 0;
    await rpc('tools/call', run('y'), 101);
    expect(textOf(out[0])).toMatchObject({ status: 'ok' });
  });
  it('releases its place when a run throws', async () => {
    const { rpc, out } = harness({ exec: async () => { throw new Error('engine gone'); }, extra: { maxPendingRuns: 1 } });
    await rpc('tools/call', run(1), 1); await rpc('tools/call', run(2), 2);
    expect(out.map((m) => m.error?.code)).toEqual([-32603, -32603]); // both reached the executor: the slot was returned
  });
  it('a refused call is not registered in flight (a later cancel is a no-op)', async () => {
    const g = gate();
    const { rpc, out } = harness({ exec: async () => { await g.p; return { status: 'ok', value: 1 }; }, extra: { maxPendingRuns: 1 } });
    const a = rpc('tools/call', run(1), 1);
    await rpc('tools/call', run(2), 2);
    expect(textOf(out[0]).category).toBe('unavailable');
    await rpc('notifications/cancelled', { requestId: 2 });
    g.open(); await a;
    expect(out.map((m) => m.id)).toEqual([2, 1]);
    expect(textOf(out[1]).status).toBe('ok');
  });
});

describe('capacity for cancellation and cleanup while saturated (376, 377)', () => {
  it('cancel, ping, tools/list and api stay answered at the cap', async () => {
    const g = gate(); let signal;
    const { rpc, out } = harness({ exec: async (_r, d) => { signal = d.signal; await g.p; return { status: 'ok', value: 1 }; }, extra: { maxPendingRuns: 1 } });
    const a = rpc('tools/call', run(1), 1);
    await new Promise((r) => setTimeout(r, 10));
    await rpc('ping', {}, 2); await rpc('tools/list', {}, 3); await rpc('tools/call', { name: 'api', arguments: {} }, 4);
    expect(out.map((m) => m.id)).toEqual([2, 3, 4]);
    expect(out.every((m) => m.result)).toBe(true);
    await rpc('notifications/cancelled', { requestId: 1 });
    expect(signal.aborted).toBe(true);
    g.open(); await a;
    expect(out.find((m) => m.id === 1)).toBeUndefined(); // MCP: a cancelled request gets no response
  });
  it('abortAll cancels every in-flight run for shutdown cleanup', async () => {
    const g = gate(); const signals = [];
    const { rpc, server } = harness({ exec: async (_r, d) => { signals.push(d.signal); await g.p; return { status: 'ok', value: 1 }; }, extra: { maxPendingRuns: 4 } });
    const jobs = [1, 2, 3].map((i) => rpc('tools/call', run(i), i));
    await new Promise((r) => setTimeout(r, 10));
    server.abortAll();
    expect(signals).toHaveLength(3);
    expect(signals.every((s) => s.aborted)).toBe(true);
    g.open(); await Promise.all(jobs);
  });
});

describe('startup reconciliation (477)', () => {
  it('start() sweeps orphans for the project root through the scheduler', async () => {
    const calls = [];
    const scheduler = { sweepOrphans: async (o) => { calls.push(o); return { scanned: 0, killed: 0, gone: 0, skipped: 0 }; } };
    const { server } = harness({ extra: { scheduler } });
    await server.start();
    expect(calls).toEqual([{ projectRoot: '/p' }]);
  });
  it('a failing sweep never throws or blocks the server', async () => {
    const scheduler = { sweepOrphans: async () => { throw new Error('sweep failed'); } };
    const { server, rpc, out } = harness({ extra: { scheduler } });
    expect(await server.start()).toBeNull();
    await rpc('ping', {}, 1);
    expect(out[0].result).toEqual({});
  });
  it('requests are answered while a slow sweep is still running', async () => {
    const g = gate();
    const scheduler = { sweepOrphans: () => g.p };
    const { server, rpc, out } = harness({ extra: { scheduler } });
    const sweeping = server.start();
    await rpc('ping', {}, 1);
    expect(out[0].id).toBe(1);
    g.open(); await sweeping;
  });
  it('main() invokes the sweep at startup, before it reads stdin', () => {
    const src = fs.readFileSync(CM('server.mjs'), 'utf8');
    const main = src.slice(src.indexOf('export async function main'));
    expect(main.indexOf('server.start()')).toBeGreaterThan(0);
    expect(main.indexOf('server.start()')).toBeLessThan(main.indexOf("process.stdin.on('data'"));
  });
});
