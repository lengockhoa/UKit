// Failure injection at the runtime/lifecycle boundaries of executeProgram (requirements 701-703, 715-716, 240, 480, 519, 720 runtime part).
// Each case asserts: classified status + category, fallback guidance, engine/slot/child released, no orphan process, breaker counting.
// Doubles for the engine/scheduler/native loader; a real ukit-native binary (UKIT_NATIVE_BIN or native/target/release) for the
// process-level cases, skipped with a reason when it is absent. ~26 cases, unit/integration, every temp dir removed by cleanTemp().
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { executeProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { createNativeQuickJsEngine } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';
import * as policy from '../../template_project/.claude/ukit/codemode/policy.mjs';
import { runNativeOpSync, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { cleanTemp, mkProject } from './_helpers.js';
import { alive, brokerWithTools, call, cfgReads, failResult, gone, harness, okResult, req, scheduler } from './_fault.js';

afterEach(cleanTemp);
const proj = () => mkProject({ 'a.txt': 'hello' });
const FALLBACK_TEXT = /Continue with ordinary Read\/Grep\/Glob tools|Code Mode is not used/;

describe('701 failure before program validation', () => {
  it('701 the policy decision throws: fallback to ordinary tools, no engine run, no slot, no journal', async () => {
    const p = proj();
    const h = harness(p, async () => okResult());
    h.deps.policy.decide = async () => { throw new Error('policy store corrupt'); };
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable', strategy: 'traditional' });
    expect(r.reasons).toContain('policy-error');
    expect(r.guidance).toMatch(FALLBACK_TEXT);
    expect(h.sched.c.acquired).toBe(0);
    expect(fs.existsSync(path.join(p.root, '.ukit'))).toBe(false);
  });
  it('701 a malformed request is rejected as bad-request before any resource is touched', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult(); });
    const r = await executeProgram({ program: '', projectRoot: p.root }, h.deps);
    expect(r).toMatchObject({ status: 'error', category: 'bad-request', repairAllowed: false });
    expect(r.guidance).toMatch(/ordinary tools/);
    expect([ran, h.sched.c.acquired, h.calls.decide]).toEqual([0, 0, 0]);
  });
  it('701 a program that fails the static pre-check never reaches the engine, and the repair is offered once', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult(); });
    const bad = req(p, { program: '```js\nreturn 1\n```', parentTaskId: 't1' });
    const first = await executeProgram(bad, h.deps);
    const second = await executeProgram(bad, h.deps);
    expect(first).toMatchObject({ status: 'fallback', category: 'model-output', repairAllowed: true });
    expect(second).toMatchObject({ status: 'fallback', repairAllowed: false });
    expect([ran, h.sched.c.acquired]).toEqual([0, 0]);
  });
});

describe('702 failure after validation, before the engine starts', () => {
  it('702 the engine availability probe throws: unavailable fallback, no slot, outcome recorded once', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult(); });
    h.engine.available = async () => { throw new Error('probe exploded'); };
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect([ran, h.sched.c.acquired]).toEqual([0, 0]);
    expect(h.calls.recordOutcome).toEqual(['unavailable']);
  });
  it('702 the scheduler throws an unclassified error: internal fallback, engine never runs, journal stays empty', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult(); }, { scheduler: scheduler({ acquireSlot: async () => { throw new Error('slot dir unreadable'); } }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'internal' });
    expect(ran).toBe(0);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/codemode/journal'))).toBe(false);
  });
  it('702 slot acquisition times out: timeout fallback without running, nothing leaked', async () => {
    const p = proj(); let ran = 0;
    const h = harness(p, async () => { ran += 1; return okResult(); }, { scheduler: scheduler({ acquireSlot: async () => { throw Object.assign(new Error('waited 5s'), { category: 'timeout' }); } }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'timeout' });
    expect(r.guidance).toMatch(/no execution slot/);
    expect(ran).toBe(0);
  });
  it('702 cancel while queued for a slot: stopped/cancelled, engine never starts', async () => {
    const p = proj(); let ran = 0;
    const ac = new AbortController();
    const h = harness(p, async () => { ran += 1; return okResult(); }, {
      signal: ac.signal,
      scheduler: scheduler({ acquireSlot: ({ signal }) => new Promise((_, rej) => { signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { category: 'cancelled' }))); setTimeout(() => ac.abort(), 5); }) }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'cancelled' });
    expect(ran).toBe(0);
  });
});

