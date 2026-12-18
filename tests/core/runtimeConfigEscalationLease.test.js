import { describe, it, expect } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { grantEscalationLease } from '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';

describe('orchestration.escalation lease config', () => {
  it('defaults match the lease grant defaults and validate', () => {
    const cfg = buildDefaultRuntimeConfig();
    expect(cfg.orchestration.escalation).toMatchObject({ leaseAttempts: 3, leaseTtlMs: 30 * 60 * 1000 });
    expect(JSON.stringify(validateRuntimeConfig(cfg))).not.toContain('lease');
    expect(grantEscalationLease({ config: cfg, now: 1000 })).toEqual(grantEscalationLease({ config: null, now: 1000 }));
  });

  it('configured values drive the lease', () => {
    const cfg = buildDefaultRuntimeConfig();
    cfg.orchestration.escalation = { leaseAttempts: 5, leaseTtlMs: 60000 };
    const lease = grantEscalationLease({ config: cfg, now: 1000 });
    expect(lease.expiresAt).toBe(61000);
  });

  it('rejects invalid values', () => {
    const cfg = buildDefaultRuntimeConfig();
    cfg.orchestration.escalation = { leaseAttempts: 0, leaseTtlMs: -1 };
    const errs = JSON.stringify(validateRuntimeConfig(cfg));
    expect(errs).toContain('leaseAttempts');
    expect(errs).toContain('leaseTtlMs');
  });
});
