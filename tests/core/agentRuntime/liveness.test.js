import { describe, it, expect } from 'vitest';
import { classifyObservation } from '../../../src/core/agentRuntime/liveness.js';

const POLICY = {
  silentAfterMs: 5_000,
  stallTimeoutMs: 30_000,
  wallTimeoutMs: 120_000,
  stallAction: 'observe',
};

const T0 = 1_000_000;

function sample(over = {}) {
  return {
    processAlive: true,
    bytesWritten: 0,
    lastOutputAt: T0,
    startedAt: T0,
    now: T0,
    ...over,
  };
}

describe('classifyObservation', () => {
  it('alive + new output bytes → live_progressing', () => {
    const prev = { bytesWritten: 100 };
    const s = sample({ bytesWritten: 250, now: T0 + 1_000, lastOutputAt: T0 + 1_000 });
    expect(classifyObservation(s, prev, POLICY)).toBe('live_progressing');
  });

  it('alive + fresh output timestamps even without prev → live_progressing', () => {
    const s = sample({ bytesWritten: 10, now: T0 + 1_000, lastOutputAt: T0 + 999 });
    expect(classifyObservation(s, undefined, POLICY)).toBe('live_progressing');
  });

  it('alive, silence past silentAfterMs but < stallTimeoutMs → silent_live', () => {
    const s = sample({ now: T0 + 10_000, lastOutputAt: T0 });
    expect(classifyObservation(s, { bytesWritten: 0 }, POLICY)).toBe('silent_live');
  });

  it('alive, silence past stallTimeoutMs → stalled (non-terminal, never exited)', () => {
    const s = sample({ now: T0 + 31_000, lastOutputAt: T0 });
    const r = classifyObservation(s, { bytesWritten: 0 }, POLICY);
    expect(r).toBe('stalled');
    expect(r).not.toBe('exited');
  });

  it('silence boundary: exactly silentAfterMs-1 → not silent_live when bytes grew before', () => {
    // just under silent threshold with no output ever → silent_live? no: within window, progressing baseline
    const s = sample({ now: T0 + 4_999, lastOutputAt: T0 });
    expect(classifyObservation(s, { bytesWritten: 0 }, POLICY)).toBe('live_progressing');
  });

  it('wall clock ≥ wallTimeoutMs → timeout regardless of liveness', () => {
    const s = sample({ now: T0 + 120_000, lastOutputAt: T0 + 119_999, bytesWritten: 5 });
    expect(classifyObservation(s, { bytesWritten: 4 }, POLICY)).toBe('timeout');
  });

  it('wall clock boundary: 1 ms before wallTimeoutMs is not timeout', () => {
    const s = sample({ now: T0 + 119_999, lastOutputAt: T0 + 119_000 });
    expect(classifyObservation(s, { bytesWritten: 0 }, POLICY)).not.toBe('timeout');
  });

  it('timeout wins over exited at same tick', () => {
    const s = sample({ processAlive: false, now: T0 + 120_000 });
    expect(classifyObservation(s, { bytesWritten: 0 }, POLICY)).toBe('timeout');
  });

  it('dead process before wall timeout → exited', () => {
    const s = sample({ processAlive: false, now: T0 + 2_000 });
    expect(classifyObservation(s, { bytesWritten: 0 }, POLICY)).toBe('exited');
  });

  it('malformed sample → silent_live, no throw', () => {
    expect(() => classifyObservation({}, undefined, POLICY)).not.toThrow();
    expect(classifyObservation({}, undefined, POLICY)).toBe('silent_live');
    expect(classifyObservation(null, null, POLICY)).toBe('silent_live');
    expect(classifyObservation(undefined)).toBe('silent_live');
  });

  it('missing policy fields use safe defaults (infinite windows → non-terminal)', () => {
    const s = sample({ now: T0 + 999_999_999 });
    const r = classifyObservation(s, { bytesWritten: 0 }, {});
    expect(['live_progressing', 'silent_live', 'stalled']).toContain(r);
    expect(r).not.toBe('timeout');
    expect(r).not.toBe('exited');
  });

  it('is pure: same inputs → same output, no mutation', () => {
    const s = sample({ now: T0 + 10_000 });
    const p = { bytesWritten: 0 };
    const a = classifyObservation(s, p, POLICY);
    const b = classifyObservation(s, p, POLICY);
    expect(a).toBe(b);
    expect(s.now).toBe(T0 + 10_000);
  });
});
