import { describe, it, expect } from 'vitest';
import {
  applyFixLoopEscalation, grantEscalationLease, consumeEscalationLease,
  isEscalationLeaseActive, expireEscalationLease,
} from '../../src/index/fixLoopEscalation.js';
import * as srcLease from '../../src/decision/lease.js';
import * as shipped from '../../template_project/.claude/ukit/runtime/decision-lease.mjs';

const cfg = { routing: { escalation: { stage: 'default' } }, orchestration: { escalation: { debugLoopThreshold: 2 } } };
const summary = (count) => ({ executionMode: 'local-fix', historySignals: { fixLoopCount: count } });

describe('escalation lease (v4 M2 S3)', () => {
  it('src lease is a pure re-export of the shipped module', () => {
    expect(srcLease.createLease).toBe(shipped.createLease);
  });
  it('grants a bounded lease when escalating', async () => {
    const r = await applyFixLoopEscalation({ routeSummary: summary(2), routeFingerprint: 'fp', config: cfg, now: () => 1000 });
    expect(r.action).toBe('escalate');
    const l = r.routeSummary.escalationLease;
    expect(l).toMatchObject({ granted: 3, remaining: 3, baseLane: 'local-fix', toLane: 'find-cause', expiresAt: 1000 + 30 * 60 * 1000 });
  });
  it('config bounds attempts and ttl', () => {
    const l = grantEscalationLease({ config: { orchestration: { escalation: { leaseAttempts: 1, leaseTtlMs: 50 } } }, now: 10 });
    expect([l.granted, l.expiresAt]).toEqual([1, 60]);
  });
  it('preserves within an active lease and consumes a unit', async () => {
    const first = await applyFixLoopEscalation({ routeSummary: summary(2), routeFingerprint: 'fp', config: cfg, now: () => 1000 });
    const r = await applyFixLoopEscalation({
      routeSummary: summary(0), previousRouteSummary: first.routeSummary, routeFingerprint: 'fp', config: cfg, now: () => 2000,
    });
    expect(r.action).toBe('preserve');
    expect(r.routeSummary.escalatedLane).toBe('find-cause');
    expect(r.routeSummary.escalationLease.remaining).toBe(2);
  });
  it('time expiry returns to base (no sticky escalation)', async () => {
    const first = await applyFixLoopEscalation({ routeSummary: summary(2), routeFingerprint: 'fp', config: cfg, now: () => 1000 });
    const r = await applyFixLoopEscalation({
      routeSummary: summary(0), previousRouteSummary: first.routeSummary, routeFingerprint: 'fp', config: cfg, now: () => 1000 + 31 * 60 * 1000,
    });
    expect(r.action).toBe('clear');
    expect(r.routeSummary.escalatedLane).toBeUndefined();
    expect(r.routeSummary.escalationLease).toBeUndefined();
  });
  it('attempt exhaustion returns to base', async () => {
    const prev = (await applyFixLoopEscalation({ routeSummary: summary(2), routeFingerprint: 'fp', config: { ...cfg, orchestration: { escalation: { debugLoopThreshold: 2, leaseAttempts: 1 } } }, now: () => 1 })).routeSummary;
    const a = await applyFixLoopEscalation({ routeSummary: summary(0), previousRouteSummary: prev, routeFingerprint: 'fp', config: cfg, now: () => 2 });
    expect(a.action).toBe('preserve');
    const b = await applyFixLoopEscalation({ routeSummary: summary(0), previousRouteSummary: a.routeSummary, routeFingerprint: 'fp', config: cfg, now: () => 3 });
    expect(b.action).toBe('clear');
  });
  it('a record without a lease is not sticky', async () => {
    const prev = { escalatedLane: 'find-cause', escalatedRouteFingerprint: 'fp' };
    const r = await applyFixLoopEscalation({ routeSummary: summary(0), previousRouteSummary: prev, routeFingerprint: 'fp', config: cfg });
    expect(r.action).toBe('clear');
  });
  it('helpers: consume/expire/invalidate', () => {
    const l = grantEscalationLease({ now: 0 });
    expect(isEscalationLeaseActive(l, 1)).toBe(true);
    expect(isEscalationLeaseActive(l, l.expiresAt)).toBe(false);
    expect(consumeEscalationLease(l, 1).remaining).toBe(2);
    expect(consumeEscalationLease(l, l.expiresAt)).toBeNull();
    expect(isEscalationLeaseActive(expireEscalationLease(l), 1)).toBe(false);
  });
});
