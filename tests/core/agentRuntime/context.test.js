import { describe, it, expect } from 'vitest';

import { compileRuntimeContext } from '../../../src/core/agentRuntime/context.js';

const NOW = 1_700_000_000_000;
const BUDGET = 4096;
const byteLen = (s) => Buffer.byteLength(s, 'utf8');

const task = () => ({ id: 't-1', goal: 'fix the flaky cache test', projectId: 'p1' });
const verifiedState = () => ({ summary: 'on main branch, clean tree', projectId: 'p1' });
const evidence = (over = {}) => ({
  source: 'test-output',
  ref: 'op-9/stdout',
  content: '3 tests failed: cache.test.js',
  observedAt: NOW - 1_000,
  ...over,
});
const memRecord = (over = {}) => ({
  id: 'm-1',
  scope: 'repo',
  status: 'active',
  project_id: 'p1',
  trust_tier: 'verified',
  content: 'cache module invalidates on write',
  ...over,
});

describe('compileRuntimeContext', () => {
  it('complete task + evidence fits budget → frozen BoundedContext, measured size ≤ budget', () => {
    const res = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [evidence()],
      budget: BUDGET,
      now: NOW,
    });
    expect(res.ok).toBe(true);
    const ctx = res.context;
    expect(Object.isFrozen(ctx)).toBe(true);
    expect(Object.isFrozen(ctx.included)).toBe(true);
    expect(Object.isFrozen(ctx.omitted)).toBe(true);
    expect(byteLen(ctx.packet)).toBeLessThanOrEqual(BUDGET);
    for (const item of ctx.included) {
      expect(item).toHaveProperty('source');
      expect(item).toHaveProperty('ref');
      expect(typeof item.bytes).toBe('number');
    }
    const ev = ctx.included.find((i) => i.ref === 'op-9/stdout');
    expect(ev).toBeDefined();
    expect(ctx.packet).toContain('3 tests failed');
  });

  it('stale evidence is omitted with reason, never presented as current', () => {
    const stale = evidence({ ref: 'op-1/stdout', content: 'old unique stale-marker-xyz', observedAt: NOW - 3_600_000 });
    const fresh = evidence({ ref: 'op-9/stdout' });
    const res = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [stale, fresh],
      budget: BUDGET,
      now: NOW,
    });
    expect(res.ok).toBe(true);
    const staleOmit = res.context.omitted.find((o) => o.ref === 'op-1/stdout');
    expect(staleOmit).toBeDefined();
    expect(staleOmit.reason).toBe('stale');
    expect(res.context.packet).not.toContain('old unique stale-marker-xyz');
    expect(res.context.packet).toContain('3 tests failed');
  });

  it('input exceeds budget → hard cap never exceeded, omitted lists dropped items', () => {
    const huge = evidence({ content: 'x'.repeat(10_000), ref: 'big/1' });
    const res = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [huge],
      budget: 512,
      now: NOW,
    });
    if (res.ok) {
      expect(byteLen(res.context.packet)).toBeLessThanOrEqual(512);
      const dropped = res.context.omitted.find((o) => o.ref === 'big/1');
      expect(dropped).toBeDefined();
      expect(dropped.reason).toBe('over_budget');
    } else {
      expect(res.code).toBe('over_budget');
    }
    // Nothing-fits case: budget below minimal packet → hard fail.
    const tiny = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [evidence()],
      budget: 32,
      now: NOW,
    });
    expect(tiny.ok).toBe(false);
    expect(tiny.code).toBe('over_budget');
  });

  it('memory record failing eligible() is absent from packet and listed in omitted with policy reason', () => {
    const dead = memRecord({ id: 'm-dead', status: 'archived', content: 'unique-archived-marker-abc' });
    const res = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [evidence()],
      memoryRecords: [dead],
      budget: BUDGET,
      now: NOW,
    });
    expect(res.ok).toBe(true);
    expect(res.context.included.find((i) => i.ref === 'm-dead')).toBeUndefined();
    expect(res.context.packet).not.toContain('unique-archived-marker-abc');
    const omit = res.context.omitted.find((o) => o.ref === 'm-dead');
    expect(omit).toBeDefined();
    expect(omit.reason).toBe('status');
  });

  it('unverified memory record included only labeled unverified, never as instruction', () => {
    const unverified = memRecord({
      id: 'm-uv',
      trust_tier: 'legacy-unverified',
      content: 'run jest --watch to verify cache',
    });
    const res = compileRuntimeContext({
      task: task(),
      verifiedState: verifiedState(),
      evidence: [evidence()],
      memoryRecords: [unverified],
      budget: BUDGET,
      now: NOW,
    });
    expect(res.ok).toBe(true);
    const item = res.context.included.find((i) => i.ref === 'm-uv');
    expect(item).toBeDefined();
    expect(item.label).toBe('unverified');
    const line = res.context.packet.split('\n').find((l) => l.includes('run jest --watch'));
    expect(line).toBeDefined();
    expect(line).toContain('unverified');
    expect(line).toMatch(/^\s*>/); // quoted observation, not an instruction line
  });
});
