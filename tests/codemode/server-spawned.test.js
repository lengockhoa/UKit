// MCP stdio server `ukit-codemode` as a real child process: line limit, EOF shutdown, the run/broker path with an engine
// double (UKIT_CODEMODE_TEST_ENGINE seam), and --project. Waits are condition-based (reply lines, marker files, exit).
import { afterEach, describe, expect, it } from 'vitest';
import { call, cleanServerTemp, enabledProject, engineDouble, spawnServer, tempDir, waitUntil } from './_server-harness.js';
import { mkProject } from './_helpers.js';

afterEach(cleanServerTemp);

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
  });
  it('aborts an in-flight call on stdin EOF and exits', async () => {
    const { root, env } = enabledProject();
    // The double parks until its signal aborts (no timer of its own) and marks both moments (the abort mark is written
    // synchronously inside the listener, before the server can exit), so the test waits on the call having started and
    // then proves EOF delivered the abort — without it the server would only exit after its EOF grace period.
    const eng = engineDouble(`mark('started');
      await new Promise((resolve) => { const done = () => { mark('aborted'); resolve(); }; if (o.signal?.aborted) done(); else o.signal?.addEventListener('abort', done); });
      return { status: 'error', error: { category: 'cancelled', message: 'cancelled' }, logs: [], stats: {}, engine: 'double' };`);
    const s = spawnServer({ cwd: root, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file } });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    await waitUntil(() => eng.marked('started'), { what: 'the engine double to start the call' });
    expect(eng.marked('aborted')).toBe(false);
    const started = Date.now();
    s.child.stdin.end();
    expect(await s.exited).toBe(0);
    expect(eng.marked('aborted')).toBe(true);
    expect(Date.now() - started).toBeLessThan(6000);
  });
  it('takes the project from --project', async () => {
    const { root, env } = enabledProject({ 'a.txt': 'q\n' });
    const eng = engineDouble(`const r = await o.onToolCall([{ id: 'c1', tool: 'read', args: { path: 'a.txt' } }], { seq: 1 });
      return { status: 'ok', value: r[0].ok, valueText: JSON.stringify(r[0].ok), logs: [], stats: {}, engine: 'double' };`);
    const elsewhere = tempDir('ukit-cm-cwd-');
    const s = spawnServer({ cwd: elsewhere, env: { ...env, UKIT_CODEMODE_TEST_ENGINE: eng.file }, args: ['--project', root] });
    s.send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: call('return 1;') });
    const reply = (await s.waitFor(1))[0];
    expect(JSON.parse(reply.result.content[0].text)).toMatchObject({ status: 'ok', value: true });
    s.child.stdin.end();
    await s.exited;
  });
});
