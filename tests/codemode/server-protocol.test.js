// MCP stdio server `ukit-codemode`: both protocol eras, bad input, cancel, EOF. In-process cases use doubles for
// executeProgram; the spawned cases run server.mjs itself with an engine double through the UKIT_CODEMODE_TEST_ENGINE seam.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, negotiate, TOOL_DEFS } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { cleanTemp, CM, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const statusOf = (status) => async () => ({ contract: 'ukit.codemode.result/1', status, ...(status === 'ok' ? { value: 1 } : {}) });
function harness({ env = {}, exec = statusOf('ok'), extra = {} } = {}) {
  const out = [];
  const server = createServer({ projectRoot: '/p', env, write: (m) => out.push(m), deps: { executeProgram: exec, policy: { readCodeModeConfig: () => ({}) }, ...extra } });
  const send = async (msg) => { await server.handleLine(typeof msg === 'string' ? msg : JSON.stringify(msg)); return out.splice(0); };
  const rpc = async (method, params, id = 1) => (await send({ jsonrpc: '2.0', id, method, params }))[0];
  return { server, send, rpc, out };
}
const call = (program = 'return 1;', more = {}) => ({ name: 'run', arguments: { program, ...more } });
const textOf = (reply) => JSON.parse(reply.result.content[0].text);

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

describe('tools/list', () => {
  it('describes run for the model and marks it read-only', async () => {
    const run = (await harness().rpc('tools/list')).result.tools.find((t) => t.name === 'run');
    expect(run.annotations.readOnlyHint).toBe(true);
    expect(run.annotations.openWorldHint).toBe(false);
    for (const word of ['await tools.read({path})', 'tools.parallel', '>=3', 'ordinary']) expect(run.description).toContain(word);
    expect(run.inputSchema.required).toEqual(['program']);
    expect(Object.keys(run.inputSchema.properties)).toEqual(['program', 'description', 'expectedToolCalls']);
  });
  it('drops readOnlyHint only when writes are enabled', async () => {
    expect(TOOL_DEFS(true)[0].annotations.readOnlyHint).toBe(false);
    const { rpc } = harness({ extra: { policy: { readCodeModeConfig: () => ({ writes: true }) } } });
    expect((await rpc('tools/list')).result.tools[0].annotations.readOnlyHint).toBe(false);
  });
  it('api returns a short tool document', async () => {
    const text = (await harness().rpc('tools/call', { name: 'api', arguments: {} })).result.content[0].text;
    expect(text).toContain('tools.read(');
    expect(text).toContain('tools.parallel');
    expect(text).toContain('Promise.allSettled(tools.parallel(');
    expect(text).toContain('error.category');
    expect(text.length).toBeLessThan(2500);
  });
});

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
    await new Promise((r) => setTimeout(r, 20));
    expect(signal.aborted).toBe(false);
    await send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 7 } });
    expect(signal.aborted).toBe(true);
    expect(await pending).toEqual([]);
    expect(out).toEqual([]);
    await server.pending();
  });
  it('cancelling another request id leaves the call running', async () => {
    let signal;
    const { send } = harness({ exec: (req, deps) => new Promise((resolve) => { signal = deps.signal; setTimeout(() => resolve({ status: 'ok' }), 40); }) });
    const pending = send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call() });
    await new Promise((r) => setTimeout(r, 10));
    await send({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 99 } });
    expect(signal.aborted).toBe(false);
    expect((await pending)[0].result.content[0].text).toContain('"ok"');
  });
});