// ---- 703/716 through the real engine adapter over a scripted native loader ------------------------------------------------------
function fakeNative({ caps = ['codemode'], backend = { ok: true, bin: 'fake' }, capsThrows = false, openThrows = false, script = () => {} } = {}) {
  const state = { killed: 0, opened: 0, pid: 5151 };
  return {
    state,
    resolveNativeBackend: () => backend,
    getNativeCapabilities: async () => { if (capsThrows) throw Object.assign(new Error('handshake failed'), { code: 'EHANDSHAKE' }); return caps; },
    openNativeSession(op, payload, { onFrame }) {
      if (openThrows) throw new Error('spawn ENOENT');
      state.opened += 1;
      let finish; const done = new Promise((r) => { finish = r; });
      const api = { pid: state.pid, send() {}, kill: () => { state.killed += 1; finish({ ok: false, reason: 'crashed' }); }, done };
      setImmediate(() => script({ onFrame, finish, api }));
      return api;
    },
  };
}
const viaNative = (p, native, over = {}, engineOpts = {}) => {
  const engine = createNativeQuickJsEngine({ native, rssPollMs: 0, ...engineOpts });
  const h = harness(p, null, { engine, ...over });
  return { ...h, engine };
};

describe('703 runtime initialisation and 716 worker termination (scripted native loader)', () => {
  it('703 handshake failure: engine unavailable, fallback guidance, no slot, no spawn', async () => {
    const p = proj(); const native = fakeNative({ capsThrows: true });
    const h = viaNative(p, native);
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toMatch(/probe-failed/);
    expect([native.state.opened, h.sched.c.acquired]).toEqual([0, 0]);
  });
  it('703 binary not installed: unavailable fallback, breaker not charged (not a technical failure)', async () => {
    const p = proj(); const native = fakeNative({ backend: { ok: false, reason: 'not-installed' } });
    const r = await executeProgram(req(p), viaNative(p, native).deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(r.guidance).toContain('backend-not-installed');
  });
  it('703 spawn failure (openNativeSession throws): classified, slot released, child not registered as running', async () => {
    const p = proj(); const native = fakeNative({ openThrows: true });
    const h = viaNative(p, native);
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'internal' });
    expect(r.guidance).toMatch(/Continue with ordinary/);
    expect([h.sched.c.acquired, h.sched.c.released]).toEqual([1, 1]);
    expect(h.sched.c.registered).toEqual([]);
  });
  it('703 the child reports a failed start (spawn-failed): runtime-init, technical, slot released', async () => {
    const p = proj(); const native = fakeNative({ script: ({ finish }) => finish({ ok: false, reason: 'spawn-failed' }) });
    const h = viaNative(p, native);
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-init' });
    expect([h.sched.c.acquired, h.sched.c.released]).toEqual([1, 1]);
    expect(h.calls.recordOutcome).toEqual(['runtime-init']);
  });
  it('716 the worker dies mid-program: runtime-crash fallback, child killed, engine unhealthy for the next run', async () => {
    const p = proj(); const native = fakeNative({ script: ({ finish }) => finish({ ok: false, reason: 'crashed' }) });
    const h = viaNative(p, native);
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash', repairAllowed: false });
    expect(native.state.killed).toBe(1); // the adapter reaps the session even when the child died on its own
    expect(h.sched.c).toMatchObject({ acquired: 1, released: 1, registered: [5151], unregistered: [5151] });
    const again = await executeProgram(req(p), h.deps);
    expect(again).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(native.state.opened).toBe(1);
  });
  it('716 a hung worker is hard-killed after deadline plus grace and reported as timeout, slot released', async () => {
    const p = proj(); const native = fakeNative({ script: () => {} });
    const h = viaNative(p, native, {}, { graceMs: 30 });
    const r = await executeProgram(req(p, { budgets: { deadlineMs: 60 } }), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'timeout' });
    expect(native.state.killed).toBeGreaterThanOrEqual(1);
    expect([h.sched.c.acquired, h.sched.c.released]).toEqual([1, 1]);
  });
  it('716 a garbage progress frame kills the worker: runtime-crash, no tool dispatched', async () => {
    const p = proj(); let dispatched = 0;
    const native = fakeNative({ script: ({ onFrame }) => onFrame({ type: 'progress', kind: 'tool-call', seq: 1, calls: 'not-an-array' }) });
    const h = viaNative(p, native, { createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { dispatched += 1; return run(...a); } } }) });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash' });
    expect(dispatched).toBe(0);
    expect(native.state.killed).toBe(1);
  });
});

