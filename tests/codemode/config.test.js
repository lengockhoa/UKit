// codeMode runtime config: defaults, validator and the update-time merge (user keys win, missing keys take defaults).
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { CODE_MODE_DEFAULTS } from '../../template_project/.claude/ukit/codemode/policy.mjs';

const check = (codeMode) => validateRuntimeConfig({ ...buildDefaultRuntimeConfig(), codeMode });
const errorsFor = (codeMode) => check(codeMode).errors.filter((e) => e.startsWith('codeMode'));

describe('codeMode defaults', () => {
  it('is off, auto, read-only by default', () => {
    const c = buildDefaultRuntimeConfig().codeMode;
    expect(c).toMatchObject({ enabled: false, mode: 'auto', writes: false });
    expect(c.breaker).toEqual({ threshold: 2, cooldownMs: 60000, maxCooldownMs: 900000, halfOpenProbes: 1, budgetViolationThreshold: 3 });
    expect(c.budgets.maxIntermediateBytes).toBe(8 * 1024 * 1024);
  });
  it('matches the runtime policy defaults', () => {
    const c = buildDefaultRuntimeConfig().codeMode;
    for (const key of Object.keys(c)) expect(c[key]).toEqual(CODE_MODE_DEFAULTS[key]);
  });
  it('the default config validates', () => {
    expect(validateRuntimeConfig(buildDefaultRuntimeConfig()).errors).toEqual([]);
  });
  it('the template config opts out by default', () => {
    const t = JSON.parse(fs.readFileSync('template_project/ukit/storage/config.json', 'utf8'));
    expect(t.codeMode).toEqual({ enabled: false, mode: 'auto', writes: false });
  });
});

describe('codeMode validator', () => {
  it('accepts valid values', () => {
    expect(errorsFor({ enabled: true, mode: 'prefer', writes: true, budgets: { deadlineMs: 5 } })).toEqual([]);
  });
  it('rejects a non-object', () => {
    expect(errorsFor('yes')).toHaveLength(1);
    expect(errorsFor([])).toHaveLength(1);
  });
  it('rejects a bad mode', () => {
    expect(errorsFor({ mode: 'turbo' })).toHaveLength(1);
  });
  it('rejects non-boolean enabled and writes', () => {
    expect(errorsFor({ enabled: 'true' })).toHaveLength(1);
    expect(errorsFor({ writes: 1 })).toHaveLength(1);
  });
  it('rejects non-positive numbers in every numeric section', () => {
    expect(errorsFor({ budgets: { maxToolCalls: 0 } })).toHaveLength(1);
    expect(errorsFor({ budgets: { deadlineMs: -1 } })).toHaveLength(1);
    expect(errorsFor({ breaker: { threshold: 0 } })).toHaveLength(1);
    expect(errorsFor({ breaker: { budgetViolationThreshold: 0 } })).toHaveLength(1);
    expect(errorsFor({ breaker: { budgetViolationThreshold: 3 } })).toHaveLength(0);
    expect(errorsFor({ registry: { ttlMs: 'x' } })).toHaveLength(1);
    expect(errorsFor({ diagnostics: { maxBytes: -5 } })).toHaveLength(1);
  });
  it('rejects a non-object section', () => {
    expect(errorsFor({ breaker: 3 })).toHaveLength(1);
  });
});

describe('codeMode merge on update', () => {
  const rendered = JSON.stringify(buildDefaultRuntimeConfig());
  it('keeps the owner values and fills the missing keys', () => {
    const existing = JSON.stringify({ ...buildDefaultRuntimeConfig(), codeMode: { enabled: true, mode: 'prefer' } });
    const merged = JSON.parse(mergeRuntimeConfigText(existing, rendered).text);
    expect(merged.codeMode).toMatchObject({ enabled: true, mode: 'prefer', writes: false });
    expect(merged.codeMode.breaker.threshold).toBe(2);
  });
  it('adds the whole block to a config that predates it', () => {
    const old = buildDefaultRuntimeConfig();
    delete old.codeMode;
    const merged = JSON.parse(mergeRuntimeConfigText(JSON.stringify(old), rendered).text);
    expect(merged.codeMode).toMatchObject({ enabled: false, mode: 'auto' });
  });
});
