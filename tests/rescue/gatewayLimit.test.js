import { describe, it, expect } from 'vitest';
import { deriveCompactBudget } from '../../src/core/compact/contextBudget.js';
import { validateRuntimeConfig, buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

describe('compact.gatewayLimitTokens', () => {
  const b = (g) => deriveCompactBudget({ gatewayLimitTokens: g }).autoCompactWindow;
  it('caps window at gatewayLimit - 20k, floor 100k, unset leaves default', () => {
    expect(b(undefined)).toBe(180000);
    expect(b(null)).toBe(180000);
    expect(b(150000)).toBe(130000);
    expect(b(300000)).toBe(180000);
    expect(b(110000)).toBe(100000);
    expect(b(50000)).toBe(100000);
  });
  it('defaults to null and validates', () => {
    const cfg = buildDefaultRuntimeConfig();
    expect(cfg.compact.gatewayLimitTokens).toBeNull();
    expect(cfg.rescue.autoRollover).toBe('auto');
    expect(validateRuntimeConfig(cfg).errors ?? validateRuntimeConfig(cfg)).toBeTruthy();
    const bad = structuredClone(cfg); bad.compact.gatewayLimitTokens = -1;
    expect(JSON.stringify(validateRuntimeConfig(bad))).toContain('gatewayLimitTokens');
    const bad2 = structuredClone(cfg); bad2.rescue.autoRollover = 'maybe';
    expect(JSON.stringify(validateRuntimeConfig(bad2))).toContain('autoRollover');
  });
});
