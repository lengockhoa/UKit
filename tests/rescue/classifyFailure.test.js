// WP-R1 classifier. Advisor Phase 13 case numbers in titles.
import { describe, it, expect } from 'vitest';
import { classifyFailure, fingerprint, CLASS_TABLE, nonPrintableRatio } from '../../template_project/.claude/ukit/runtime/rescue/classify-failure.mjs';
import { loadFixtures, FAKE_KEY } from './helpers.js';

const F = loadFixtures();

describe('classifyFailure', () => {
  it('has all 15 advisor classes', () => {
    expect(Object.keys(CLASS_TABLE)).toHaveLength(15);
  });
  it('case 3: incident maps to compaction-overflow + gateway-rewrite, rollover', () => {
    const r = classifyFailure(F.incident);
    expect(r.cls).toBe(3);
    expect(r.name).toBe('compaction-overflow');
    expect(r.flags).toContain('gateway-rewrite');
    expect(['rollover', 'reconstruct']).toContain(r.action);
    expect(r.retryable).toBe(false);
  });
  it('case 1: plain prompt-too-long outside compaction', () => {
    expect(classifyFailure(F.plainOverflow).cls).toBe(1);
  });
  it('case 17: gateway misreports context size (tag + usage below window)', () => {
    const r = classifyFailure({ ...F.plainOverflow, error_details: `${F.plainOverflow.error_details} [upstream model: x]`, usage: { tokens: 100000, window: 1000000 } });
    expect(r.cls).toBe(7);
  });
  it('case 18: malformed error encoding is flagged with a byte ratio', () => {
    const r = classifyFailure(F.malformed);
    expect(r.cls).toBe(8);
    expect(r.flags).toContain('malformed-bytes');
    expect(r.byteRatio).toBeGreaterThan(0.2);
  });
  it('case 19: invalid thinking blocks', () => {
    expect(classifyFailure(F.thinking).cls).toBe(9);
  });
  it('case 20: invalid tool_use/tool_result pairing', () => {
    expect(classifyFailure(F.toolPairing).cls).toBe(10);
  });
  it('request too large -> byte limit class 4', () => {
    expect(classifyFailure(F.byteLimit).cls).toBe(4);
  });
  it.each(['auth', 'billing', 'modelNotFound'])('%s -> block, never retryable', (k) => {
    const r = classifyFailure(F[k]);
    expect(r.action).toBe('block');
    expect(r.retryable).toBe(false);
  });
  it.each(['rateLimit', 'serverError'])('%s -> wait, retryable', (k) => {
    const r = classifyFailure(F[k]);
    expect(r.action).toBe('wait');
    expect(r.retryable).toBe(true);
  });
  it('case 2: transient classes retry-wait; unknown/empty does nothing', () => {
    expect(classifyFailure({ error: 'unknown', error_details: 'weird' }).action).toBe('none');
    expect(classifyFailure({}).action).toBe('none');
  });
  it('byte ratio measure', () => {
    expect(nonPrintableRatio('abc')).toBe(0);
    expect(nonPrintableRatio('\u0000\u0001ab')).toBe(0.5);
  });
});

describe('fingerprint', () => {
  it('is a sha1 and stable regardless of message detail', () => {
    const a = fingerprint(F.incident);
    expect(a).toMatch(/^[0-9a-f]{40}$/);
    expect(fingerprint({ ...F.incident, error_details: `${F.incident.error_details} extra` })).toBe(a);
  });
  it('differs across failure kinds', () => {
    expect(fingerprint(F.incident)).not.toBe(fingerprint(F.plainOverflow));
    expect(fingerprint(F.thinking)).not.toBe(fingerprint(F.toolPairing));
  });
  it('secrets never reach classification output', () => {
    const r = classifyFailure(F.secretLeak);
    expect(JSON.stringify(r)).not.toContain(FAKE_KEY);
  });
});
