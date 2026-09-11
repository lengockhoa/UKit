import { describe, it, expect } from 'vitest';

import {
  DEFAULT_CRITERIA,
  VERIFICATION_MINUTE_TABLE,
  estimateVerificationMinutes,
  validateTaskFile,
} from '../../src/core/taskBudgetValidator.js';

// Fixture 1 — small, well-formed task. 1 target bullet, 4 test-case rows, single trivial
// vitest run, Goal does not start with investigate.
const FIXTURE_OK_SMALL = `# TASK-001 — small ok task

## Goal

Ship a tiny green check.

## Target Files

- \`src/foo.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |
| 2 | unit | b | 2 |
| 3 | unit | c | 3 |
| 4 | unit | d | 4 |

## Test Files

- \`tests/core/foo.test.js\` (new)

## Verification Commands

\`\`\`bash
yarn vitest run tests/core/foo.test.js
\`\`\`

## Acceptance Criteria

- [ ] green
`;

// Fixture 2 — at threshold (3 target bullets, 8 test rows, 10 minutes total). Verifies the
// validator treats equality as ok (strictly-greater).
const FIXTURE_AT_THRESHOLD = `# TASK-002 — boundary

## Goal

Right at the line.

## Target Files

- \`src/a.js\` (new)
- \`src/b.js\` (new)
- \`src/c.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |
| 2 | unit | b | 2 |
| 3 | unit | c | 3 |
| 4 | unit | d | 4 |
| 5 | unit | e | 5 |
| 6 | unit | f | 6 |
| 7 | unit | g | 7 |
| 8 | unit | h | 8 |

## Test Files

- \`tests/core/limit.test.js\` (new)

## Verification Commands

\`\`\`bash
yarn test:release-core
yarn test:release-core
node scripts/release/verify-release.mjs
node scripts/release/verify-release.mjs
\`\`\`
`;

// Fixture 3 — over threshold. 4 target bullets (1 over) and 9 test-case rows (1 over).
const FIXTURE_OVER = `# TASK-003 — over

## Goal

Crossing the line.

## Target Files

- \`src/a.js\` (new)
- \`src/b.js\` (new)
- \`src/c.js\` (new)
- \`src/d.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |
| 2 | unit | b | 2 |
| 3 | unit | c | 3 |
| 4 | unit | d | 4 |
| 5 | unit | e | 5 |
| 6 | unit | f | 6 |
| 7 | unit | g | 7 |
| 8 | unit | h | 8 |
| 9 | unit | i | 9 |

## Test Files

- \`tests/core/over.test.js\` (new)

## Verification Commands

\`\`\`bash
yarn vitest run tests/core/over.test.js
\`\`\`
`;

// Fixture 4 — empty / random markdown. Should yield missing-field reasons for the three
// required sections (Goal, Test Cases, Verification Commands).
const FIXTURE_EMPTY = '';
const FIXTURE_RANDOM = 'just some prose that looks nothing like a task file\nand more lines\n';

// Fixture 5 — small but Goal says "Investigate ... first" → investigate-first flag.
const FIXTURE_INVESTIGATE = `# TASK-005 — investigate-first

## Goal

Investigate the flaky index first before changing anything.

## Target Files

- \`src/probe.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |
| 2 | unit | b | 2 |

## Test Files

- \`tests/core/probe.test.js\` (new)

## Verification Commands

\`\`\`bash
yarn vitest run tests/core/probe.test.js
\`\`\`
`;

describe('DEFAULT_CRITERIA', () => {
  it('exposes the documented thresholds', () => {
    expect(DEFAULT_CRITERIA).toEqual({
      maxTargetFiles: 3,
      maxTestCases: 8,
      maxVerificationMinutes: 10,
    });
  });
});

describe('estimateVerificationMinutes (table-driven)', () => {
  it('yarn test:release-core → 3 (literal table entry)', () => {
    expect(estimateVerificationMinutes(['yarn test:release-core'])).toBe(3);
  });

  it('node scripts/release/verify-release.mjs → 2 (literal table entry)', () => {
    expect(estimateVerificationMinutes(['node scripts/release/verify-release.mjs'])).toBe(2);
  });

  it('yarn vitest run with two file args → 1 (0.5 each)', () => {
    expect(estimateVerificationMinutes(['yarn vitest run a.test.js b.test.js'])).toBe(1);
  });

  it('unknown command → 1 flat', () => {
    expect(estimateVerificationMinutes(['curl example.com'])).toBe(1);
  });

  it('exports the documented table for downstream lock-in', () => {
    expect(VERIFICATION_MINUTE_TABLE).toEqual({
      'yarn test:release-core': 3,
      'node scripts/release/verify-release.mjs': 2,
    });
  });
});

