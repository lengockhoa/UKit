// V5-04 320: the eight-way proof passes only when the journal shows eight overlapping dispatches.
import { describe, expect, it } from 'vitest';
import { measureOverlap } from '../../scripts/bench/v5-04-dispatch-overlap.mjs';

const ev = (kind, id, ts, data = {}) => ({ kind, ts, sessionKey: 's', data: { toolUseId: id, ...data } });

describe('dispatch overlap measurement', () => {
  it('counts eight overlapping dispatches and excludes an over-cap denial', () => {
    const events = [];
    for (let i = 0; i < 8; i++) events.push(ev('dispatch', `t${i}`, 100 + i));
    events.push(ev('dispatch', 't8', 120), ev('dispatch.end', 't8', 120, { reason: 'over-cap', status: 'killed' }));
    for (let i = 0; i < 8; i++) events.push(ev('dispatch.end', `t${i}`, 200 + i, { status: 'completed' }));
    const r = measureOverlap(events);
    expect(r).toMatchObject({ dispatches: 9, completed: 8, overCapDenied: 1, peakConcurrent: 8, stillOpen: 0 });
    expect(r.peakHeldMs).toBe(200 - 107);
  });
  it('sequential dispatches never reach a peak above one; the window filter drops earlier runs', () => {
    const events = [ev('dispatch', 'a', 10), ev('dispatch.end', 'a', 20), ev('dispatch', 'b', 30), ev('dispatch.end', 'b', 40)];
    expect(measureOverlap(events).peakConcurrent).toBe(1);
    expect(measureOverlap(events, { since: 25 })).toMatchObject({ dispatches: 1, peakConcurrent: 1 });
  });
  it('a drained end counts at its spooled time, not the drain time', () => {
    const late = { ...ev('dispatch.end', 'a', 900), spooledAt: 20 };
    const events = [ev('dispatch', 'a', 10), late, ev('dispatch', 'b', 30), ev('dispatch.end', 'b', 40)];
    expect(measureOverlap(events).peakConcurrent).toBe(1);
  });
});
