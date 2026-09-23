import { describe, it, expect } from 'vitest';
import {
  createLease,
  consumeLease,
  invalidateLease,
  isLeaseActive,
  LEASE_INVALIDATION_CODES,
  CACHE_EPOCH_MODES,
  createCacheEpoch,
  applyEpochChange,
} from '../../src/decision/lease.js';

describe('createLease / consumeLease', () => {
  it('creates a lease with granted=remaining and decrements on consume', () => {
    let lease = createLease(2, 'generation');
    expect(lease).toMatchObject({
      unit: 'generation',
      granted: 2,
      remaining: 2,
      invalidationCodes: [],
    });
    expect(isLeaseActive(lease)).toBe(true);

    lease = consumeLease(lease);
    expect(lease.remaining).toBe(1);
    expect(isLeaseActive(lease)).toBe(true);

    lease = consumeLease(lease);
    expect(lease.remaining).toBe(0);
    // expired lease → no longer active, owner must re-decide
    expect(isLeaseActive(lease)).toBe(false);
  });

  it('rejects consuming an exhausted or invalidated lease', () => {
    const spent = consumeLease(createLease(1, 'generation'));
    expect(() => consumeLease(spent)).toThrow(/lease/i);
    const dead = invalidateLease(createLease(5, 'generation'), 'new-input');
    expect(() => consumeLease(dead)).toThrow(/lease/i);
  });

  it('bounds granted to the owner-declared lease choices', () => {
    expect(() => createLease(3, 'generation', { choices: [1, 2, 5, 10] })).toThrow(/lease/i);
    expect(createLease(10, 'semantic-step', { choices: [1, 2, 5, 10] }).unit).toBe('semantic-step');
  });
});

describe('invalidateLease', () => {
  it('voids the lease for every spec invalidation code', () => {
    for (const code of LEASE_INVALIDATION_CODES) {
      const lease = invalidateLease(createLease(5, 'generation'), code);
      expect(isLeaseActive(lease)).toBe(false);
      expect(lease.invalidationCodes).toContain(code);
      expect(lease.remaining).toBe(0);
    }
  });

  it('rejects unknown invalidation codes', () => {
    expect(() => invalidateLease(createLease(5, 'generation'), 'vibes')).toThrow(/invalidation/i);
  });
});

describe('cache epoch', () => {
  it('exposes the three change modes', () => {
    expect(CACHE_EPOCH_MODES).toEqual(['pre-lane', 'native-cache-safe', 'new-epoch']);
  });

  it('keeps the epoch for a verified native cache-safe update', () => {
    const epoch = createCacheEpoch({ id: 'ep-1', prefixFingerprint: 'pfx-1' });
    const result = applyEpochChange(epoch, {
      field: 'reasoningEffort',
      verifiedNativeUpdate: true,
      preservationEvidenceRef: 'fixture:prefix-1',
    });
    expect(result.changeMode).toBe('native-cache-safe');
    expect(result.requiresPreflight).toBe(false);
    expect(result.epoch.id).toBe('ep-1');
    expect(result.epoch.preservationEvidenceRef).toBe('fixture:prefix-1');
  });

  it('closes the epoch and requires fresh preflight on an unsafe mid-epoch model change', () => {
    const epoch = createCacheEpoch({ id: 'ep-1', prefixFingerprint: 'pfx-1' });
    const result = applyEpochChange(epoch, {
      field: 'executionModelRole',
      verifiedNativeUpdate: false,
      newEpochId: 'ep-2',
    });
    expect(result.changeMode).toBe('new-epoch');
    expect(result.requiresPreflight).toBe(true);
    expect(result.closedEpoch.id).toBe('ep-1');
    expect(result.closedEpoch.status).toBe('closed');
    expect(result.epoch.id).toBe('ep-2');
    expect(result.epoch.parentId).toBe('ep-1');
    expect(result.epoch.status).toBe('open');
  });

  it('treats a change before any epoch as pre-lane', () => {
    const result = applyEpochChange(null, { field: 'executionLane' });
    expect(result.changeMode).toBe('pre-lane');
    expect(result.requiresPreflight).toBe(true);
  });
});