describe('validateTaskFile', () => {
  it('case 1 — well-formed small task validates ok', () => {
    const result = validateTaskFile(FIXTURE_OK_SMALL);
    expect(result).toEqual({ verdict: 'ok', reasons: [] });
  });

  it('case 2 — exactly-at-threshold task is ok (strictly-greater violation rule)', () => {
    const result = validateTaskFile(FIXTURE_AT_THRESHOLD);
    expect(result.verdict).toBe('ok');
    expect(result.reasons).toEqual([]);
  });

  it('case 3 — over-threshold task lists target-file-count AND test-case-count', () => {
    const result = validateTaskFile(FIXTURE_OVER);
    expect(result.verdict).toBe('needs_breakdown');
    const criteria = result.reasons.map((r) => r.criterion);
    expect(criteria).toContain('target-file-count');
    expect(criteria).toContain('test-case-count');

    const targetReason = result.reasons.find((r) => r.criterion === 'target-file-count');
    expect(targetReason.detail).toContain('4');

    const testReason = result.reasons.find((r) => r.criterion === 'test-case-count');
    expect(testReason.detail).toContain('9');
  });

  it('case 4 — empty markdown returns needs_breakdown with missing-field reasons, no throw', () => {
    expect(() => validateTaskFile(FIXTURE_EMPTY)).not.toThrow();
    expect(() => validateTaskFile(null)).not.toThrow();
    const result = validateTaskFile(FIXTURE_EMPTY);
    expect(result.verdict).toBe('needs_breakdown');
    const missingDetails = result.reasons
      .filter((r) => r.criterion === 'missing-field')
      .map((r) => r.detail)
      .join('\n');
    expect(missingDetails).toMatch(/Goal/);
    expect(missingDetails).toMatch(/Test Cases/);
    expect(missingDetails).toMatch(/Verification Commands/);
  });

  it('case 4b — random prose returns needs_breakdown with missing-field reasons', () => {
    const result = validateTaskFile(FIXTURE_RANDOM);
    expect(result.verdict).toBe('needs_breakdown');
    const criteria = result.reasons.map((r) => r.criterion);
    expect(criteria).toContain('missing-field');
  });

  it('case 5 — investigate-first Goal is flagged with criterion investigate-first', () => {
    const result = validateTaskFile(FIXTURE_INVESTIGATE);
    expect(result.verdict).toBe('needs_breakdown');
    const investigate = result.reasons.find((r) => r.criterion === 'investigate-first');
    expect(investigate).toBeTruthy();
  });

  it('custom criteria override works', () => {
    // With maxTargetFiles=0, even 1 bullet must trigger.
    const result = validateTaskFile(FIXTURE_OK_SMALL, {
      maxTargetFiles: 0,
      maxTestCases: 8,
      maxVerificationMinutes: 10,
    });
    expect(result.verdict).toBe('needs_breakdown');
    expect(result.reasons.find((r) => r.criterion === 'target-file-count')).toBeTruthy();
  });

  it('verification-minutes criterion only fires when estimator strictly exceeds threshold', () => {
    // Build a fixture whose only violation is verification minutes (40 of them via 8 unknown
    // commands).
    const lines = ['## Goal', 'Big.', '## Target Files', '- `x.js` (new)', '## Test Cases',
      '| # | Loại | Tên test | Expected |',
      '|---|------|----------|----------|',
      '| 1 | unit | a | 1 |',
      '## Test Files',
      '- `tests/x.test.js` (new)',
      '## Verification Commands',
      '```bash',
      ...Array.from({ length: 12 }, (_, i) => `yarn odd-cmd-${i}`),
      '```'];
    const fixture = lines.join('\n');
    const result = validateTaskFile(fixture);
    const vmReason = result.reasons.find((r) => r.criterion === 'verification-minutes');
    expect(vmReason).toBeTruthy();
    expect(vmReason.detail).toMatch(/12/); // 12 commands × 1 minute each = 12 > 10.
  });
});