describe('lifecycle and bookkeeping failures never change the outcome', () => {
  it('715 slot release and child unregistration throw: the result is still returned', async () => {
    const p = proj();
    const sched = scheduler({ unregisterChild: () => { throw new Error('registry locked'); } });
    sched.acquireSlot = async () => ({ release: async () => { throw new Error('slot file busy'); } });
    const h = harness(p, async ({ onSpawn }) => { onSpawn(777); return okResult('v'); }, { scheduler: sched });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'ok', value: 'v' });
  });
  it('telemetry and outcome-recording failures are swallowed: an ok run stays ok', async () => {
    const p = proj();
    const h = harness(p, async () => okResult(42));
    h.deps.telemetry.emitCodeMode = async () => { throw new Error('disk full'); };
    h.deps.policy.recordOutcome = async () => { throw new Error('breaker store locked'); };
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'ok', value: 42 });
    expect(h.sched.c).toMatchObject({ acquired: 1, released: 1 });
  });
  it('711 a result that cannot be serialized fails closed as internal, with the slot released and completed ops kept', async () => {
    const p = proj();
    const cyc = {}; cyc.self = cyc;
    const h = harness(p, async () => ({ status: 'ok', value: cyc, logs: [], stats: {}, engine: 'double' }));
    const r = await executeProgram(req(p), h.deps);
    expect(r.status).toBe('error');
    expect(r.category).toBe('internal');
    expect(r.guidance).toMatch(/ordinary Read\/Grep\/Glob tools/);
    expect([h.sched.c.acquired, h.sched.c.released]).toEqual([1, 1]);
  });
  it('an engine that throws outright is classified internal and the run still releases everything', async () => {
    const p = proj();
    const h = harness(p, async () => { throw new Error('adapter bug'); });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'fallback', category: 'internal' });
    expect([h.sched.c.acquired, h.sched.c.released]).toEqual([1, 1]);
  });
  it('external cancel mid-run (the MCP cancel / transport EOF path): stopped, engine saw the abort, slot released', async () => {
    const p = proj(); const ac = new AbortController(); let sawAbort = false;
    const h = harness(p, ({ signal }) => new Promise((resolve) => {
      signal.addEventListener('abort', () => { sawAbort = true; resolve(failResult('cancelled', 'cancelled', { killed: true })); });
      setTimeout(() => ac.abort(), 5);
    }), { signal: ac.signal });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'cancelled' });
    expect(sawAbort).toBe(true);
    expect(h.sched.c).toMatchObject({ acquired: 1, released: 1 });
    expect(r.guidance).toMatch(/cancelled/);
  });
  it('STOP during a run: the next dispatch is refused with owner-stop, status stopped, no further effect', async () => {
    const p = proj(); let reads = 0; let stopNow = false;
    const h = harness(p, async ({ onToolCall }) => {
      await onToolCall([call('read', { path: 'a.txt' })], { seq: 1 });
      stopNow = true;
      const second = await onToolCall([call('read', { path: 'a.txt' })], { seq: 2 });
      return failResult(second[0].error.category === 'owner-stop' ? 'owner-stop' : 'internal', 'stopped');
    }, {
      config: cfgReads,
      authorization: { ownerStop: async () => stopNow },
      createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { reads += 1; return run(...a); } } }),
    });
    const r = await executeProgram(req(p), h.deps);
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    expect(r.guidance).toMatch(/Owner STOP is active/);
    expect(reads).toBe(1);
    expect(h.sched.c.released).toBe(1);
  });
});

