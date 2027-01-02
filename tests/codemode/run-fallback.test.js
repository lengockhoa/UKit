// executeProgram with engine/policy/scheduler doubles: fallback, repair-once, denial, STOP, crash and cleanup behaviour.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeProgram, precheckProgram, stripLiterals } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const allow = { decide: vi.fn(async () => ({ allow: true, strategy: 'programmatic', reasons: [] })), recordOutcome: vi.fn(async () => ({})), readCodeModeConfig: vi.fn(async () => ({ enabled: true, mode: 'auto' })) };
function harness(p, engineExecute, over = {}) {
  const released = vi.fn();
  const engine = { id: 'double', available: vi.fn(async () => ({ ok: true })), execute: vi.fn(engineExecute) };
  const policy = { decide: vi.fn(allow.decide), recordOutcome: vi.fn(async () => ({})), readCodeModeConfig: async () => ({ enabled: true, mode: 'auto' }) };
  const scheduler = { acquireSlot: vi.fn(async () => ({ release: released })) };
  const telemetry = { emitCodeMode: vi.fn(async () => {}) };
  const deps = { engine, policy, scheduler, telemetry, journalApi: null, env: p.env, repairs: new Map(), ...over };
  return { deps, engine, policy, scheduler, telemetry, released };
}
const req = (p, extra = {}) => ({ program: 'return await tools.read({path:"a.txt"})', projectRoot: p.root, sessionId: 's1', ...extra });
const fail = (category, message = 'boom') => ({ status: 'error', error: { category, message }, logs: [], stats: {}, engine: 'double' });
const okResult = (value) => ({ status: 'ok', value, valueText: JSON.stringify(value), logs: [], stats: { initUs: 10, runUs: 20 }, engine: 'double' });
let seq = 0;
const read = (onToolCall, ...paths) => onToolCall(paths.map((path, i) => ({ id: `k${i}`, tool: 'read', args: { path } })), { seq: (seq += 1) });

describe('executeProgram: success and bookkeeping', () => {
  it('returns ok with value, stats, completedOps and releases the slot', async () => {
    const p = mkProject({ 'a.txt': 'hello' });
    const h = harness(p, async ({ onToolCall }) => { await read(onToolCall, 'a.txt'); return okResult({ n: 1 }); });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'ok', value: { n: 1 }, category: null });
    expect(r.contract).toBe('ukit.codemode.result/1');
    expect(r.completedOps).toHaveLength(1);
    expect(r.completedOps[0]).toMatchObject({ tool: 'read', target: 'a.txt' });
    expect(r.unresolvedOps).toEqual([]);
    expect(r.stats).toMatchObject({ initUs: 10, runUs: 20, toolCalls: 1, engine: 'double' });
    expect(r.stats.intermediateBytes).toBeGreaterThan(0);
    expect(h.released).toHaveBeenCalledTimes(1);
    expect(h.policy.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ category: null, toolCalls: 1 }));
  });
  it('emits telemetry with the program digest and never the source', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const h = harness(p, async () => okResult(1));
    const r = await executeProgram(req(p, { program: 'return 42 /* UNIQUE-SOURCE-MARK */' }), h.deps);
    const rec = h.telemetry.emitCodeMode.mock.calls[0][1];
    expect(rec.programSha256).toBe(r.programSha256);
    expect(JSON.stringify(rec)).not.toContain('UNIQUE-SOURCE-MARK');
    expect(JSON.stringify(r)).not.toContain('UNIQUE-SOURCE-MARK');
  });
  it('passes taskShape and tool names to policy.decide', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    await executeProgram(req(p, { taskShape: { expectedToolCalls: 5, writes: false } }), h.deps);
    const arg = h.policy.decide.mock.calls[0][0];
    expect(arg.taskShape).toMatchObject({ expectedToolCalls: 5 });
    expect(arg.tools).toEqual(['read', 'list', 'glob', 'grep', 'stat']);
    expect(arg.sessionId).toBe('s1');
  });
  it('mixed partial tool failures still complete and list only successful ops', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    const h = harness(p, async ({ onToolCall }) => {
      const out = await read(onToolCall, 'a.txt', 'missing.txt');
      return okResult(out.map((o) => o.ok));
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r.value).toEqual([true, false]);
    expect(r.completedOps.map((o) => o.target)).toEqual(['a.txt']);
  });
});

