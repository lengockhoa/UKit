import { describe, it, expect, vi, afterEach } from 'vitest';
import { createScheduler } from '../../src/decision/runtimeScheduler.js';

const crit = (n = 0) => ({
  action: 'local_transition',
  priority: 'critical',
  reason: 'terminal',
  id: `crit-${n}`,
});
const dec = (n = 0) => ({
  action: 'model_decision',
  priority: 'decision',
  decisionKey: 'runtime.stall_action.v1',
  reason: 'ambiguous',
  id: `dec-${n}`,
});
const prog = (key = 'k1', n = 0) => ({
  action: 'model_decision',
  priority: 'progress',
  coalesceKey: key,
  reason: 'progress',
  id: `prog-${key}-${n}`,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('createScheduler', () => {
  it('drains critical before lower tiers; decision item goes through decideFn once', async () => {
    const order = [];
    const emitFn = vi.fn((item) => order.push(`emit:${item.id ?? item.decidedBy}`));
    const decideFn = vi.fn(async (item) => {
      order.push(`decide:${item.id}`);
      return { decidedBy: 'model', decision: 'x' };
    });
    const s = createScheduler({ decideFn, emitFn });

    s.submit(dec(1));
    s.submit(crit(1));
    s.submit(crit(2));
    await s.flush();

    // both criticals emitted before any decideFn call
    expect(order.slice(0, 2)).toEqual(['emit:crit-1', 'emit:crit-2']);
    expect(decideFn).toHaveBeenCalledTimes(1);
    expect(order).toContain('decide:dec-1');
    expect(emitFn).toHaveBeenCalledTimes(3); // 2 critical + 1 decision result
  });

  it('coalesces 1000 progress items by key within window; interleaved critical never dropped', async () => {
    vi.useFakeTimers();
    const emitFn = vi.fn();
    const decideFn = vi.fn(async () => ({ decidedBy: 'model', decision: 'ok' }));
    const s = createScheduler({ decideFn, emitFn, coalesceWindowMs: 250 });

    for (let i = 0; i < 1000; i++) {
      const r = s.submit(prog('k1', i));
      expect(r).toEqual({ accepted: true });
      if (i === 500) s.submit(crit(9));
      vi.advanceTimersByTime(1); // keep inside window per key? — spread over 1000ms
    }
    // advance past window so pending progress matures
    vi.advanceTimersByTime(300);

    const report = await s.flush();
    expect(decideFn.mock.calls.filter(([it]) => it.coalesceKey === 'k1').length).toBeLessThanOrEqual(1);
    // critical emitted, never dropped/starved
    expect(emitFn.mock.calls.some(([it]) => it.id === 'crit-9')).toBe(true);
    expect(s.stats().coalesced).toBeGreaterThanOrEqual(999);
    expect(report.processed).toBeGreaterThanOrEqual(1);
  });

  it('rejects non-critical with queue_full at maxQueue; critical bypasses bound', () => {
    const s = createScheduler({ decideFn: async () => ({}), emitFn: () => {}, maxQueue: 256 });
    for (let i = 0; i < 256; i++) s.submit(dec(i));
    expect(s.submit(dec(999))).toEqual({ accepted: false, code: 'queue_full' });
    expect(s.submit(prog('kx'))).toEqual({ accepted: false, code: 'queue_full' });
    expect(s.submit(crit(5))).toEqual({ accepted: true });
    expect(s.stats().dropped).toBeGreaterThanOrEqual(2);
  });

  it('decideFn throw → invalid fallback emitted; timeout → timeout fallback; drain continues', async () => {
    vi.useFakeTimers();
    const emitted = [];
    const emitFn = vi.fn((x) => emitted.push(x));
    let calls = 0;
    const decideFn = vi.fn(async (item) => {
      calls++;
      if (item.id === 'dec-1') throw new Error('boom');
      if (item.id === 'dec-2') return new Promise(() => {}); // never resolves → timeout
      return { decidedBy: 'model', decision: 'ok' };
    });
    const s = createScheduler({ decideFn, emitFn, decisionTimeoutMs: 100 });
    s.submit(dec(1));
    s.submit(dec(2));
    s.submit(dec(3));

    const p = s.flush();
    await vi.advanceTimersByTimeAsync(200);
    await p;

    const fbInvalid = emitted.find((e) => e.decidedBy === 'fallback' && e.code === 'invalid');
    const fbTimeout = emitted.find((e) => e.decidedBy === 'fallback' && e.code === 'timeout');
    expect(fbInvalid).toBeTruthy();
    expect(fbTimeout).toBeTruthy();
    expect(decideFn).toHaveBeenCalledTimes(3); // drain continued after failures
    expect(s.stats().emitted).toBe(3);
  });

  it('close() mid-burst clears timers and summarizes pending without leaking', async () => {
    vi.useFakeTimers();
    const s = createScheduler({ decideFn: async () => ({}), emitFn: () => {}, coalesceWindowMs: 250 });
    s.submit(prog('k1', 0));
    s.submit(prog('k2', 0));
    s.submit(crit(1));
    await s.close();
    expect(vi.getTimerCount()).toBe(0);
    const st = s.stats();
    expect(st.pending).toBe(0);
    // after close, submit is rejected or harmless; flush is a no-op drain
    const r = await s.flush();
    expect(r.processed).toBe(0);
  });
});
