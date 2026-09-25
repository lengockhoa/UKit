/**
 * findings.test.js (TASK-002, SPEC §2 G6-FR04) — advisory findings
 * validator contract.
 *
 * Owns: evaluator-returned findings can never be promoted to fact or
 * policy — evidence-less claims rejected with reason (never silently
 * dropped), fabricated `promoted`/`applied` stripped to `unsupported`.
 * Deterministic mock payloads only; no external model call.
 */
import { describe, expect, it } from 'vitest';

import {
  FINDING_CONFIDENCE,
  validateEvaluatorFindings,
} from '../../../src/core/observability/evaluation/findings.js';

describe('validateEvaluatorFindings', () => {
  it('accepts valid findings as advisory-only (unsupported, not applied)', () => {
    const result = validateEvaluatorFindings({
      findings: [
        {
          claim: 'retry loop on checkout span',
          evidence_refs: ['trace/abc', 'trace/def'],
          confidence: 'high',
          alternatives: ['could be clock skew'],
        },
        {
          claim: 'cache hit rate dropped',
          evidence_refs: ['trace/ghi'],
          confidence: 'low',
        },
      ],
    });
    expect(result.rejected).toEqual([]);
    expect(result.findings).toHaveLength(2);
    expect(result.findings[0]).toEqual({
      claim: 'retry loop on checkout span',
      evidence_refs: ['trace/abc', 'trace/def'],
      confidence: 'high',
      alternatives: ['could be clock skew'],
      decision: 'unsupported',
      applied: false,
    });
    expect(result.findings[1]).toEqual({
      claim: 'cache hit rate dropped',
      evidence_refs: ['trace/ghi'],
      confidence: 'low',
      decision: 'unsupported',
      applied: false,
    });
    expect(Object.isFrozen(result.findings[0])).toBe(true);
  });

  it('accepts a bare array payload', () => {
    const result = validateEvaluatorFindings([
      { claim: 'x', evidence_refs: ['ref'] },
    ]);
    expect(result.findings).toHaveLength(1);
    expect(result.rejected).toEqual([]);
  });

  it('rejects missing claim with reason + index', () => {
    const result = validateEvaluatorFindings({
      findings: [
        { evidence_refs: ['ref'] },
        { claim: '', evidence_refs: ['ref'] },
        { claim: 42, evidence_refs: ['ref'] },
      ],
    });
    expect(result.findings).toEqual([]);
    expect(result.rejected).toEqual([
      { candidate_index: 0, reason: 'missing-claim' },
      { candidate_index: 1, reason: 'missing-claim' },
      { candidate_index: 2, reason: 'missing-claim' },
    ]);
  });

  it('rejects missing/empty/non-string evidence_refs', () => {
    const result = validateEvaluatorFindings({
      findings: [
        { claim: 'a' },
        { claim: 'b', evidence_refs: [] },
        { claim: 'c', evidence_refs: ['ok', 7] },
        { claim: 'd', evidence_refs: 'not-array' },
      ],
    });
    expect(result.findings).toEqual([]);
    expect(result.rejected).toEqual([
      { candidate_index: 0, reason: 'missing-evidence-refs' },
      { candidate_index: 1, reason: 'missing-evidence-refs' },
      { candidate_index: 2, reason: 'missing-evidence-refs' },
      { candidate_index: 3, reason: 'missing-evidence-refs' },
    ]);
  });

  it('strips fabricated promoted/applied decision to unsupported', () => {
    const result = validateEvaluatorFindings({
      findings: [
        {
          claim: 'enable optimization X',
          evidence_refs: ['trace/abc'],
          decision: 'promoted',
          applied: true,
        },
      ],
    });
    expect(result.rejected).toEqual([]);
    expect(result.findings[0].decision).toBe('unsupported');
    expect(result.findings[0].applied).toBe(false);
    expect('promoted' in result.findings[0]).toBe(false);
  });

  it('coerces out-of-enum confidence to unknown', () => {
    const result = validateEvaluatorFindings({
      findings: [
        { claim: 'a', evidence_refs: ['r'], confidence: 'bogus' },
        { claim: 'b', evidence_refs: ['r'], confidence: 5 },
      ],
    });
    expect(result.findings.map((f) => f.confidence)).toEqual(['unknown', 'unknown']);
    expect(FINDING_CONFIDENCE).toContain('unknown');
  });

  it('malformed payloads reject all without throwing', () => {
    for (const payload of [null, undefined, 'x', 42, true]) {
      const result = validateEvaluatorFindings(payload);
      expect(result.findings).toEqual([]);
      expect(result.rejected).toEqual([
        { candidate_index: null, reason: 'malformed-payload' },
      ]);
    }
    const result = validateEvaluatorFindings({ findings: 'nope' });
    expect(result.findings).toEqual([]);
    expect(result.rejected).toEqual([
      { candidate_index: null, reason: 'malformed-payload' },
    ]);
  });

  it('non-object candidates are rejected, never dropped', () => {
    const result = validateEvaluatorFindings({
      findings: [null, 'claim', { claim: 'ok', evidence_refs: ['r'] }],
    });
    expect(result.findings).toHaveLength(1);
    expect(result.rejected).toEqual([
      { candidate_index: 0, reason: 'missing-claim' },
      { candidate_index: 1, reason: 'missing-claim' },
    ]);
  });

  it('alternatives non-strings are filtered, absent alternatives omitted', () => {
    const result = validateEvaluatorFindings({
      findings: [
        { claim: 'a', evidence_refs: ['r'], alternatives: ['ok', 3, null] },
      ],
    });
    expect(result.findings[0].alternatives).toEqual(['ok']);
  });
});
