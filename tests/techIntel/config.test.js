import { describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

const errs = (patch) => { const c = buildDefaultRuntimeConfig(); c.techIntel = { ...c.techIntel, ...patch }; return validateRuntimeConfig(c).errors ?? validateRuntimeConfig(c); };
const list = (r) => (Array.isArray(r) ? r : r.errors ?? []).filter((e) => String(e).includes('techIntel'));

describe('techIntel config', () => {
  it('defaults are valid, enabled, autoRoute on', () => {
    const c = buildDefaultRuntimeConfig();
    expect(c.techIntel.enabled).toBe(true); expect(c.techIntel.autoRoute).toBe(true); expect(c.techIntel.timeoutMs).toBe(20000); expect(c.techIntel.maxOutputBytes).toBe(6144); expect(c.techIntel.maxHeapMb).toBeUndefined();
    expect(list(validateRuntimeConfig(c))).toEqual([]);
  });
  it.each([['enabled', 'yes'], ['autoRoute', 1], ['timeoutMs', -1], ['maxOutputBytes', 'x']])('rejects bad %s', (k, v) => {
    expect(list(errs({ [k]: v })).length).toBeGreaterThan(0);
  });
  it('legacy keys are ignored, not fatal', () => {
    expect(list(errs({ maxDepth: 'deep', maxHeapMb: 0, reaVersion: 'x' }))).toEqual([]);
  });
  it('rejects bad cache block', () => {
    expect(list(errs({ cache: { maxEntries: -1, maxBytes: 1, ttlDays: 1 } })).length).toBeGreaterThan(0);
    expect(list(errs({ cache: 'x' })).length).toBeGreaterThan(0);
  });
});