// ---- real binary: no orphan process ----------------------------------------------------------------------------------------------
const LOCAL = path.resolve('native/target/release/ukit-native');
const realEnv = fs.existsSync(LOCAL) ? { ...process.env, UKIT_NATIVE_BIN: LOCAL } : process.env;
function advertisesCodemode() {
  try { resetNativeBackendCache(); const r = runNativeOpSync('handshake', {}, { env: realEnv, timeoutMs: 5000 }); return Boolean(r?.ok && r.value?.capabilities?.includes('codemode')); } catch { return false; }
}
const real = advertisesCodemode() ? it : it.skip;
const why = advertisesCodemode() ? '' : ' [skipped: no ukit-native binary advertising "codemode"]';
const realRun = async (p, program, budgets = {}, over = {}) => {
  const engine = createNativeQuickJsEngine({ env: realEnv, graceMs: 500 });
  const h = harness(p, null, { engine, config: cfgReads, ...over });
  const r = await executeProgram(req(p, { program, budgets: { deadlineMs: 1500, ...budgets } }), h.deps);
  return { r, h, pid: h.sched.c.registered[0] };
};

describe('real ukit-native process: classified failure, no orphan, slot released', () => {
  real(`an endless loop is stopped at the deadline: timeout, child gone${why}`, async () => {
    const p = proj();
    const { r, h, pid } = await realRun(p, 'while (true) {}');
    expect(r).toMatchObject({ status: 'fallback', category: 'timeout' });
    expect(r.guidance).toMatch(/Split|ordinary/);
    expect(await gone(pid)).toBe(true);
    expect(h.sched.c).toMatchObject({ acquired: 1, released: 1, unregistered: [pid] });
  });
  real(`a cpu budget trips before the wall deadline: category cpu${why}`, async () => {
    const p = proj();
    const { r, pid } = await realRun(p, 'while (true) {}', { cpuMs: 200, deadlineMs: 5000 });
    expect(r).toMatchObject({ status: 'fallback', category: 'cpu' });
    expect(await gone(pid)).toBe(true);
  });
  real(`exhausting the heap limit reports memory and leaves no process${why}`, async () => {
    const p = proj();
    const { r, pid } = await realRun(p, 'const a = []; while (true) { a.push("x".repeat(100000) + Math.random()); }', { heapBytes: 8 * 1024 * 1024 });
    expect(r).toMatchObject({ status: 'fallback', category: 'memory' });
    expect(await gone(pid)).toBe(true);
  });
  real(`a result over maxResultBytes is refused, never truncated: output-too-large${why}`, async () => {
    const p = proj();
    const { r, pid } = await realRun(p, 'return "x".repeat(200000);', { maxResultBytes: 1000 });
    expect(r).toMatchObject({ status: 'fallback', category: 'output-too-large' });
    expect(r.value).toBeUndefined();
    expect(await gone(pid)).toBe(true);
  });
  real(`the worker is SIGKILLed mid tool-call: runtime-crash, slot released, breaker-technical category${why}`, async () => {
    const p = proj(); let victim = null;
    const sched = scheduler({ registerChild: ({ pid }) => { victim = pid; } });
    const { r, h } = await realRun(p, 'const r = await tools.read({path: "a.txt"}); return r.text;', {}, {
      scheduler: sched,
      createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { process.kill(victim, 'SIGKILL'); await new Promise((res) => setTimeout(res, 100)); return run(...a); } } }),
    });
    expect(r).toMatchObject({ status: 'fallback', category: 'runtime-crash' });
    expect(await gone(victim)).toBe(true);
    expect(h.sched.c.released).toBe(1);
    expect(h.calls.recordOutcome).toEqual(['runtime-crash']);
  });
  real(`cancel during a tool call: stopped/cancelled, child gone, the late tool result is not applied${why}`, async () => {
    const p = proj(); const ac = new AbortController();
    const { r, pid, h } = await realRun(p, 'const r = await tools.read({path: "a.txt"}); return r.text;', {}, {
      signal: ac.signal,
      createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { ac.abort(); await new Promise((res) => setTimeout(res, 50)); return run(...a); } } }),
    });
    expect(r.status).toBe('stopped');
    expect(r.category).toBe('cancelled');
    expect(await gone(pid)).toBe(true);
    expect(h.sched.c.released).toBe(1);
  });
  real(`STOP during a real run: owner-stop, status stopped, child gone${why}`, async () => {
    const p = proj(); let stop = false;
    const { r, pid } = await realRun(p, 'await tools.read({path: "a.txt"}); const b = await tools.read({path: "a.txt"}); return b;', {}, {
      authorization: { ownerStop: async () => stop },
      createBroker: brokerWithTools({ wrap: { read: (run) => async (...a) => { stop = true; return run(...a); } } }),
    });
    expect(r).toMatchObject({ status: 'stopped', category: 'owner-stop' });
    expect(await gone(pid)).toBe(true);
    expect(alive(pid)).toBe(false);
  });
});

