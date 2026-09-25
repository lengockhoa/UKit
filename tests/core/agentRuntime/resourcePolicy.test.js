import { describe, it, expect } from 'vitest';
import { selectResourcePolicy, RESOURCE_ACTIONS } from '../../../src/core/agentRuntime/resourcePolicy.js';

const VALID_ACTIONS = ['emit', 'coalesce', 'defer'];

describe('RESOURCE_ACTIONS', () => {
  it('exports the frozen action vocabulary — no drop exists', () => {
    expect([...RESOURCE_ACTIONS]).toEqual(VALID_ACTIONS);
    expect(Object.isFrozen(RESOURCE_ACTIONS)).toBe(true);
    expect(RESOURCE_ACTIONS).not.toContain('drop');
  });
});

describe('selectResourcePolicy', () => {
  it('1: progress observation under elevated pressure → coalesce|defer, bounded deferral, typed reason', () => {
    const d = selectResourcePolicy({ cpuPressure: 'elevated', eventClass: 'progress', queueDepth: 3 });
    expect(['coalesce', 'defer']).toContain(d.action);
    expect(Number.isFinite(d.maxDeferMs)).toBe(true);
    expect(d.maxDeferMs).toBeGreaterThan(0);
    expect(typeof d.reason).toBe('string');
    expect(d.reason.length).toBeGreaterThan(0);
  });

  it('2: terminal/failure/permission/user-input under critical pressure + deep queue → always emit', () => {
    for (const eventClass of ['terminal', 'failure', 'permission', 'user-input']) {
      const d = selectResourcePolicy({ cpuPressure: 'critical', eventClass, queueDepth: 100 });
      expect(d.action).toBe('emit');
      expect(d.maxDeferMs).toBeUndefined();
    }
  });

  it('2b: critical classes emit under every pressure/queueDepth combination', () => {
    for (const eventClass of ['terminal', 'failure', 'permission', 'user-input']) {
      for (const cpuPressure of ['normal', 'elevated', 'critical']) {
        for (const queueDepth of [0, 1, 50, 100]) {
          const d = selectResourcePolicy({ cpuPressure, eventClass, queueDepth });
          expect(d.action).toBe('emit');
        }
      }
    }
  });

  it('3: progress under normal pressure → emit (no gratuitous deferral when idle)', () => {
    const d = selectResourcePolicy({ cpuPressure: 'normal', eventClass: 'progress', queueDepth: 0 });
    expect(d.action).toBe('emit');
  });

  it('4a: unknown eventClass → emit with class:unknown reason (fail open)', () => {
    const d = selectResourcePolicy({ cpuPressure: 'critical', eventClass: '???', queueDepth: 10 });
    expect(d.action).toBe('emit');
    expect(d.reason).toBe('class:unknown');
  });

  it('4b: malformed inputs never throw and emit with malformed reason', () => {
    for (const input of [null, undefined, {}, { cpuPressure: 'bogus', eventClass: 'progress', queueDepth: 'x' }, 42, 'progress']) {
      const d = selectResourcePolicy(input);
      expect(d.action).toBe('emit');
      expect(['class:unknown', 'malformed']).toContain(d.reason);
    }
  });

  it('5: progress deferral is bounded — every non-emit decision carries finite positive maxDeferMs, never drop', () => {
    for (const cpuPressure of ['elevated', 'critical']) {
      for (const queueDepth of [0, 1, 3, 100, 10_000]) {
        const d = selectResourcePolicy({ cpuPressure, eventClass: 'progress', queueDepth });
        expect(VALID_ACTIONS).toContain(d.action);
        expect(d.action).not.toBe('drop');
        if (d.action !== 'emit') {
          expect(Number.isFinite(d.maxDeferMs)).toBe(true);
          expect(d.maxDeferMs).toBeGreaterThan(0);
        }
      }
    }
  });

  it('6: returned decision is frozen and inputs are unmutated', () => {
    const input = Object.freeze({ cpuPressure: 'critical', eventClass: 'progress', queueDepth: 7 });
    const snapshot = JSON.stringify(input);
    const d = selectResourcePolicy(input);
    expect(Object.isFrozen(d)).toBe(true);
    expect(JSON.stringify(input)).toBe(snapshot);
  });
});
