import { describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

const errs = (patch) => { const c = buildDefaultRuntimeConfig(); c.techIntel = { ...c.techIntel, ...patch }; return validateRuntimeConfig(c).errors ?? validateRuntimeConfig(c); };
const list = (r) => (Array.isArray(r) ? r : r.errors ?? []).filter((e) => String(e).includes('techIntel'));

describe('techIntel config', () => {
  it('defaults are valid, enabled, autoRoute off', () => {
    const c = buildDefaultRuntimeConfig();
    expect(c.techIntel.enabled).toBe(true); expect(c.techIntel.autoRoute).toBe(false);
    expect(list(validateRuntimeConfig(c))).toEqual([]);
  });
  it.each([['enabled', 'yes'], ['autoRoute', 1], ['maxDepth', 'deep'], ['timeoutMs', -1], ['maxHeapMb', 0], ['maxOutputBytes', 'x']])('rejects bad %s', (k, v) => {
    expect(list(errs({ [k]: v })).length).toBeGreaterThan(0);
  });
  it('rejects bad cache block', () => {
    expect(list(errs({ cache: { maxEntries: -1, maxBytes: 1, ttlDays: 1 } })).length).toBeGreaterThan(0);
    expect(list(errs({ cache: 'x' })).length).toBeGreaterThan(0);
  });
});
