import { describe, it, expect } from 'vitest';

import {
  DEFAULT_CRITERIA,
  VERIFICATION_MINUTE_TABLE,
  estimateVerificationMinutes,
  validateTaskFile,
} from '../../src/core/taskBudgetValidator.js';
import {
  estimateVerificationMinutes as estimateVerificationMinutesTwin,
  validateTaskFile as validateTaskFileTwin,
} from '../../template_project/.claude/ukit/index/task-budget-validator.mjs';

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

const REAL_TEMPLATE_HEADING = '## Test Cases (REQUIRED — TDD)';

function withRealTemplateHeading(fixture) {
  return fixture.replace('## Test Cases', REAL_TEMPLATE_HEADING);
}

const FIXTURE_REAL_TEMPLATE_SMALL = withRealTemplateHeading(FIXTURE_OK_SMALL);
const FIXTURE_REAL_TEMPLATE_OVER = withRealTemplateHeading(FIXTURE_OVER);

const FIXTURE_NESTED_TARGETS = `## Goal

Keep nested bullets out of the target-file count.

## Target Files

- \`src/one.js\`
- \`src/two.js\`
  - \`src/nested-one.js\`
  - \`src/nested-two.js\`
    - \`src/nested-three.js\`
  - \`src/nested-four.js\`

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | one | pass |

## Verification Commands

\`\`\`bash
yarn vitest run tests/x.test.js
\`\`\`
`;

const FIXTURE_WRONG_HEADING = FIXTURE_OK_SMALL.replace('## Test Cases', '## Testing');

const FIXTURE_FOUR_TARGETS = FIXTURE_OK_SMALL.replace(
  '- \`src/foo.js\` (new)',
  '- \`src/a.js\` (new)\n- \`src/b.js\` (new)\n- \`src/c.js\` (new)\n- \`src/d.js\` (new)',
);

const FIXTURE_NINE_REAL_TEMPLATE_CASES = withRealTemplateHeading(FIXTURE_OVER);

function expectParity(fixture) {
  expect(validateTaskFileTwin(fixture)).toEqual(validateTaskFile(fixture));
}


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

// B2 — `yarn test <files>` is the repo's dominant verification form (package.json maps
// `test` → `vitest run`), but it used to fall into the flat 1-minute fallback, so a 25-file
// verification list scored 1 minute instead of 12.5 and slipped past maxVerificationMinutes.
describe('estimateVerificationMinutes — `yarn test <files>` alias (B2)', () => {
  it('case 1 — yarn test with 5 file args costs 2.5 in source and in the shipped twin', () => {
    const commands = ['yarn test a b c d e'];
    expect(estimateVerificationMinutes(commands)).toBe(2.5);
    expect(estimateVerificationMinutesTwin(commands)).toBe(2.5);
  });

  it('case 2 — bare `yarn test` runs the whole suite and estimates > 0 (W3-05)', () => {
    // Zero file args = full vitest suite, not "no work": a 0 estimate let
    // verification-heavy tasks slip the maxVerificationMinutes budget.
    expect(estimateVerificationMinutes(['yarn test'])).toBeGreaterThan(0);
    expect(estimateVerificationMinutesTwin(['yarn test'])).toBe(estimateVerificationMinutes(['yarn test']));
  });

  it('case 3 — unrelated runners keep their 1-minute fallback', () => {
    // `yarn test:unit` is a *different* script, not the `test` alias — the command boundary
    // must not swallow the `:` form into the 0.5-per-file branch.
    for (const command of ['npm test', 'vitest', 'yarn build', 'yarn test:unit']) {
      expect(estimateVerificationMinutes([command]), command).toBe(1);
      expect(estimateVerificationMinutesTwin([command]), command).toBe(1);
    }
  });

  it('case 5 — flag arguments are not counted as files', () => {
    const commands = ['yarn test --run tests/a.test.js'];
    expect(estimateVerificationMinutes(commands)).toBe(0.5);
    expect(estimateVerificationMinutesTwin(commands)).toBe(0.5);
  });

  it('case 1 regression — yarn vitest run keeps 0.5 per file in source and twin', () => {
    const commands = ['yarn vitest run a.test.js b.test.js'];
    expect(estimateVerificationMinutes(commands)).toBe(1);
    expect(estimateVerificationMinutesTwin(commands)).toBe(1);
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

  it('case 1 regression — real template Test Cases heading validates ok', () => {
    expect(validateTaskFile(FIXTURE_REAL_TEMPLATE_SMALL)).toEqual({ verdict: 'ok', reasons: [] });
  });

  it('case 2 — test-case-count reaches nine rows under the real template heading', () => {
    const result = validateTaskFile(FIXTURE_NINE_REAL_TEMPLATE_CASES);
    expect(result.verdict).toBe('needs_breakdown');
    const reason = result.reasons.find((r) => r.criterion === 'test-case-count');
    expect(reason).toBeTruthy();
    expect(reason.detail).toContain('9');
  });

  it('case 3 — indented target sub-bullets are not counted', () => {
    const result = validateTaskFile(FIXTURE_NESTED_TARGETS);
    expect(result).toEqual({ verdict: 'ok', reasons: [] });
  });

  it('case 4 — target-file threshold remains three top-level bullets', () => {
    expect(validateTaskFile(FIXTURE_AT_THRESHOLD)).toEqual({ verdict: 'ok', reasons: [] });
    const result = validateTaskFile(FIXTURE_FOUR_TARGETS);
    const reason = result.reasons.find((r) => r.criterion === 'target-file-count');
    expect(reason).toBeTruthy();
    expect(reason.detail).toContain('4');
  });

  it('case 5 — genuinely wrong Test Cases heading remains missing', () => {
    const result = validateTaskFile(FIXTURE_WRONG_HEADING);
    expect(result.reasons.find((r) => r.criterion === 'missing-field')).toBeTruthy();
  });

  it('case 6 — parity with the shipped twin holds for real template fixtures', () => {
    expectParity(FIXTURE_REAL_TEMPLATE_SMALL);
    expectParity(FIXTURE_NINE_REAL_TEMPLATE_CASES);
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