// TASK-004 audit tests — handoff/contracts/compact machinery.
//
// §Test Cases 1–5 plus one regression test per defect fixed during the audit.
// Defects are numbered D1..D8 (D9/D10 covered the experiments modules removed
// in 3.5.6) and cross-referenced in the Executor Report.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateHandoffDoc } from '../../template_project/.claude/ukit/index/handoff-doc-validator.mjs';
import { validateTaskFile } from '../../template_project/.claude/ukit/index/task-budget-validator.mjs';
import { runDocContractChecks } from '../../src/core/docContracts.js';
import { compactContextBlock, appendCompactHistory, readCompactHistory } from '../../src/core/compact/index.js';
import { deriveAutoCompactWindow } from '../../src/core/compact/contextBudget.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const VALID_PLAN = `# PLAN — C99: demo

## §1 Intent

- do the thing

## §2 Scope

- in: everything

## §3 Approach

- boring and correct

## §4 Test Plan

- tests

## §5 Risks

- none

## §6 Rollout

- ship it

## Planner Report

PLANNER_MODEL: devin/swe-2
`;

const PLAN_MISSING_S4 = VALID_PLAN.replace('## §4 Test Plan', '## Test Plan');

function taskFile({ targetFiles = ['- `src/a.js`'], testRows = 2, commands = 'yarn vitest run tests/x.test.js' } = {}) {
  const rows = Array.from({ length: testRows }, (_, i) => `| ${i + 1} | unit | t${i} | ok |`).join('\n');
  return `# TASK-099 — demo

- Status: \`ready\`

## Goal

Ship a thing.

## Target Files

${targetFiles.join('\n')}

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
${rows}

## Test Files

- \`tests/x.test.js\`

## Verification Commands

\`\`\`bash
${commands}
\`\`\`

## Acceptance Criteria

- [ ] green

## Dependencies

- (none)

## Interfaces

- (none)
`;
}

// ---------------------------------------------------------------------------
// §Test Case 1 — handoffDocValidator plan gate
// ---------------------------------------------------------------------------

