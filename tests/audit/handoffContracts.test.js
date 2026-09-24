// TASK-004 audit tests — handoff/contracts/compact/experiments machinery.
//
// §Test Cases 1–5 plus one regression test per defect fixed during the audit.
// Defects are numbered D1..D10 and cross-referenced in the Executor Report.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateHandoffDoc } from '../../src/core/handoffDocValidator.js';
import { validateHandoffDoc as validateHandoffDocTwin } from '../../template_project/.claude/ukit/index/handoff-doc-validator.mjs';
import { validateTaskFile, estimateVerificationMinutes } from '../../src/core/taskBudgetValidator.js';
import { validateTaskFile as validateTaskFileTwin } from '../../template_project/.claude/ukit/index/task-budget-validator.mjs';
import { checkMilestoneProgress } from '../../src/core/taskProgressGuard.js';
import { runDocContractChecks } from '../../src/core/docContracts.js';
import { compactContextBlock, appendCompactHistory, readCompactHistory } from '../../src/core/compact/index.js';
import { deriveAutoCompactWindow } from '../../src/core/compact/contextBudget.js';
import { runArena } from '../../src/core/experiments/deliberation.js';
import { runProgram } from '../../src/core/experiments/dynamicWorkflow.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NOW = Date.parse('2026-09-24T10:00:00+07:00');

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

function progressTask({ targetFiles, entries }) {
  return [
    '## Target Files',
    '',
    ...targetFiles,
    '',
    '## Progress',
    '',
    ...entries,
    '',
    '## Executor Report',
    '',
  ].join('\n');
}

const freshEntry = (files = 'src/a.js', drift = 'none') =>
  `- 2026-09-24T09:58:00+07:00 · milestone: m1 · last-green: tests · files: ${files} · drift: ${drift}`;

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
// §Test Case 3 — taskProgressGuard malformed timestamp
// ---------------------------------------------------------------------------

