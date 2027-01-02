// Native QuickJS engine adapter. Adapter logic runs against a scripted fake of index/lib/native.mjs (always);
// the end-to-end block runs only when a ukit-native binary that advertises the `codemode` capability is present:
//   native/target/release/ukit-native (local cargo build) or the installed prebuild. CI's cross-platform-ci.yml `native` job does
//   not build the binary (prebuilds come from native-prebuilds.yml), so there those cases are skipped with the reason below.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createNativeQuickJsEngine, unavailableEngine, validateToolCallFrame } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { runNativeOpSync, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const budgets = { ...DEFAULT_BUDGETS, deadlineMs: 200 };
const resultPayload = (over = {}) => ({ contract: 'ukit.codemode.result/1', status: 'ok', value: '{"n":1}', logs: [], stats: { initUs: 7, runUs: 9, toolCalls: 0 }, ...over });

/** Scripted stand-in for native.mjs: `script({onFrame, sent, finish, kill})` drives the session. */
function fakeNative({ caps = ['codemode'], backend = { ok: true, bin: 'fake' }, script }) {
  const sent = []; const state = { killed: 0, opened: 0, payload: null };
  return {
    state, sent,
    resolveNativeBackend: () => backend,
    getNativeCapabilities: async () => caps,
    openNativeSession(op, payload, { onFrame }) {
      state.opened += 1; state.payload = { op, payload };
      let finish; const done = new Promise((r) => { finish = r; });
      const api = { pid: 4242, send: (m) => sent.push(m), kill: () => { state.killed += 1; finish({ ok: false, reason: 'crashed' }); }, done };
      setImmediate(() => script({ onFrame, sent, finish, api }));
      return api;
    },
  };
}
const frame = (seq, calls) => ({ type: 'progress', kind: 'tool-call', seq, calls });

describe('engine availability', () => {
  it('is available only when the backend resolves and advertises codemode', async () => {
    expect((await createNativeQuickJsEngine({ native: fakeNative({ script() {} }) }).available()).ok).toBe(true);
    expect((await createNativeQuickJsEngine({ native: fakeNative({ caps: ['grep'], script() {} }) }).available())).toEqual({ ok: false, reason: 'no-codemode-capability' });
    expect((await createNativeQuickJsEngine({ native: fakeNative({ backend: { ok: false, reason: 'not-installed' }, script() {} }) }).available()).reason).toBe('backend-not-installed');
  });
  it('probes once per engine instance', async () => {
    let probes = 0;
    const native = { ...fakeNative({ script() {} }), getNativeCapabilities: async () => { probes += 1; return ['codemode']; } };
    const e = createNativeQuickJsEngine({ native });
    await e.available(); await e.available();
    expect(probes).toBe(1);
  });
  it('a crash marks the engine unhealthy for the rest of the process', async () => {
    const native = fakeNative({ script: ({ finish }) => finish({ ok: false, reason: 'crashed' }) });
    const e = createNativeQuickJsEngine({ native });
    expect((await e.execute({ program: 'x', tools: [], budgets, onToolCall: async () => [] })).error.category).toBe('runtime-crash');
    expect(await e.available()).toEqual({ ok: false, reason: 'crashed' });
  });
  it('the unavailable engine reports category unavailable', async () => {
    expect((await unavailableEngine.available()).ok).toBe(false);
    expect((await unavailableEngine.execute()).error.category).toBe('unavailable');
  });
});

