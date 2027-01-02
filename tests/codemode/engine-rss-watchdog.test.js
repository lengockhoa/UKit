// Requirement 350: the child process memory is accounted separately from the QuickJS heap. The parent polls the child's resident set
// (ps on unix, PowerShell on Windows; no dependency) while it runs and kills it above 2 x heap + overhead, reporting category memory.
// Scripted native loader + injected probe for the logic; one real-binary case for the measurement itself. ~12 cases.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RSS_OVERHEAD_BYTES, createNativeQuickJsEngine, readChildRssBytes, rssLimitBytes } from '../../template_project/.claude/ukit/codemode/engine.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { runNativeOpSync, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const MIB = 1024 * 1024;
const budgets = { ...DEFAULT_BUDGETS, heapBytes: 16 * MIB, deadlineMs: 400 };
const LIMIT = rssLimitBytes(budgets.heapBytes);
const payload = () => ({ contract: 'ukit.codemode.result/1', status: 'ok', value: '1', logs: [], stats: {} });

/** Native double whose child stays alive until `finishAfterMs` (or until killed). */
function fakeNative({ pid = 4321, finishAfterMs = 120 } = {}) {
  const state = { killed: 0 };
  return {
    state,
    resolveNativeBackend: () => ({ ok: true }),
    getNativeCapabilities: async () => ['codemode'],
    openNativeSession() {
      let finish; const done = new Promise((r) => { finish = r; });
      const t = setTimeout(() => finish({ ok: true, payload: payload() }), finishAfterMs);
      return { pid, send() {}, kill: () => { state.killed += 1; clearTimeout(t); finish({ ok: false, reason: 'crashed' }); }, done };
    },
  };
}
const engineWith = (native, rssProbe, extra = {}) => createNativeQuickJsEngine({ native, rssProbe, rssPollMs: 10, graceMs: 50, ...extra });
const exec = (engine, b = budgets) => engine.execute({ program: 'x', tools: [], budgets: b, onToolCall: async () => [] });

describe('rssLimitBytes', () => {
  it('350 the ceiling is twice the heap limit plus a fixed native overhead', () => {
    expect(LIMIT).toBe(2 * 16 * MIB + RSS_OVERHEAD_BYTES);
    expect(rssLimitBytes(DEFAULT_BUDGETS.heapBytes)).toBe(2 * DEFAULT_BUDGETS.heapBytes + RSS_OVERHEAD_BYTES);
  });
});