describe('case 3 — taskProgressGuard malformed input', () => {
  it('unparseable timestamp → malformed-entry, not a crash', () => {
    const md = progressTask({
      targetFiles: ['- src/a.js'],
      entries: ['- not-a-date · milestone: m1 · last-green: x · files: src/a.js · drift: none'],
    });
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.ok).toBe(false);
    expect(result.violations.some((v) => v.type === 'malformed-entry')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// §Test Case 4 — shipped twin parity on a fixture corpus
// ---------------------------------------------------------------------------

describe('case 4 — shipped .mjs twins behave identically to src/', () => {
  const corpus = [
    ['plan', VALID_PLAN],
    ['plan', PLAN_MISSING_S4],
    ['plan', VALID_PLAN.replace('## §3 Approach', '## §10 Appendix')],
    ['task', taskFile({})],
    ['task', taskFile({ targetFiles: ['- a', '- b', '- c', '- d'] })],
    ['executor-report', 'EXECUTOR_TOOL: omp\nEXECUTOR_MODEL: m\nEXECUTOR_SUBAGENT: -\nRED_OUTPUT: |\n  x\n'],
    ['executor-report', 'EXECUTOR_TOOL: omp\n'],
  ];
  for (const [kind, markdown] of corpus) {
    it(`handoff-doc-validator twin parity (${kind}, ${markdown.length} chars)`, () => {
      expect(validateHandoffDocTwin(markdown, kind)).toEqual(validateHandoffDoc(markdown, kind));
    });
  }

  const taskCorpus = [
    taskFile({}),
    taskFile({ targetFiles: ['- a', '- b', '- c', '- d'] }),
    taskFile({ testRows: 9 }),
    'garbage\n\nno sections at all',
  ];
  for (const markdown of taskCorpus) {
    it(`task-budget-validator twin parity (${markdown.length} chars)`, () => {
      expect(validateTaskFileTwin(markdown)).toEqual(validateTaskFile(markdown));
    });
  }
});

// ---------------------------------------------------------------------------
// §Test Case 5 — per-defect regression tests
// ---------------------------------------------------------------------------

describe('D1 — plan §-token prefix collision (handoffDocValidator + twin)', () => {
  // '§1' must not match '§10'/'§12' headings: a plan missing §1 but carrying
  // §10/§12 appendices must still fail with the §1 miss named.
  const planMissingS1 = VALID_PLAN
    .replace('## §1 Intent', '## §10 Appendix')
    .replace('## §2 Scope', '## §12 Notes');
  it('missing §1 is not masked by a §10/§12 heading', () => {
    const result = validateHandoffDoc(planMissingS1, 'plan');
    expect(result.ok).toBe(false);
    expect(result.failures.some((f) => f.includes('## §1'))).toBe(true);
    expect(validateHandoffDocTwin(planMissingS1, 'plan')).toEqual(result);
  });

  it('a §10 appendix does not corrupt the §1..§6 order check', () => {
    // §10 placed between §1 and §2 must not be treated as §1's position.
    const withAppendix = VALID_PLAN.replace('## §2 Scope', '## §10 Appendix\n\n- x\n\n## §2 Scope');
    expect(validateHandoffDoc(withAppendix, 'plan').ok).toBe(true);
  });
});

describe('D2 — taskProgressGuard expands brace/glob target-file patterns', () => {
  it('brace expansion: files under src/core/{a,b}.js are in-target', () => {
    const md = progressTask({
      targetFiles: ['- `src/core/{docContracts,handoffDocValidator}.js` — audit'],
      entries: [freshEntry('src/core/docContracts.js, src/core/handoffDocValidator.js')],
    });
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.violations.filter((v) => v.type === 'undeclared-drift')).toEqual([]);
  });

  it('glob: files under src/core/compact/*.js are in-target', () => {
    const md = progressTask({
      targetFiles: ['- `src/core/compact/*.js` — audit scope'],
      entries: [freshEntry('src/core/compact/index.js, src/core/compact/threshold.js')],
    });
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.violations.filter((v) => v.type === 'undeclared-drift')).toEqual([]);
  });

  it('glob does not over-match across directories', () => {
    const md = progressTask({
      targetFiles: ['- `src/core/compact/*.js`'],
      entries: [freshEntry('src/core/compact/deep/nested.js')],
    });
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.violations.some((v) => v.type === 'undeclared-drift')).toBe(true);
  });
});

describe('D3 — taskProgressGuard reports malformed entries instead of dropping them', () => {
  it('a milestone bullet missing the drift field is malformed-entry, not silently ignored', () => {
    const md = progressTask({
      targetFiles: ['- src/a.js'],
      entries: [
        '- 2026-09-24T09:58:00+07:00 · milestone: m1 · last-green: x · files: src/a.js',
        freshEntry('src/a.js'),
      ],
    });
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.violations.some((v) => v.type === 'malformed-entry')).toBe(true);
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
    expect(validateTaskFileTwin(md)).toEqual(result);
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

describe('D9 — runArena deep-freezes candidates', () => {
  const config = { experiments: { deliberation: { enabled: true } } };
  const candidates = [
    { candidateId: 'a', violations: ['hard-1'], evidence: ['e1'] },
    { candidateId: 'b', violations: [], evidence: ['e2'] },
  ];
  const rubric = { hardConstraints: ['hard-1'] };

  it('a judge mutating a nested violations array throws instead of hiding the violation', () => {
    const mutatingJudge = ({ findings }) => {
      findings[0].violations.length = 0; // hide the hard-constraint violation
      return { selected: { candidateId: 'a', citations: ['e1'] }, rejected: [] };
    };
    expect(() => runArena({ candidates, rubric, judge: mutatingJudge, config })).toThrow(TypeError);
  });

  it('a well-behaved judge still sees the violations and the verdict stands', () => {
    const verdict = runArena({
      candidates,
      rubric,
      judge: ({ findings }) => ({
        selected: { candidateId: 'b', citations: ['e2'] },
        rejected: [{ candidateId: 'a', citations: ['e1'] }],
      }),
      config,
    });
    expect(verdict.status).toBe('ok');
    expect(verdict.selected.candidateId).toBe('b');
  });
});

describe('D10 — runProgram budget.remaining counts unfinished tasks, not attempts', () => {
  const config = { experiments: { dynamicWorkflow: { enabled: true } } };

  it('retries do not corrupt the remaining-task count', () => {
    const result = runProgram({
      tasks: [
        { id: 'a' },
        { id: 'b', needs: ['a'] },
        { id: 'c', needs: ['b'] },
      ],
      runner: ({ task, attempt }) => (task.id === 'a' && attempt === 1 ? { status: 'fail' } : { status: 'ok' }),
      config,
    });
    expect(result.status).toBe('ok');
    expect(result.attempts.a).toBe(2); // one retry happened
    expect(result.state.budget.remaining).toBe(0); // all 3 tasks finished
  });

  it('a blocked task leaves the true unfinished count in remaining', () => {
    const result = runProgram({
      tasks: [
        { id: 'a' },
        { id: 'b', needs: ['a'] },
        { id: 'c', needs: ['b'] },
      ],
      runner: ({ task }) => (task.id === 'a' ? { status: 'fail', failure: 'x' } : { status: 'ok' }),
      config,
    });
    expect(result.status).toBe('blocked');
    // a blocked after 2 identical failures; b and c skipped → 3 unfinished.
    expect(result.state.budget.remaining).toBe(3);
  });
});