describe('case 1 — handoffDocValidator plan gate', () => {
  it('accepts a well-formed plan (§1–§6 + Planner Report)', () => {
    const result = validateHandoffDoc(VALID_PLAN, 'plan');
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
  });

  it('rejects a plan missing ## §4 and names it', () => {
    const result = validateHandoffDoc(PLAN_MISSING_S4, 'plan');
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('## §4'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 2 — taskBudgetValidator boundary verdicts
// ---------------------------------------------------------------------------

describe('case 2 — taskBudgetValidator boundary verdicts', () => {
  it('3 target files → ok; 4 → needs_breakdown', () => {
    const atBoundary = taskFile({ targetFiles: ['- `src/a.js`', '- `src/b.js`', '- `src/c.js`'] });
    const over = taskFile({ targetFiles: ['- `src/a.js`', '- `src/b.js`', '- `src/c.js`', '- `src/d.js`'] });
    expect(validateTaskFile(atBoundary).verdict).toBe('ok');
    const overResult = validateTaskFile(over);
    expect(overResult.verdict).toBe('needs_breakdown');
    expect(overResult.reasons.some((r) => r.criterion === 'target-file-count')).toBe(true);
  });

  it('≤10 verification-min ok; >10 needs_breakdown', () => {
    // 3+3+2+2 = 10 exactly → ok; adding one more table command (2) → 12 → over.
    const atBoundary = taskFile({
      commands: 'yarn test:release-core\nyarn test:release-core\nnode scripts/release/verify-release.mjs\nnode scripts/release/verify-release.mjs',
    });
    const over = taskFile({
      commands: 'yarn test:release-core\nyarn test:release-core\nnode scripts/release/verify-release.mjs\nnode scripts/release/verify-release.mjs\nnode scripts/release/verify-release.mjs',
    });
    expect(validateTaskFile(atBoundary).verdict).toBe('ok');
    const overResult = validateTaskFile(over);
    expect(overResult.verdict).toBe('needs_breakdown');
    expect(overResult.reasons.some((r) => r.criterion === 'verification-minutes')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 5 — per-defect regression tests
// ---------------------------------------------------------------------------

describe('D1 — plan §-token prefix collision (handoffDocValidator)', () => {
  // '§1' must not match '§10'/'§12' headings: a plan missing §1 but carrying
  // §10/§12 appendices must still fail with the §1 miss named.
  const planMissingS1 = VALID_PLAN
    .replace('## §1 Intent', '## §10 Appendix')
    .replace('## §2 Scope', '## §12 Notes');
  it('missing §1 is not masked by a §10/§12 heading', () => {
    const result = validateHandoffDoc(planMissingS1, 'plan');
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('## §1'))).toBe(true);
  });

  it('a §10 appendix does not corrupt the §1..§6 order check', () => {
    // §10 placed between §1 and §2 must not be treated as §1's position.
    const withAppendix = VALID_PLAN.replace('## §2 Scope', '## §10 Appendix\n\n- x\n\n## §2 Scope');
    expect(validateHandoffDoc(withAppendix, 'plan').ok).toBe(true);
  });
});

describe('D4 — docContracts line count ignores trailing newline', () => {
  it('a file at exactly max_lines with trailing newline passes the budgets check', async () => {
    const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doccontracts-'));
    try {
      fs.mkdirSync(path.join(rootDir, 'manifests'), { recursive: true });
      fs.mkdirSync(path.join(rootDir, 'docs'), { recursive: true });
      fs.writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ version: '9.9.9' }));
      fs.writeFileSync(
        path.join(rootDir, 'manifests', 'documentation.yaml'),
        [
          'version: 1',
          'generated: false',
          'entries:',
          '  - id: doc-a',
          '    path: docs/a.md',
          '    class: canonical',
          '    audience: [agent]',
          '    owner: runtime',
          '    source_of_truth: docs/a.md',
          '    merge_strategy: skip',
          '    load_policy: on-demand',
          '    validation: [manual]',
          '    archive_policy: never',
          '    budget: { max_lines: 3, enforcement: error }',
          '',
        ].join('\n'),
      );
      // Exactly 3 content lines + trailing newline → 3 logical lines, not 4.
      fs.writeFileSync(path.join(rootDir, 'docs', 'a.md'), 'one\ntwo\nthree\n');
      const { checks } = await runDocContractChecks({ rootDir });
      const budgets = checks.find((c) => c.id === 'budgets');
      expect(budgets.passed).toBe(true);
    } finally {
      fs.rmSync(rootDir, { recursive: true, force: true });
    }
  });
});

describe('D5 — taskBudgetValidator counts headerless test-case tables fully', () => {
  it('a table without a separator row still counts every data row', () => {
    // 9 data rows, no header/separator → must exceed maxTestCases=8.
    const rows = Array.from({ length: 9 }, (_, i) => `| ${i + 1} | unit | t${i} | ok |`).join('\n');
    const md = taskFile({}).replace(
      '| # | Loại | Tên test | Expected |\n|---|------|----------|----------|\n| 1 | unit | t0 | ok |\n| 2 | unit | t1 | ok |',
      rows,
    );
    const result = validateTaskFile(md);
    expect(result.verdict).toBe('needs_breakdown');
    expect(result.reasons.some((r) => r.criterion === 'test-case-count')).toBe(true);
  });
});

describe('D6 — contextBudget rejects non-positive/non-integer shipped caps', () => {
  it('deriveAutoCompactWindow stays strictly below a valid cap', () => {
    expect(deriveAutoCompactWindow(160_000, 0.7)).toBe(112_000);
    expect(deriveAutoCompactWindow(160_000, 0.7)).toBeLessThan(160_000);
  });

  it('loadShippedCompactBudget falls back when shipped hardCapTokens is non-positive', async () => {
    // The normalization is exercised through the module's own loader path:
    // a hardCapTokens of 0/-1/1.5 must never produce autoCompactWindow <= 0
    // or >= hardCapTokens (the invariant the hard-cap gate relies on).
    const { deriveCompactBudget } = await import('../../src/core/compact/contextBudget.js');
    for (const bad of [0, -5, 1.5, 'x', NaN]) {
      const budget = deriveCompactBudget({ hardCapTokens: bad, tokenThreshold: 10, autoCompactWindowRatio: 0.7 });
      expect(budget.hardCapTokens).toBeGreaterThan(0);
      expect(budget.autoCompactWindow).toBeGreaterThan(0);
      expect(budget.autoCompactWindow).toBeLessThan(budget.hardCapTokens);
    }
  });
});

describe('D7 — compactContextBlock never drops forced anchor lines', () => {
  it('forced-anchors mode keeps every anchor even when anchors exceed maxLines', () => {
    const anchors = ['- A1 keep', '- A2 keep', '- A3 keep', '- A4 keep'];
    const lines = ['filler one', 'filler two', 'filler three', 'filler four', 'filler five'];
    const result = compactContextBlock(lines, {
      maxTokens: 400,
      maxLines: 2,
      anchorLines: anchors,
      maxAnchors: 4,
    });
    for (const anchor of anchors) {
      expect(result.text).toContain(anchor);
    }
  });
});

describe('D8 — appendCompactHistory serializes concurrent appends', () => {
  it('two concurrent appends both land in the history file', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'compact-history-'));
    try {
      const [a, b] = await Promise.all([
        appendCompactHistory(projectRoot, { timestamp: 1, tokensBefore: 100, tokensAfter: 50, savedTokens: 50, source: 'a' }),
        appendCompactHistory(projectRoot, { timestamp: 2, tokensBefore: 200, tokensAfter: 100, savedTokens: 100, source: 'b' }),
      ]);
      const history = await readCompactHistory(projectRoot);
      const sources = history.entries.map((e) => e.source).sort();
      expect(sources).toEqual(['a', 'b']);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