describe('engine.execute classification', () => {
  it('sends the wire payload with only the contract budget keys', async () => {
    const native = fakeNative({ script: ({ finish }) => finish({ ok: true, payload: resultPayload() }) });
    const r = await createNativeQuickJsEngine({ native }).execute({ program: 'return 1', tools: ['read'], budgets, onToolCall: async () => [] });
    expect(r).toMatchObject({ status: 'ok', value: { n: 1 }, engine: 'native-quickjs' });
    expect(native.state.payload.op).toBe('codemode');
    expect(native.state.payload.payload).toMatchObject({ contract: 'ukit.codemode.exec/1', program: 'return 1', tools: ['read'] });
    expect(Object.keys(native.state.payload.payload.budgets).sort()).toEqual(['deadlineMs', 'heapBytes', 'maxBatch', 'maxProgramBytes', 'maxResultBytes', 'maxToolCalls', 'maxToolResultBytes', 'stackBytes']);
    expect(r.stats.initUs).toBe(7);
  });
  it('answers tool-call frames in order and forwards results by id', async () => {
    const native = fakeNative({
      script: async ({ onFrame, sent, finish }) => {
        onFrame(frame(1, [{ id: 'a', tool: 'read', args: { path: 'x' } }, { id: 'b', tool: 'stat', args: {} }]));
        await new Promise((r) => setTimeout(r, 20));
        finish({ ok: true, payload: resultPayload({ value: JSON.stringify(sent.length) }) });
      },
    });
    const seen = [];
    const r = await createNativeQuickJsEngine({ native }).execute({ program: 'x', tools: ['read', 'stat'], budgets, onToolCall: async (calls, meta) => { seen.push([calls.map((c) => c.id), meta.seq]); return [{ id: 'b', ok: true, value: 2 }, { id: 'a', ok: true, value: 1 }]; } });
    expect(seen).toEqual([[['a', 'b'], 1]]);
    expect(native.sent[0]).toEqual({ type: 'tool-result', seq: 1, results: [{ id: 'a', ok: true, value: 1 }, { id: 'b', ok: true, value: 2 }] });
    expect(r.value).toBe(1);
  });
  it('a throwing onToolCall becomes internal error results, not a crash', async () => {
    const native = fakeNative({ script: async ({ onFrame, finish }) => { onFrame(frame(1, [{ id: 'a', tool: 'read', args: {} }])); await new Promise((r) => setTimeout(r, 10)); finish({ ok: true, payload: resultPayload() }); } });
    await createNativeQuickJsEngine({ native }).execute({ program: 'x', tools: ['read'], budgets, onToolCall: async () => { throw new Error('x'); } });
    expect(native.sent[0].results[0]).toMatchObject({ id: 'a', ok: false, error: { category: 'internal' } });
  });
  it('spawn and startup failures are runtime-init and do not mark the engine unhealthy', async () => {
    for (const reason of ['spawn-failed', 'not-installed', 'startup']) {
      const e = createNativeQuickJsEngine({ native: fakeNative({ script: ({ finish }) => finish({ ok: false, reason }) }) });
      expect((await e.execute({ program: 'x', tools: [], budgets, onToolCall: async () => [] })).error.category, reason).toBe('runtime-init');
      expect((await e.available()).ok).toBe(true);
    }
  });
  it('maps program errors: syntax, memory and unknown names', async () => {
    const run = async (error) => createNativeQuickJsEngine({ native: fakeNative({ script: ({ finish }) => finish({ ok: true, payload: resultPayload({ status: 'error', value: undefined, error }) }) }) }).execute({ program: 'x', tools: [], budgets, onToolCall: async () => [] });
    expect((await run({ category: 'syntax', message: 'bad', line: 3 })).error).toMatchObject({ category: 'syntax', line: 3 });
    expect((await run({ category: 'memory', message: 'oom' })).error.category).toBe('memory');
    expect((await run({ category: 'exception', message: 'TypeError' })).error.category).toBe('model-output');
    expect((await run({ category: 'weird', message: 'z' })).error.category).toBe('internal');
  });
  it('rejects an incompatible result contract and oversized values', async () => {
    const run = async (payload) => createNativeQuickJsEngine({ native: fakeNative({ script: ({ finish }) => finish({ ok: true, payload }) }) }).execute({ program: 'x', tools: [], budgets: { ...budgets, maxResultBytes: 10 }, onToolCall: async () => [] });
    expect((await run({ ...resultPayload(), contract: 'ukit.codemode.result/2' })).error.category).toBe('runtime-crash');
    expect((await run(resultPayload({ value: JSON.stringify('x'.repeat(50)) }))).error.category).toBe('output-too-large');
    expect((await run(resultPayload({ value: 'not json' }))).error.category).toBe('runtime-crash');
  });
  it('bad frames (seq going backwards, oversized batch) kill the child and report runtime-crash / tool-call-limit', async () => {
    const e1 = createNativeQuickJsEngine({ native: fakeNative({ script: ({ onFrame }) => { onFrame(frame(2, [{ id: 'a', tool: 'read', args: {} }])); onFrame(frame(1, [{ id: 'b', tool: 'read', args: {} }])); } }) });
    const n1 = await e1.execute({ program: 'x', tools: ['read'], budgets, onToolCall: async () => [] });
    expect(n1.error.category).toBe('runtime-crash');
    const big = frame(1, Array.from({ length: 17 }, (_, i) => ({ id: `c${i}`, tool: 'read', args: {} })));
    const native2 = fakeNative({ script: ({ onFrame }) => onFrame(big) });
    const n2 = await createNativeQuickJsEngine({ native: native2 }).execute({ program: 'x', tools: ['read'], budgets, onToolCall: async () => [] });
    expect(n2.error.category).toBe('tool-call-limit');
    expect(native2.state.killed).toBeGreaterThan(0);
  });
  it('hard-kills at deadline plus grace and reports timeout', async () => {
    const native = fakeNative({ script: () => {} });
    const t0 = Date.now();
    const r = await createNativeQuickJsEngine({ native, graceMs: 50 }).execute({ program: 'x', tools: [], budgets: { ...budgets, deadlineMs: 100 }, onToolCall: async () => [] });
    expect(r.error.category).toBe('timeout');
    expect(native.state.killed).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('an abort signal sends cancel then kills after the grace period', async () => {
    const native = fakeNative({ script: () => {} });
    const ac = new AbortController();
    const pending = createNativeQuickJsEngine({ native, graceMs: 50 }).execute({ program: 'x', tools: [], budgets: { ...budgets, deadlineMs: 5000 }, signal: ac.signal, onToolCall: async () => [] });
    setTimeout(() => ac.abort(), 20);
    const r = await pending;
    expect(native.sent).toContainEqual({ type: 'cancel' });
    expect(r.error.category).toBe('cancelled');
    expect(native.state.killed).toBeGreaterThan(0);
  });
  it('an already-aborted signal never starts a session', async () => {
    const native = fakeNative({ script: () => {} });
    const ac = new AbortController(); ac.abort();
    const r = await createNativeQuickJsEngine({ native }).execute({ program: 'x', tools: [], budgets, signal: ac.signal, onToolCall: async () => [] });
    expect(r.error.category).toBe('cancelled');
    expect(native.state.opened).toBe(0);
  });
  it('removes its abort listener on every exit path', async () => {
    const native = fakeNative({ script: ({ finish }) => finish({ ok: true, payload: resultPayload() }) });
    const ac = new AbortController();
    let added = 0; let removed = 0;
    const add = ac.signal.addEventListener.bind(ac.signal); const rem = ac.signal.removeEventListener.bind(ac.signal);
    ac.signal.addEventListener = (...a) => { added += 1; return add(...a); };
    ac.signal.removeEventListener = (...a) => { removed += 1; return rem(...a); };
    await createNativeQuickJsEngine({ native }).execute({ program: 'x', tools: [], budgets, signal: ac.signal, onToolCall: async () => [] });
    expect(added).toBe(1);
    expect(removed).toBe(1);
  });
});

describe('validateToolCallFrame', () => {
  const ok = { lastSeq: 0, maxBatch: 16 };
  it('accepts a well-formed frame', () => {
    expect(validateToolCallFrame(frame(1, [{ id: 'a.1', tool: 'read', args: { path: 'x' } }]), ok)).toMatchObject({ ok: true, calls: [{ id: 'a.1', tool: 'read' }] });
  });
  it('rejects bad shapes, ids, duplicate ids and non-monotonic seq', () => {
    expect(validateToolCallFrame(frame(1, []), ok).ok).toBe(false);
    expect(validateToolCallFrame(frame(1, [{ id: 'bad id', tool: 'read' }]), ok).ok).toBe(false);
    expect(validateToolCallFrame(frame(1, [{ id: 'a', tool: 'read' }, { id: 'a', tool: 'read' }]), ok).ok).toBe(false);
    expect(validateToolCallFrame(frame(1, [{ id: 'a', tool: 'rm -rf' }]), ok).ok).toBe(false);
    expect(validateToolCallFrame(frame(1, [{ id: 'a', tool: 'read' }]), { ...ok, lastSeq: 1 }).ok).toBe(false);
    expect(validateToolCallFrame({ type: 'progress', kind: 'tool-call', seq: 'x', calls: [] }, ok).ok).toBe(false);
    expect(validateToolCallFrame(null, ok).ok).toBe(false);
  });
  it('flags batch and cumulative call limits and oversized frames', () => {
    expect(validateToolCallFrame(frame(1, Array.from({ length: 3 }, (_, i) => ({ id: `c${i}`, tool: 'read' }))), { ...ok, maxBatch: 2 }).category).toBe('tool-call-limit');
    expect(validateToolCallFrame(frame(1, [{ id: 'a', tool: 'read' }]), { ...ok, callsSoFar: 5, maxToolCalls: 5 }).category).toBe('tool-call-limit');
    expect(validateToolCallFrame(frame(1, [{ id: 'a', tool: 'read', args: { blob: 'x'.repeat(2 * 1024 * 1024) } }]), ok).category).toBe('output-too-large');
  });
  it('ignores non tool-call progress frames', () => {
    expect(validateToolCallFrame({ type: 'progress', kind: 'log' }, ok).ignore).toBe(true);
  });
});

// --- real binary ---------------------------------------------------------------------------------------------------------
const LOCAL = path.resolve('native/target/release/ukit-native');
const realEnv = fs.existsSync(LOCAL) ? { ...process.env, UKIT_NATIVE_BIN: LOCAL } : process.env;
function advertisesCodemode() {
  try {
    resetNativeBackendCache();
    const r = runNativeOpSync('handshake', {}, { env: realEnv, timeoutMs: 5000 });
    return Boolean(r?.ok && r.value?.capabilities?.includes('codemode'));
  } catch { return false; }
}
const HAVE = advertisesCodemode();
const real = HAVE ? it : it.skip;
const why = HAVE ? '' : ' [skipped: no ukit-native binary advertising "codemode" (build native/ or install a prebuild; CI native job does not build it)]';

describe('real ukit-native codemode op', () => {
  real(`runs a program and returns its value${why}`, async () => {
    const e = createNativeQuickJsEngine({ env: realEnv });
    expect((await e.available()).ok).toBe(true);
    const r = await e.execute({ program: 'return 1 + 1;', tools: ['read'], budgets: { ...DEFAULT_BUDGETS, deadlineMs: 5000 }, onToolCall: async () => [] });
    expect(r).toMatchObject({ status: 'ok', value: 2 });
  });
  real(`round-trips a tool call through onToolCall${why}`, async () => {
    const e = createNativeQuickJsEngine({ env: realEnv });
    const r = await e.execute({ program: 'const r = await tools.read({path: "a.txt"}); return r.text.toUpperCase();', tools: ['read'], budgets: { ...DEFAULT_BUDGETS, deadlineMs: 5000 }, onToolCall: async (calls) => calls.map((c) => ({ id: c.id, ok: true, value: { text: 'abc' } })) });
    expect(r).toMatchObject({ status: 'ok', value: 'ABC' });
  });
  real(`reports a syntax error and stops a runaway loop within the deadline${why}`, async () => {
    const e = createNativeQuickJsEngine({ env: realEnv, graceMs: 500 });
    const syn = await e.execute({ program: 'return (;', tools: [], budgets: { ...DEFAULT_BUDGETS, deadlineMs: 5000 }, onToolCall: async () => [] });
    expect(syn.status).toBe('error');
    expect(['syntax', 'model-output']).toContain(syn.error.category);
    const t0 = Date.now();
    const spin = await e.execute({ program: 'while (true) {}', tools: [], budgets: { ...DEFAULT_BUDGETS, deadlineMs: 300 }, onToolCall: async () => [] });
    expect(spin.status).toBe('error');
    expect(['timeout', 'cpu']).toContain(spin.error.category);
    expect(Date.now() - t0).toBeLessThan(5000);
  });
});