// ---- spawned server ------------------------------------------------------------------------------------------------
const SERVER = CM('server.mjs');
function enabledProject(files = {}) {
  const p = mkProject(files);
  fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(p.root, '.ukit', 'storage', 'config.json'), JSON.stringify({ codeMode: { enabled: true } }));
  return p;
}
function engineDouble(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-eng-'));
  const file = path.join(dir, 'engine.mjs');
  fs.writeFileSync(file, `export default { id: 'double', available: async () => ({ ok: true, reason: 'ready' }), execute: async (o) => { ${body} } };`);
  return { file, dir };
}
function spawnServer({ cwd, env, args = [] }) {
  const child = spawn(process.execPath, [SERVER, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const lines = [];
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const waitFor = async (n, ms = 8000) => { const end = Date.now() + ms; while (lines.length < n && Date.now() < end) await new Promise((r) => setTimeout(r, 15)); return lines; };
  return { child, lines, exited, waitFor, send: (m) => child.stdin.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`) };
}

describe('spawned server', () => {
  it('survives bad input, serves both eras and exits cleanly on stdin EOF', async () => {
    const { root, env } = mkProject();
    const s = spawnServer({ cwd: root, env });
    s.send('{broken');
    s.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    s.send({ jsonrpc: '2.0', id: 2, method: 'server/discover' });
    const lines = await s.waitFor(3);
    expect(lines[0].error.code).toBe(-32700);
    expect(lines[1].result.protocolVersion).toBe('2025-03-26');
    expect(lines[2].result.tools).toHaveLength(2);
    s.child.stdin.end();
    expect(await s.exited).toBe(0);
  });
  it('rejects a line over 1 MiB and keeps serving', async () => {
    const { root, env } = mkProject();
    const s = spawnServer({ cwd: root, env });
    s.send(`{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":"${'a'.repeat(1024 * 1024 + 10)}"}}`);
    s.send({ jsonrpc: '2.0', id: 2, method: 'ping' });
    const lines = await s.waitFor(2);
    expect(lines[0].error.code).toBe(-32600);
    expect(lines[1]).toEqual({ jsonrpc: '2.0', id: 2, result: {} });
    s.child.stdin.end();
    expect(await s.exited).toBe(0);
  });
  it('runs a program through the real run/broker path with an engine double', async () => {
    const { root, env } = enabledProject({ 'a.txt': 'x\ny\n' });
    const eng = engineDouble(`const r = await o.onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 });
      const v = r[0].ok ? r[0].value.text.split('\\n').length - 1 : -1;
      return { status: 'ok', value: { lines: v }, valueText: JSON.stringify({ lines: v }), logs: [], stats: {}, engine: 'double' };`);
    const s = spawnServer({ cwd: root, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file } });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    const reply = (await s.waitFor(1))[0];
    const result = JSON.parse(reply.result.content[0].text);
    expect(result).toMatchObject({ status: 'ok', value: { lines: 2 }, strategy: 'programmatic' });
    expect(result.completedOps).toHaveLength(1);
    s.child.stdin.end();
    expect(await s.exited).toBe(0);
    fs.rmSync(eng.dir, { recursive: true, force: true });
  });
  it('reports a denial from a nested call as status denied with isError', async () => {
    const { root, env } = enabledProject();
    const eng = engineDouble(`const r = await o.onToolCall([{ id: 'c1', tool: 'read', args: { path: '../outside' } }], { seq: 1 });
      return { status: 'error', error: { category: r[0].error.category, message: r[0].error.message }, logs: [], stats: {}, engine: 'double' };`);
    const s = spawnServer({ cwd: root, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file } });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    const reply = (await s.waitFor(1))[0];
    expect(reply.result.isError).toBe(true);
    expect(JSON.parse(reply.result.content[0].text).status).toBe('denied');
    s.child.stdin.end();
    await s.exited;
    fs.rmSync(eng.dir, { recursive: true, force: true });
  });
  it('aborts an in-flight call on stdin EOF and exits', async () => {
    const { root, env } = enabledProject();
    const eng = engineDouble(`await new Promise((resolve) => { o.signal?.addEventListener('abort', resolve); setTimeout(resolve, 30000); });
      return { status: 'error', error: { category: 'cancelled', message: 'cancelled' }, logs: [], stats: {}, engine: 'double' };`);
    const s = spawnServer({ cwd: root, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file } });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    await new Promise((r) => setTimeout(r, 600));
    const started = Date.now();
    s.child.stdin.end();
    expect(await s.exited).toBe(0);
    expect(Date.now() - started).toBeLessThan(6000);
    fs.rmSync(eng.dir, { recursive: true, force: true });
  });
  it('takes the project from --project', async () => {
    const { root, env } = enabledProject({ 'a.txt': 'q\n' });
    const eng = engineDouble(`const r = await o.onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 });
      return { status: 'ok', value: r[0].ok, valueText: JSON.stringify(r[0].ok), logs: [], stats: {}, engine: 'double' };`);
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-cwd-'));
    const s = spawnServer({ cwd: elsewhere, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file }, args: ['--project', root] });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    const reply = (await s.waitFor(1))[0];
    expect(JSON.parse(reply.result.content[0].text)).toMatchObject({ status: 'ok', value: true });
    s.child.stdin.end();
    await s.exited;
    fs.rmSync(eng.dir, { recursive: true, force: true });
    fs.rmSync(elsewhere, { recursive: true, force: true });
  });
});