describe('executeProgram: fallback paths', () => {
  it('a disabled config falls back to traditional without starting the engine', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1), { config: { enabled: false } });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('fallback');
    expect(r.strategy).toBe('traditional');
    expect(r.guidance).toMatch(/ordinary Read\/Grep\/Glob/);
    expect(h.engine.available).not.toHaveBeenCalled();
    expect(h.engine.execute).not.toHaveBeenCalled();
    expect(h.scheduler.acquireSlot).not.toHaveBeenCalled();
  });
  it('a policy refusal falls back without starting the engine', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    h.policy.decide.mockResolvedValue({ allow: false, strategy: 'traditional', reasons: ['breaker-open'], retryAfterMs: 5000 });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', reasons: ['breaker-open'], retryAfterMs: 5000 });
    expect(h.engine.execute).not.toHaveBeenCalled();
  });
  it('a policy refusal for owner-stop is stopped, not a fallback', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    h.policy.decide.mockResolvedValue({ allow: false, strategy: 'traditional', reasons: ['owner-stop'] });
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('stopped');
    expect(r.guidance).toMatch(/Owner STOP is active/);
  });
  it('a missing policy module fails safe to fallback', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1), { policy: null });
    expect((await executeProgram(req(p), h.deps)).status).toBe('fallback');
  });
  it('a syntax error is repairable once; the same failure again is not', async () => {
    const p = mkProject();
    const h = harness(p, async () => fail('syntax', 'unexpected token at line 2'));
    const first = await executeProgram(req(p), h.deps);
    expect(first).toMatchObject({ status: 'fallback', category: 'syntax', repairAllowed: true });
    expect(first.guidance).toMatch(/syntax: unexpected token/);
    expect(first.guidance).toMatch(/fix it once/);
    const second = await executeProgram(req(p), h.deps);
    expect(second).toMatchObject({ status: 'fallback', category: 'syntax', repairAllowed: false });
    expect(second.guidance).not.toMatch(/fix it once/);
    expect(h.engine.execute).toHaveBeenCalledTimes(2);
  });
  it('a different session gets its own repair', async () => {
    const p = mkProject();
    const h = harness(p, async () => fail('syntax'));
    await executeProgram(req(p, { sessionId: 'a' }), h.deps);
    expect((await executeProgram(req(p, { sessionId: 'b' }), h.deps)).repairAllowed).toBe(true);
  });
  it('a success ends the lineage so a later failure can be repaired again', async () => {
    const p = mkProject();
    let mode = 'fail';
    const h = harness(p, async () => (mode === 'fail' ? fail('syntax') : okResult(1)));
    await executeProgram(req(p), h.deps);
    mode = 'ok'; await executeProgram(req(p), h.deps);
    mode = 'fail';
    expect((await executeProgram(req(p), h.deps)).repairAllowed).toBe(true);
  });
  it('runtime-init failure falls back and is not repairable', async () => {
    const p = mkProject();
    const r = await executeProgram(req(p), harness(p, async () => fail('runtime-init', 'spawn failed')).deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-init', repairAllowed: false });
  });
  it('an unavailable engine falls back with category unavailable', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    h.engine.available.mockResolvedValue({ ok: false, reason: 'no-codemode-capability' });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toMatch(/no-codemode-capability/);
    expect(h.engine.execute).not.toHaveBeenCalled();
    expect(h.scheduler.acquireSlot).not.toHaveBeenCalled();
  });
  it('a crash after 3 reads lists the completed ops with nothing unresolved', async () => {
    const p = mkProject({ 'a.txt': '1', 'b.txt': '2', 'c.txt': '3' });
    const h = harness(p, async ({ onToolCall }) => {
      await read(onToolCall, 'a.txt'); await read(onToolCall, 'b.txt'); await read(onToolCall, 'c.txt');
      return fail('runtime-crash', 'native session ended: crashed');
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash', repairAllowed: false, unresolvedOps: [] });
    expect(r.completedOps.map((o) => o.target)).toEqual(['a.txt', 'b.txt', 'c.txt']);
    expect(r.guidance).toMatch(/Completed operations \(do not redo\)/);
    expect(h.released).toHaveBeenCalledTimes(1);
  });
  it('a memory failure falls back and is recorded as a resource outcome', async () => {
    const p = mkProject();
    const h = harness(p, async () => fail('memory', 'heap limit'));
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'memory', repairAllowed: false });
    expect(h.policy.recordOutcome).toHaveBeenCalledWith(expect.objectContaining({ category: 'memory' }));
  });
  it('an engine that throws is contained as an internal fallback and still releases the slot', async () => {
    const p = mkProject();
    const h = harness(p, async () => { throw new Error('adapter exploded'); });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'internal' });
    expect(h.released).toHaveBeenCalledTimes(1);
  });
  it('a slot that cannot be acquired falls back without running the engine', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    h.scheduler.acquireSlot.mockRejectedValue(Object.assign(new Error('deadline'), { category: 'timeout' }));
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'timeout' });
    expect(h.engine.execute).not.toHaveBeenCalled();
  });
});

