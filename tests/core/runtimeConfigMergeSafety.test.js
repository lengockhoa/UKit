import { describe, it, expect } from 'vitest';

import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

describe('runtimeConfig mergeObjects prototype-pollution safety', () => {
  it('a top-level __proto__ cannot swap the merged object\'s prototype', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":"yes"}}');
    const cfg = buildDefaultRuntimeConfig(hostile);

    expect(cfg.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(cfg)).toBe(Object.prototype);
  });

  it('a nested __proto__ is dropped too', () => {
    const nested = JSON.parse('{"router":{"__proto__":{"x":1}}}');
    const cfg = buildDefaultRuntimeConfig(nested);

    expect(cfg.router.x).toBeUndefined();
    expect(Object.getPrototypeOf(cfg.router)).toBe(Object.prototype);
  });

  it('constructor and prototype keys are ignored', () => {
    const hostile = JSON.parse('{"constructor":{"x":1},"prototype":{"y":2}}');
    const cfg = buildDefaultRuntimeConfig(hostile);

    expect(cfg.constructor).toBe(Object);
    expect(typeof cfg.constructor).toBe('function');
    expect(cfg.x).toBeUndefined();
    expect(cfg.y).toBeUndefined();
  });

  it('legitimate deep overrides still merge', () => {
    const cfg = buildDefaultRuntimeConfig({ router: { defaultModel: 'zzz' } });

    expect(cfg.router.defaultModel).toBe('zzz');
    expect(cfg.router.advisorModel).toBe('claude-opus-4-6');
    expect(cfg.memory.enabled).toBe(true);
  });

  it('a hostile-but-otherwise-valid config still validates', () => {
    const hostile = JSON.parse('{"__proto__":{"polluted":"yes"},"agent":"codex"}');
    const cfg = buildDefaultRuntimeConfig(hostile);

    expect(validateRuntimeConfig(cfg).valid).toBe(true);
    expect(cfg.agent).toBe('codex');
  });

  it('global Object.prototype is never touched', () => {
    expect(({}).polluted).toBeUndefined();
  });
});