describe('RSS watchdog', () => {
  it('350 a child above the ceiling is killed and reported as memory, long before the deadline', async () => {
    const native = fakeNative({ finishAfterMs: 5000 });
    const t0 = Date.now();
    const r = await exec(engineWith(native, async () => LIMIT + 1));
    expect(r.status).toBe('error');
    expect(r.error.category).toBe('memory');
    expect(r.error.message).toMatch(/child process memory/);
    expect(native.state.killed).toBe(1);
    expect(r.cleanup.killed).toBe(true);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('350 a child at exactly the ceiling is left alone and the peak RSS is reported in the stats', async () => {
    const native = fakeNative();
    const r = await exec(engineWith(native, async () => LIMIT));
    expect(r.status).toBe('ok');
    expect(r.stats.childRssBytes).toBe(LIMIT);
    expect(r.cleanup.killed).toBe(false); // the watchdog did not fire
  });
  it('350 the peak is the maximum sample, not the last one', async () => {
    const samples = [10 * MIB, 40 * MIB, 20 * MIB]; let i = 0;
    const r = await exec(engineWith(fakeNative({ finishAfterMs: 150 }), async () => samples[Math.min(i++, 2)]));
    expect(r.stats.childRssBytes).toBe(40 * MIB);
  });
  it('350 polling is sequential and stops when the run ends (no timer or probe outlives execute)', async () => {
    let inFlight = 0; let overlap = false; let calls = 0;
    const probe = async () => { inFlight += 1; if (inFlight > 1) overlap = true; calls += 1; await new Promise((res) => setTimeout(res, 15)); inFlight -= 1; return 5 * MIB; };
    await exec(engineWith(fakeNative({ finishAfterMs: 100 }), probe));
    const after = calls;
    await new Promise((res) => setTimeout(res, 120));
    expect(overlap).toBe(false);
    expect(calls).toBe(after);
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThanOrEqual(12);
  });
  it('350 an unreadable probe (three misses) stops polling; the run still completes under the heap limit and frame cap', async () => {
    let calls = 0;
    const r = await exec(engineWith(fakeNative({ finishAfterMs: 150 }), async () => { calls += 1; return null; }));
    expect(r.status).toBe('ok');
    expect(r.stats.childRssBytes).toBeUndefined();
    expect(calls).toBe(3);
  });
  it('350 a probe that throws counts as unreadable, never as a failure of the run', async () => {
    const r = await exec(engineWith(fakeNative({ finishAfterMs: 100 }), async () => { throw new Error('ps missing'); }));
    expect(r.status).toBe('ok');
  });
  it('350 a session without a pid is not polled', async () => {
    let calls = 0;
    const r = await exec(engineWith(fakeNative({ pid: null, finishAfterMs: 60 }), async () => { calls += 1; return LIMIT * 10; }));
    expect(r.status).toBe('ok');
    expect(calls).toBe(0);
  });
  it('350 rssPollMs 0 disables the watchdog entirely', async () => {
    let calls = 0;
    const r = await exec(engineWith(fakeNative({ finishAfterMs: 60 }), async () => { calls += 1; return LIMIT * 10; }, { rssPollMs: 0 }));
    expect(r.status).toBe('ok');
    expect(calls).toBe(0);
  });
});

describe('readChildRssBytes (no dependency, async, bounded)', () => {
  it('350 reads the current process and returns a plausible positive size', async () => {
    const n = await readChildRssBytes(process.pid);
    expect(n === null || n > MIB).toBe(true);
    if (process.platform !== 'win32') expect(n).toBeGreaterThan(MIB);
  });
  it('350 rejects invalid pids without spawning anything and returns null for a process that does not exist', async () => {
    let spawned = 0;
    const exec2 = (...a) => { spawned += 1; a.at(-1)(new Error('no such process'), ''); };
    expect(await readChildRssBytes(0, { exec: exec2 })).toBeNull();
    expect(await readChildRssBytes(-5, { exec: exec2 })).toBeNull();
    expect(await readChildRssBytes('12', { exec: exec2 })).toBeNull();
    expect(spawned).toBe(0);
    expect(await readChildRssBytes(2 ** 22 - 3, { exec: exec2 })).toBeNull();
    expect(spawned).toBe(1);
  });
  it('350 uses ps (KiB) on unix and PowerShell WorkingSet64 (bytes) on Windows', async () => {
    const seen = [];
    const mk = (out) => (cmd, args, opts, cb) => { seen.push([cmd, args.join(' '), opts.timeout]); cb(null, out); };
    expect(await readChildRssBytes(42, { platform: 'linux', exec: mk('  2048\n') })).toBe(2048 * 1024);
    expect(await readChildRssBytes(42, { platform: 'win32', exec: mk('5242880\r\n') })).toBe(5242880);
    expect(seen[0]).toEqual(['ps', '-o rss= -p 42', 3000]);
    expect(seen[1][0]).toBe('powershell.exe');
    expect(seen[1][1]).toMatch(/Get-Process -Id 42 .*WorkingSet64/);
  });
});

const LOCAL = path.resolve('native/target/release/ukit-native');
const realEnv = fs.existsSync(LOCAL) ? { ...process.env, UKIT_NATIVE_BIN: LOCAL } : process.env;
function haveBinary() {
  try { resetNativeBackendCache(); const r = runNativeOpSync('handshake', {}, { env: realEnv, timeoutMs: 5000 }); return Boolean(r?.ok && r.value?.capabilities?.includes('codemode')); } catch { return false; }
}
const HAVE = haveBinary();
const real = HAVE && process.platform !== 'win32' ? it : it.skip;
describe('real ukit-native child', () => {
  real('350 the real child process RSS is measured while a program runs (stats.childRssBytes), well under the ceiling [skipped without the binary / on Windows]', async () => {
    const e = createNativeQuickJsEngine({ env: realEnv, graceMs: 300, rssPollMs: 100 });
    const b = { ...DEFAULT_BUDGETS, deadlineMs: 700 };
    const r = await e.execute({ program: 'while (true) {}', tools: [], budgets: b, onToolCall: async () => [] });
    expect(r.error.category).toBe('timeout');
    expect(r.stats.childRssBytes).toBeGreaterThan(MIB);
    expect(r.stats.childRssBytes).toBeLessThan(rssLimitBytes(b.heapBytes));
  });
});