describe('executeProgram: denial and owner STOP', () => {
  it('a permission denial is reported as denied and not retried through another tool', async () => {
    const p = mkProject({ '.env': 'A=1' });
    const h = harness(p, async ({ onToolCall }) => {
      const out = await read(onToolCall, '.env');
      expect(out[0].error.category).toBe('permission-denied');
      return fail('model-output', 'program threw: denied');
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'denied', category: 'permission-denied', repairAllowed: false, denials: 1 });
    expect(r.guidance).toMatch(/do not retry via another tool/);
  });
  it('owner STOP cancels the engine and reports stopped with no fallback', async () => {
    const p = mkProject({ 'a.txt': 'x' });
    let engineSignal = null;
    const h = harness(p, async ({ onToolCall, signal }) => {
      engineSignal = signal;
      await read(onToolCall, 'a.txt');
      if (!signal.aborted) await new Promise((res) => signal.addEventListener('abort', res, { once: true }));
      return fail('cancelled', 'cancelled');
    }, { authorization: { ownerStop: async () => true } });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop', repairAllowed: false });
    expect(r.guidance).toMatch(/Owner STOP is active: do not continue by other means/);
    expect(engineSignal.aborted).toBe(true);
    expect(h.released).toHaveBeenCalledTimes(1);
  });
  it('an external abort signal cancels the run as stopped', async () => {
    const p = mkProject();
    const ac = new AbortController();
    const h = harness(p, async ({ signal }) => { await new Promise((res) => signal.addEventListener('abort', res, { once: true })); return fail('cancelled'); }, { signal: ac.signal });
    const pending = executeProgram(req(p), h.deps);
    setTimeout(() => ac.abort(), 20);
    expect((await pending).status).toBe('stopped');
  });
});

describe('executeProgram: pre-checks and request handling', () => {
  it('rejects a syntax-level forbidden construct before any dispatch or engine start', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    for (const program of ['const fs = require("fs")', 'import x from "y"', 'eval("1")', 'new Function("return 1")()', 'await import("x")']) {
      const r = await executeProgram(req(p, { program }), h.deps);
      expect(r, program).toMatchObject({ status: 'fallback', category: 'unsupported-feature' });
    }
    expect(h.engine.execute).not.toHaveBeenCalled();
  });
  it('does not trip on forbidden words inside strings and comments', () => {
    expect(precheckProgram('return await tools.grep({pattern:"require("}) // eval( import', DEFAULT_BUDGETS)).toBeNull();
    expect(precheckProgram('const s = `import x`; return s.length', DEFAULT_BUDGETS)).toBeNull();
    expect(stripLiterals('a "b\\"c" d // e\nf')).toBe('a "" d \nf');
  });
  it('rejects oversized programs and NUL bytes', () => {
    expect(precheckProgram('x'.repeat(70000), DEFAULT_BUDGETS).category).toBe('program-too-large');
    expect(precheckProgram('a\0b', DEFAULT_BUDGETS).category).toBe('bad-request');
    expect(precheckProgram('   ', DEFAULT_BUDGETS).category).toBe('bad-request');
  });
  it('returns bad-request for an invalid request and never throws', async () => {
    const p = mkProject();
    const h = harness(p, async () => okResult(1));
    expect((await executeProgram({ program: '', projectRoot: p.root }, h.deps)).category).toBe('bad-request');
    expect((await executeProgram(null, h.deps)).status).toBe('error');
    expect((await executeProgram({ contract: 'ukit.codemode.request/9', program: 'x' }, h.deps)).category).toBe('bad-request');
    expect(h.engine.execute).not.toHaveBeenCalled();
  });
  it('a result that is too large is a resource fallback', async () => {
    const p = mkProject();
    const h = harness(p, async () => fail('output-too-large', 'program result exceeds 32768 bytes'));
    expect(await executeProgram(req(p), h.deps)).toMatchObject({ status: 'fallback', category: 'output-too-large' });
  });
});
