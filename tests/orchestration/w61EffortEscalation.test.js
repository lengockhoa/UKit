import { describe, it, expect } from 'vitest';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const mod = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/playbook-execution.mjs')).href);
const { resolveStepEffort, HOST_EFFORT_BINDING, FEATURE_IMPLEMENTATION_STEPS, normalizeHost } = mod;

describe('worker effort resolution and escalation', () => {
  // V5-05 #161
  it('defaults to medium effort and is not justified without complexity evidence', () => {
    const r = resolveStepEffort({ complexity: 'medium' }, { host: 'claude-code' });
    expect(r).toEqual({ effort: 'medium', binding: 'dispatch-param', justified: false, suppressed: false });
  });
  // V5-05 #161
  it('escalates to high for a high complexity step on a dispatch-param host', () => {
    const r = resolveStepEffort({ complexity: 'high' }, { host: 'omp' });
    expect(r.effort).toBe('high');
    expect(r.justified).toBe(true);
  });
  // V5-05 #174
  it('escalates after two failures and not after one', () => {
    expect(resolveStepEffort({ complexity: 'low' }, { failures: 1 }).effort).toBe('medium');
    expect(resolveStepEffort({ complexity: 'low' }, { failures: 2 }).effort).toBe('high');
  });
  // V5-05 #177
  it('ready condition is the complexityHigh flag from observed state', () => {
    expect(resolveStepEffort({ complexity: 'low' }, { complexityHigh: true }).justified).toBe(true);
    expect(resolveStepEffort({ complexity: 'low' }, { complexityHigh: 'yes' }).justified).toBe(false);
  });
  // V5-05 #172
  it('a capability change from claude-code to codex suppresses the effort at decision time', () => {
    const step = { complexity: 'high' };
    expect(resolveStepEffort(step, { host: 'claude-code' }).effort).toBe('high');
    const r = resolveStepEffort(step, { host: 'codex' });
    expect(r).toEqual({ effort: 'medium', binding: 'none', justified: true, suppressed: true });
  });
  // V5-05 #169
  it('the handoff keeps justification visible when suppressed so the next caller knows why', () => {
    const r = resolveStepEffort({ complexity: 'high' }, { host: 'codex' });
    expect(r.justified && r.suppressed).toBe(true);
  });
  // V5-05 #178
  it('host binding table is frozen and covers the three engines', () => {
    expect(Object.isFrozen(HOST_EFFORT_BINDING)).toBe(true);
    expect(HOST_EFFORT_BINDING).toEqual({ 'claude-code': 'dispatch-param', omp: 'dispatch-param', codex: 'none' });
  });
  // V5-05 #180
  it('unknown or missing host falls back to claude-code binding and missing step stays medium', () => {
    expect(normalizeHost('Oh-My-Pi')).toBe('omp');
    expect(normalizeHost(undefined)).toBe('claude-code');
    expect(resolveStepEffort(undefined, {}).effort).toBe('medium');
    expect(resolveStepEffort({ complexity: 'high' }, { host: 'weird' }).binding).toBe('dispatch-param');
  });
  // V5-05 #175
  it('risk and tier never raise effort', () => {
    const r = resolveStepEffort({ complexity: 'low', tier: 'smart', risk: 'high' }, {});
    expect(r.effort).toBe('medium');
  });
  // V5-05 #176
  it('every declared feature step has an effort consistent with resolution of its complexity', () => {
    for (const s of FEATURE_IMPLEMENTATION_STEPS) {
      const r = resolveStepEffort(s, { host: 'claude-code' });
      expect(r.effort === 'high').toBe(s.complexity === 'high');
    }
  });
});
