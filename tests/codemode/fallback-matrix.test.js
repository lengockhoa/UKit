// AUTOMATIC FALLBACK ACCEPTANCE MATRIX (docs/design/code-mode/SPEC-DIRECTIVES.md): one case per row, titled with the row text and
// its expected policy. Real run/broker/journal/policy/breaker/registry; engine, guards and tool bodies are deterministic doubles.
// 14 cases, each in its own temp project.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { createNativeQuickJsEngine } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';
import { cleanTemp, mkProject, writeSettings } from './_helpers.js';
import { brokerWithTools, call, externalTool, failResult, harness, has, journalApi, okResult, read, req, scheduler, sha, states } from './_fault.js';

afterEach(cleanTemp);
const proj = (extra = {}) => mkProject({ 'a.txt': 'alpha', 'b.txt': 'beta', 'c.txt': 'gamma', ...extra });
const W = (file, content) => call('writeFile', { path: file, content });
const guards = { fileGuard: () => null, sensitive: async () => null };
const ORDINARY = /ordinary Read\/Grep\/Glob tools/;
const withConfig = (p) => { fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'auto', writes: true, breaker: { threshold: 2, cooldownMs: 60000 } } })); };
const settle = () => new Promise((r) => setTimeout(r, 30));

describe('AUTOMATIC FALLBACK ACCEPTANCE MATRIX', () => {
  it('Invalid script syntax: fallback immediately or after one justified bounded repair', async () => {
    const p = proj(); const h = harness(p, async () => failResult('syntax', 'unexpected token'));
    const fenced = await executeProgram(req(p, { program: '```js\nreturn 1\n```', parentTaskId: 'x' }), h.deps);
    const a = await executeProgram(req(p, { parentTaskId: 't' }), h.deps);
    const b = await executeProgram(req(p, { parentTaskId: 't' }), h.deps);
    expect(fenced).toMatchObject({ status: 'fallback', category: 'model-output', repairAllowed: true }); // rejected statically, immediately
    expect([a.repairAllowed, b.repairAllowed]).toEqual([true, false]); // one bounded repair, never a second
    expect(b.guidance).toMatch(ORDINARY);
  });

  it('Missing runtime: fallback without requiring manual installation during the task', async () => {
    const p = proj(); let sessions = 0;
    const native = { resolveNativeBackend: () => ({ ok: false, reason: 'binary-missing' }), getNativeCapabilities: async () => [], openNativeSession: () => { sessions += 1; throw new Error('must not spawn'); } };
    const engine = createNativeQuickJsEngine({ native });
    const r = await executeProgram(req(p), harness(p, null, { engine }).deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toMatch(ORDINARY);
    expect(r.guidance).not.toMatch(/install|download|npm|cargo|yarn/i); // the task is never blocked on installing anything
    expect(sessions).toBe(0);
    expect(r.repairAllowed).toBe(false);
  });

  it('Runtime crash: reconcile state, clean owned resources and fallback', async () => {
    const p = proj(); const sched = scheduler();
    const h = harness(p, async ({ onToolCall, onSpawn }) => { onSpawn?.(4242); await onToolCall([W('out.txt', 'x')], { seq: 1 }); return failResult('runtime-crash', 'worker died', { killed: true }); }, { scheduler: sched, authorization: guards });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash' });
    expect(r.completedOps.map((o) => o.target)).toEqual(['out.txt']); // state reconciled: what finished is reported as finished
    expect(Object.values(states(p))).toEqual(['SUCCEEDED']);
    expect(sched.c).toMatchObject({ acquired: 1, released: 1, registered: [4242], unregistered: [4242] }); // owned slot and child released
    expect(r.cleanup).toMatchObject({ slotReleased: true, childKilled: true, listenersRemoved: true, timersCleared: true });
    expect(r.guidance).toMatch(ORDINARY);
  });

  it('Unsupported model: suspend optimization for the affected capability scope', async () => {
    const p = proj(); withConfig(p); const T = Date.now();
    const A = { integration: 'claude', provider: 'p', reportedModel: 'model-a', alias: 'a' }; const B = { ...A, reportedModel: 'model-b', alias: 'b' };
    for (const m of [A, B]) reg.observeModel({ projectRoot: p.root, sessionId: 's1', now: T, ...m });
    const go = (m, exec, now) => executeProgram(req(p, { modelKey: reg.modelKeyOf(m), integration: 'claude' }), harness(p, exec, { policy, config: undefined, now: () => now }).deps);
    await go(A, async () => failResult('runtime-crash'), T);
    await go(A, async () => failResult('runtime-crash'), T + 1);
    const suspended = await go(A, async () => okResult(1), T + 2);
    const other = await go(B, async () => okResult('fine'), T + 3);
    expect(suspended.reasons).toContain('breaker-open'); // the affected model/capability scope is suspended ...
    expect(suspended.guidance).toMatch(ORDINARY);
    expect(other).toMatchObject({ status: 'ok', value: 'fine' }); // ... and only that scope
  });

  it('Incompatible provider translation: fallback through the existing supported ordinary integration', async () => {
    const p = proj();
    const h = harness(p, async ({ onToolCall }) => { const res = await onToolCall([{ id: 'x', tool: 'read', args: 'garbled-by-translation' }], { seq: 1 }); return failResult(res[0].error.category, 'translated call is not an object'); });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'invalid-args', strategy: 'traditional' });
    expect(r.guidance).toMatch(ORDINARY);
    expect(Object.keys(states(p)).length).toBe(0); // nothing malformed was dispatched
  });

  it('Temporary memory exhaustion: reduce pressure, reconcile and fallback when safe', async () => {
    const p = proj(); const budgetsSeen = [];
    const h = harness(p, async ({ onToolCall, budgets }) => { budgetsSeen.push(budgets.heapBytes); await onToolCall([W('out.txt', 'x')], { seq: 1 }); return budgets.heapBytes > 8 * 1024 * 1024 ? failResult('memory', 'heap limit', { killed: true }) : okResult('fits'); }, { authorization: guards });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'memory' });
    expect(r.recovery).toMatchObject({ action: 'reduce-then-fallback' });
    expect(r.completedOps.map((o) => o.target)).toEqual(['out.txt']); // reconciled, not redone
    expect(r.guidance).toMatch(ORDINARY);
    const reduced = await executeProgram(req(p, { budgets: { heapBytes: 4 * 1024 * 1024 } }), h.deps); // the reduced (pressure-lowering) retry fits
    expect(reduced).toMatchObject({ status: 'ok', value: 'fits' });
    expect(budgetsSeen).toEqual([64 * 1024 * 1024, 4 * 1024 * 1024]);
  });

  it('Infinite loop: interrupt, clean up, suspend unhealthy execution and fallback', async () => {
    const p = proj(); withConfig(p); const T = Date.now(); const sched = scheduler(); let runs = 0;
    const m = { integration: 'claude', provider: 'p', reportedModel: 'model-a', alias: 'a' };
    reg.observeModel({ projectRoot: p.root, sessionId: 's1', now: T, ...m });
    const go = (now) => executeProgram(req(p, { modelKey: reg.modelKeyOf(m), integration: 'claude', parentTaskId: 'loop' }), harness(p, async () => { runs += 1; return failResult('cpu', 'instruction budget exceeded', { killed: true }); }, { policy, config: undefined, scheduler: sched, now: () => now }).deps);
    const r = await go(T);
    expect(r).toMatchObject({ status: 'fallback', category: 'cpu' }); // interrupted
    expect(r.cleanup).toMatchObject({ childKilled: true, slotReleased: true }); // cleaned up
    expect(sched.c).toMatchObject({ acquired: 1, released: 1 });
    expect(r.guidance).toMatch(ORDINARY); // fallback
    const again = await go(T + 1);
    expect(again.repairAllowed).toBe(false); // the unhealthy program is not repaired into another loop
    expect(again.suspended).toBeUndefined();
    await go(T + 2); // third consecutive budget violation -> temporary suspension
    const susp = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/codemode/policy-state.json'), 'utf8'));
    expect(Object.values(susp.circuits)[0]).toMatchObject({ state: 'open', budgetStreak: 3 });
    expect(await policy.decide({ projectRoot: p.root, sessionId: 's1', modelKey: reg.modelKeyOf(m), tools: ['Read'], taskShape: { expectedToolCalls: 5 }, now: T + 3 })).toMatchObject({ allow: false, reasons: ['breaker-open'] });
    const state = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/codemode/policy-state.json'), 'utf8'));
    expect(Object.values(state.circuits)[0].budgetViolations).toBe(3); // the violation is recorded against the model's circuit
    expect(runs).toBe(3);
  });

  it('Output too large: use bounded reduction, streaming or ordinary execution', async () => {
    const p = proj(); const big = JSON.stringify('x'.repeat(5000));
    const native = { resolveNativeBackend: () => ({ ok: true }), getNativeCapabilities: async () => ['codemode'], openNativeSession() { let fin; const done = new Promise((r) => { fin = r; }); setImmediate(() => fin({ ok: true, payload: { contract: 'ukit.codemode.result/1', status: 'ok', value: big, logs: [], stats: {} } })); return { pid: null, send() {}, kill() {}, done }; } };
    const engine = createNativeQuickJsEngine({ native, rssPollMs: 0 });
    const r = await executeProgram(req(p, { budgets: { maxResultBytes: 1000 } }), harness(p, null, { engine }).deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'output-too-large' });
    expect(r.value).toBeUndefined(); // never a silently truncated value
    expect(r.recovery.action).toBe('reduce-then-fallback');
    expect(r.guidance).toMatch(ORDINARY);
  });

  it('Tool timeout: determine whether the operation may already have taken effect', async () => {
    const p = proj();
    const b = brokerWithTools({ wrap: { writeFile: (run) => async (args, ctx) => { await run(args, ctx); throw new Error('tool timed out after 30s'); } } }); // the write landed, the answer did not
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => { const res = await onToolCall([W('out.txt', 'landed')], { seq: 1 }); return failResult(res[0].error.category); }, { createBroker: b, authorization: guards }).deps);
    expect(r.category).toBe('uncertain-effect');
    expect(r.unresolvedOps.map((o) => o.target)).toEqual(['out.txt']);
    expect(r.guidance).toMatch(/Read each unresolved target and compare/);
    expect(Object.values(states(p))).toEqual(['UNKNOWN']);
    await executeProgram(req(p), harness(p, async () => okResult('go'), { createBroker: b }).deps); // the disk proves it took effect
    expect(Object.values(states(p))).toEqual(['SUCCEEDED']);
  });

  it('External write with missing response: treat as UNKNOWN and reconcile before considering repetition', async () => {
    const p = proj(); const n = { n: 0 };
    const b = brokerWithTools({ extra: [externalTool(n, { after: async () => { throw new Error('reset by peer'); } })] });
    await executeProgram(req(p), harness(p, async ({ onToolCall }) => { const res = await onToolCall([call('createTicket', { path: 'tickets/x', content: 'ticket' })], { seq: 1 }); return failResult(res[0].error.category); }, { createBroker: b, authorization: guards }).deps);
    expect(Object.values(states(p))).toEqual(['UNKNOWN']);
    const next = await executeProgram(req(p), harness(p, async () => okResult('go'), { createBroker: b, authorization: guards }).deps);
    expect(next.priorUnresolvedOps).toHaveLength(1); // surfaced for reconciliation first
    expect(next.guidance).toMatch(/still unresolved/);
    await settle();
    expect(n.n).toBe(1); // nothing repeated
  });

  it('Ordinary product test failure: preserve evidence and investigate the actual product defect', async () => {
    const p = proj();
    const r = await executeProgram(req(p), harness(p, async () => failResult('test-failure', '2 failed: cart.total > applies discount')).deps);
    expect(r).toMatchObject({ status: 'error', category: 'test-failure' });
    expect(r.recovery).toMatchObject({ action: 'investigate', origin: 'product' });
    expect(r.guidance).toMatch(/2 failed: cart\.total > applies discount/);
  });

  it('Permission denial: respect denial and do not route around it', async () => {
    const p = proj(); writeSettings(p.root, { permissions: { deny: ['Read(./b.txt)'] } });
    const out = {};
    const h = harness(p, async ({ onToolCall }) => {
      out.first = await onToolCall([call('read', { path: 'b.txt' })], { seq: 1 });
      out.around = await onToolCall([call('stat', { path: 'b.txt' }), call('grep', { pattern: 'beta' })], { seq: 2 });
      return failResult('permission-denied', 'denied');
    }, { authorization: undefined });
    const r = await executeProgram(req(p), h.deps);
    expect(out.first[0].error.category).toBe('permission-denied');
    expect(out.around[0].error.category).toBe('permission-denied'); // the same target through another tool
    expect(out.around[1].ok === false || !JSON.stringify(out.around[1].value).includes('b.txt')).toBe(true); // a search never reveals it
    expect(r.status).toBe('denied');
    expect(r.guidance).toMatch(/do not retry via another tool/);
  });

  it('Explicit owner STOP: stop new work and perform only safe necessary cleanup', async () => {
    const p = proj(); let stop = false; const sched = scheduler(); let reads = 0;
    const b = brokerWithTools({ wrap: { read: (run) => async (...a) => { reads += 1; return run(...a); } } });
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
      await onToolCall([call('read', { path: 'a.txt' })], { seq: 1 }); stop = true;
      const res = await onToolCall([call('read', { path: 'b.txt' }), W('out.txt', 'x')], { seq: 2 });
      return failResult(res[0].error.category);
    }, { authorization: { ...guards, ownerStop: async () => stop }, createBroker: b, scheduler: sched }).deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    expect(reads).toBe(1);
    expect(has(p, 'out.txt')).toBe(false);
    expect(sched.c).toMatchObject({ acquired: 1, released: 1 }); // cleanup, and nothing else
    expect(r.cleanup).toMatchObject({ slotReleased: true, listenersRemoved: true, timersCleared: true });
    expect(r.guidance).toBe('Owner STOP is active: do not continue by other means.');
  });

  it('Missing authorization: continue independent permitted work and identify the exact blocker', async () => {
    const p = proj(); writeSettings(p.root, { permissions: { ask: ['Read(./c.txt)'] } });
    const out = {};
    const r = await executeProgram(req(p), harness(p, async ({ onToolCall }) => {
      out.res = await onToolCall([call('read', { path: 'c.txt' }), call('read', { path: 'a.txt' })], { seq: 1 });
      return okResult(out.res.map((x) => (x.ok ? 'ok' : x.error.category)));
    }, { authorization: undefined }).deps);
    expect(r.value).toEqual(['permission-denied', 'ok']); // the independent read went ahead
    expect(out.res[0].error.guidance).toMatch(/ordinary tool/); // the exact blocker: this target needs the ordinary tool's prompt
    expect(JSON.stringify(out.res[0].error)).toMatch(/c\.txt/);
    expect(r.completedOps.map((o) => o.target)).toEqual(['a.txt']);
  });

  it('No available working execution pathway: report the actual limitation without pretending completion', async () => {
    const p = proj();
    const none = { id: 'none', available: async () => ({ ok: false, reason: 'no-engine' }), execute: async () => okResult('fake') };
    const r = await executeProgram(req(p), harness(p, null, { engine: none }).deps);
    expect(r.status).not.toBe('ok');
    expect(r.value).toBeUndefined();
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toMatch(/no-engine/); // the real limitation is named
    expect(r.completedOps).toEqual([]);
    expect(r.strategy).toBe('traditional');
  });
});
