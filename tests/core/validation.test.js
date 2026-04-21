import { describe, expect, it } from 'vitest';
import { validateOutput } from '../../src/core/validation/validator.js';
import { scoreConfidence } from '../../src/core/validation/confidence.js';

describe('validation', () => {
  it('fails completeness when a required bullet is missing', () => {
    const result = validateOutput(
      'Completed install and ran tests successfully.',
      'coding',
      'Requirements:\n- install package\n- update docs',
    );

    expect(result.passed).toBe(false);
    expect(result.shouldRetry).toBe(true);
    expect(result.checks.find((check) => check.name === 'completeness')?.passed).toBe(false);
  });

  it('fails format validation for invalid JSON output', () => {
    const result = validateOutput('{invalid json}', 'json');

    expect(result.passed).toBe(false);
    expect(result.checks.find((check) => check.name === 'format')?.passed).toBe(false);
  });

  it('fails consistency when the declared number of steps does not match the list', () => {
    const result = validateOutput(
      'Here are 3 steps:\n1. Install dependencies\n2. Run the tests',
      'chat',
    );

    expect(result.passed).toBe(false);
    expect(result.checks.find((check) => check.name === 'consistency')?.passed).toBe(false);
  });

  it('passes when output is complete, consistent, and well formatted', () => {
    const result = validateOutput(
      '```json\n{"status":"ok","steps":["install package","update docs"]}\n```',
      'json',
      'Requirements:\n- install package\n- update docs',
    );

    expect(result.passed).toBe(true);
    expect(result.shouldRetry).toBe(false);
  });
});

describe('confidence scoring', () => {
  it('returns high confidence for a clear and verified answer', () => {
    const confidence = scoreConfidence(
      'Implemented the router and validator. Verified with `vitest run tests/core/router.test.js tests/core/validation.test.js` and all checks passed.',
      'coding',
      'Task: add router and validator modules with tests and verify the result.',
    );

    expect(confidence.level).toBe('high');
    expect(confidence.action).toBe('respond');
    expect(confidence.score).toBeGreaterThanOrEqual(80);
  });

  it('returns low confidence for vague and hedged output without enough context', () => {
    const confidence = scoreConfidence(
      'Maybe this might work, I think. You can probably try changing something.',
      'reasoning',
      '',
    );

    expect(confidence.level).toBe('low');
    expect(confidence.action).toBe('clarify');
    expect(confidence.score).toBeLessThan(50);
  });
});