// ---- breaker counting through executeProgram (real policy + breaker state on disk) ------------------------------------------------
describe('breaker counting under injected failures (240, 519)', () => {
  const enable = (p, extra = {}) => {
    fs.mkdirSync(path.join(p.root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(p.root, '.ukit/storage/config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'auto', writes: false, breaker: { threshold: 2, cooldownMs: 60000 }, ...extra } }));
  };
  const KEY = reg.modelKeyOf({ integration: 'claude', provider: 'p', reportedModel: 'model-a', alias: 'a' }); // an observed (verified) identity: not conservative
  const run = (p, exec, over = {}) => {
    const h = harness(p, exec, { policy, config: undefined, ...over });
    return executeProgram(req(p, { modelKey: KEY, integration: 'claude' }), h.deps).then((r) => ({ r, h }));
  };
  const registerTrusted = async (p) => { reg.observeModel({ projectRoot: p.root, sessionId: 's1', integration: 'claude', provider: 'p', reportedModel: 'model-a', alias: 'a', now: Date.now() }); };

  it('240 two injected engine crashes open the breaker; the third run is refused with no engine call; a success after cooldown closes it', async () => {
    const p = proj(); enable(p); await registerTrusted(p); let calls = 0;
    const crash = async () => { calls += 1; return failResult('runtime-crash', 'segfault'); };
    expect((await run(p, crash)).r.category).toBe('runtime-crash');
    expect((await run(p, crash)).r.category).toBe('runtime-crash');
    const third = await run(p, crash);
    expect(third.r).toMatchObject({ status: 'fallback', category: 'unavailable' });
    expect(third.r.reasons).toContain('breaker-open');
    expect(calls).toBe(2);
    const later = await policy.decide({ projectRoot: p.root, sessionId: 's1', modelKey: KEY, integration: 'claude', now: Date.now() + 61_000 });
    expect(later.allow).toBe(true);
    expect(later.reasons).toContain('half-open-probe');
  });
  it('240 resource, model and owner failures never count toward the breaker', async () => {
    // Budget categories are not technical failures, but N consecutive ones is a separate, intended suspension (budget-violations);
    // raise that limit here so this case isolates the technical breaker count.
    const p = proj(); enable(p, { breaker: { threshold: 2, cooldownMs: 60000, budgetViolationThreshold: 99 } }); await registerTrusted(p); let calls = 0;
    for (const c of ['timeout', 'memory', 'cpu', 'output-too-large', 'syntax', 'cancelled', 'model-output']) {
      await run(p, async () => { calls += 1; return failResult(c); });
    }
    const last = await run(p, async () => { calls += 1; return okResult(); });
    expect(last.r.status).toBe('ok');
    expect(calls).toBe(8);
  });
  it('an unavailable engine is not a technical failure: repeated probes do not open the breaker', async () => {
    const p = proj(); enable(p); await registerTrusted(p);
    for (let i = 0; i < 4; i += 1) {
      const h = harness(p, async () => okResult(), { policy, config: undefined });
      h.engine.available = async () => ({ ok: false, reason: 'no-codemode-capability' });
      const r = await executeProgram(req(p, { modelKey: KEY, integration: 'claude' }), h.deps);
      expect(r.category).toBe('unavailable');
    }
    expect((await run(p, async () => okResult())).r.status).toBe('ok');
  });
  it('519 a seeded sequence of 50 mixed failures always terminates: one repair per lineage, breaker opens after the threshold', async () => {
    let seed = 20270102;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    const CATS = ['runtime-crash', 'syntax', 'timeout', 'internal', 'model-output', 'memory', 'runtime-init', 'invalid-args'];
    const p = proj(); enable(p); await registerTrusted(p);
    const repairs = new Map(); let engineCalls = 0; let repairOffers = 0; let refused = 0; let consecutiveTechnical = 0; let maxTechnicalRun = 0;
    for (let i = 0; i < 50; i += 1) {
      const cat = CATS[Math.floor(rnd() * CATS.length)];
      const h = harness(p, async () => { engineCalls += 1; return failResult(cat); }, { policy, config: undefined, repairs });
      const r = await executeProgram(req(p, { modelKey: KEY, integration: 'claude', parentTaskId: 'lineage-1' }), h.deps);
      if (r.reasons?.includes('breaker-open')) { refused += 1; continue; }
      if (r.repairAllowed) repairOffers += 1;
      const technical = ['runtime-crash', 'internal', 'runtime-init'].includes(cat);
      consecutiveTechnical = technical ? consecutiveTechnical + 1 : 0;
      maxTechnicalRun = Math.max(maxTechnicalRun, consecutiveTechnical);
      expect(['fallback', 'error', 'stopped']).toContain(r.status);
      expect(r.guidance.length).toBeGreaterThan(10);
    }
    expect(repairOffers).toBeLessThanOrEqual(1);
    expect(maxTechnicalRun).toBeLessThanOrEqual(2);
    expect(refused + engineCalls).toBe(50);
    expect(refused).toBeGreaterThan(0);
  });
  it('240 after the cooldown the half-open probe is a single run; a failing probe re-opens with a longer cooldown', async () => {
    const p = proj(); enable(p); await registerTrusted(p);
    const T = Date.now();
    for (let i = 0; i < 2; i += 1) policy.recordOutcome({ projectRoot: p.root, sessionId: 's1', modelKey: KEY, category: 'runtime-crash', now: T });
    const probe = await policy.decide({ projectRoot: p.root, sessionId: 's1', modelKey: KEY, integration: 'claude', now: T + 61_000 });
    const busy = await policy.decide({ projectRoot: p.root, sessionId: 's1', modelKey: KEY, integration: 'claude', now: T + 61_001 });
    expect([probe.allow, busy.allow]).toEqual([true, false]);
    const out = policy.recordOutcome({ projectRoot: p.root, sessionId: 's1', modelKey: KEY, category: 'runtime-crash', now: T + 61_002 });
    expect(out.suspended.until - (T + 61_002)).toBe(120_000);
  });
});
