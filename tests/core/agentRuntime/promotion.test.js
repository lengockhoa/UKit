import { describe, it, expect, vi } from 'vitest';
import { selectWaitPolicy } from '../../../src/core/agentRuntime/promotion.js';

const PROFILE = Object.freeze({
  version: 1,
  classes: Object.freeze({
    short: Object.freeze({ promoteAfterMs: null }),
    long: Object.freeze({ promoteAfterMs: 5000 }),
  }),
  fallback: 'foreground',
});

function res(pressure = 'normal') {
  return { pressure };
}

describe('selectWaitPolicy', () => {
  it('long-class op at normal pressure → handle, reason names class + threshold', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('normal'));
    expect(r.mode).toBe('handle');
    expect(r.reason).toContain('long');
    expect(r.reason).toContain('5000');
    expect(Object.isFrozen(r)).toBe(true);
  });

  it('long-class op at elevated pressure → handle', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('elevated'));
    expect(r.mode).toBe('handle');
  });

  it('short-class op → foreground with class reason', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'short' }, res());
    expect(r.mode).toBe('foreground');
    expect(r.reason).toContain('short');
  });

  it('long-class op under critical pressure → foreground pressure:critical', () => {
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res('critical'));
    expect(r.mode).toBe('foreground');
    expect(r.reason).toBe('pressure:critical');
  });

  it('absent profile → foreground profile:absent, no throw', () => {
    for (const p of [undefined, null, 42, 'x']) {
      const r = selectWaitPolicy(p, { class: 'long' }, res());
      expect(r.mode).toBe('foreground');
      expect(r.reason).toBe('profile:absent');
    }
  });

  it('version mismatch → foreground profile:version', () => {
    const r = selectWaitPolicy({ ...PROFILE, version: 2 }, { class: 'long' }, res());
    expect(r.mode).toBe('foreground');
    expect(r.reason).toBe('profile:version');
  });

  it('unknown op class / missing class → foreground class:unknown', () => {
    expect(selectWaitPolicy(PROFILE, { class: 'mystery' }, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, {}, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, undefined, res()).reason).toBe('class:unknown');
    expect(selectWaitPolicy(PROFILE, { class: 'long' }, res()).mode).toBe('handle');
  });

  it('malformed classes map → foreground, typed reason, never throws/undefined', () => {
    const r1 = selectWaitPolicy({ version: 1, classes: {} }, { class: 'long' }, res());
    expect(r1.mode).toBe('foreground');
    expect(r1.reason).toBe('class:unknown');
    const r2 = selectWaitPolicy({ version: 1, classes: null }, { class: 'long' }, res());
    expect(r2.mode).toBe('foreground');
    expect(r2).toBeDefined();
  });

  it('cold-start race: repeated calls deterministic, no side-effect fn invoked', () => {
    const emit = vi.fn();
    const a = selectWaitPolicy(PROFILE, { class: 'long', emit }, res());
    const b = selectWaitPolicy(PROFILE, { class: 'long', emit }, res());
    expect(a).toEqual(b);
    expect(emit).not.toHaveBeenCalled();
  });

  it('result frozen; profile input not mutated', () => {
    const snapshot = JSON.stringify(PROFILE);
    const r = selectWaitPolicy(PROFILE, { class: 'long' }, res());
    expect(Object.isFrozen(r)).toBe(true);
    expect(JSON.stringify(PROFILE)).toBe(snapshot);
    expect(Object.isFrozen(PROFILE.classes.long)).toBe(true);
  });
});
