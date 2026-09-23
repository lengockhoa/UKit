#!/usr/bin/env node
/**
 * taskBudgetValidatorShip.test.mjs
 * TDD test for TASK-014 case 7: ship contract for the task-budget validator twin
 * + planner agent wiring.
 *
 * Plain Node script (node:assert/strict). tests/handoff/** is excluded from
 * vitest, so this MUST be run via `node tests/handoff/cycle12/...` directly —
 * matches the cycle10 vision-router-hint test pattern.
 *
 * Run:
 *   node tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const TEMPLATE_TWIN = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'task-budget-validator.mjs',
);
const CLAUDE_PLANNER_TEMPLATE = path.join(
  worktreeRoot,
  'template_project',
  '.claude',
  'agents',
  'handoff-planner.md',
);
const OMP_PLANNER_TEMPLATE = path.join(
  worktreeRoot,
  'template_project',
  '.omp',
  'agents',
  'handoff-planner.md',
);

const SMALL_TASK_MD = `# TASK-SMALL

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
`;

const OVER_TASK_MD = `# TASK-OVER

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

// B2 — the repo's dominant verification form is `yarn test <files>` (package.json maps
// `test` → `vitest run`). This fixture keeps target files and test cases under threshold so
// `verification-minutes` is the ONLY reason the verdict can flip — proving the estimator now
// charges 0.5 min per file argument instead of the flat 1-minute fallback (25 × 0.5 = 12.5 > 10).
const WIDE_VERIFICATION_TASK_MD = `# TASK-WIDE

## Goal

Charge a wide verification list honestly.

## Target Files

- \`src/wide.js\` (new)

## Test Cases

| # | Loại | Tên test | Expected |
|---|------|----------|----------|
| 1 | unit | a | 1 |

## Test Files

- \`tests/core/wide.test.js\` (new)

## Verification Commands

\`\`\`bash
yarn test ${Array.from({ length: 25 }, (_, i) => `tests/core/wide-${i}.test.js`).join(' ')}
\`\`\`
`;

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-task-budget-ship-'));

function cleanup() {
  try {
    fs.rmSync(sandbox, { recursive: true, force: true });
  } catch {
    // best-effort
  }
}

let failures = 0;
function check(label, fn) {
  try {
    fn();
    console.log(`ok - ${label}`);
  } catch (err) {
    failures += 1;
    console.error(`FAIL - ${label}`);
    console.error(`  ${err.message}`);
  }
}

try {
  // 7a — template twin exists and embeds the DEFAULT_CRITERIA thresholds.
  check('case 7a — template twin exists and embeds DEFAULT_CRITERIA thresholds', () => {
    assert.equal(fs.existsSync(TEMPLATE_TWIN), true, 'template twin should exist');
    const twinSource = fs.readFileSync(TEMPLATE_TWIN, 'utf8');
    assert.match(twinSource, /maxTargetFiles:\s*3/);
    assert.match(twinSource, /maxTestCases:\s*8/);
    assert.match(twinSource, /maxVerificationMinutes:\s*10/);
  });

  // 7b — both planner agent templates reference the validator twin (no numeric threshold
  // restated in the planner doc itself — configDocsSync stale-number guard stays green).
  check('case 7b — planner templates reference validator twin without restating numbers', () => {
    const claudePlanner = fs.readFileSync(CLAUDE_PLANNER_TEMPLATE, 'utf8');
    const ompPlanner = fs.readFileSync(OMP_PLANNER_TEMPLATE, 'utf8');

    assert.match(claudePlanner, /task-budget-validator\.mjs/);
    assert.match(ompPlanner, /task-budget-validator\.mjs/);

    const staleNumberPattern = /maxTargetFiles\s*[:=]\s*3|maxTestCases\s*[:=]\s*8|maxVerificationMinutes\s*[:=]\s*10/;
    assert.doesNotMatch(claudePlanner, staleNumberPattern, 'claude planner restates a numeric threshold');
    assert.doesNotMatch(ompPlanner, staleNumberPattern, 'omp planner restates a numeric threshold');
  });

  // 7c — twin on small fixture prints VERDICT: ok and exits 0 (advisory).
  check('case 7c — twin on small fixture prints VERDICT: ok and exits 0', () => {
    const fixturePath = path.join(sandbox, 'TASK-SMALL.md');
    fs.writeFileSync(fixturePath, SMALL_TASK_MD, 'utf8');

    const result = spawnSync(process.execPath, [TEMPLATE_TWIN, fixturePath], {
      cwd: sandbox,
      encoding: 'utf8',
    });

    assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr || ''}`);
    const firstLine = (result.stdout || '').split('\n')[0];
    assert.equal(firstLine, 'VERDICT: ok', `first stdout line should be VERDICT: ok, got "${firstLine}"`);
  });

  // 7d — twin on over-threshold fixture prints VERDICT: needs_breakdown and exits 0.
  check('case 7d — twin on over-threshold fixture prints VERDICT: needs_breakdown and exits 0', () => {
    const fixturePath = path.join(sandbox, 'TASK-OVER.md');
    fs.writeFileSync(fixturePath, OVER_TASK_MD, 'utf8');

    const result = spawnSync(process.execPath, [TEMPLATE_TWIN, fixturePath], {
      cwd: sandbox,
      encoding: 'utf8',
    });

    assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr || ''}`);
    const firstLine = (result.stdout || '').split('\n')[0];
    assert.equal(firstLine, 'VERDICT: needs_breakdown', `first stdout line should be VERDICT: needs_breakdown, got "${firstLine}"`);

    const reasonLines = (result.stdout || '')
      .split('\n')
      .filter((line) => line.startsWith('REASON:'));
    const reasonText = reasonLines.join('\n');
    assert.match(reasonText, /target-file-count/, 'should emit target-file-count reason');
    assert.match(reasonText, /test-case-count/, 'should emit test-case-count reason');
  });

  // 7e — a 25-file `yarn test` verification list trips the verdict on verification-minutes.
  check('case 7e — 25-file `yarn test` list trips needs_breakdown on verification-minutes', () => {
    const fixturePath = path.join(sandbox, 'TASK-WIDE.md');
    fs.writeFileSync(fixturePath, WIDE_VERIFICATION_TASK_MD, 'utf8');

    const result = spawnSync(process.execPath, [TEMPLATE_TWIN, fixturePath], {
      cwd: sandbox,
      encoding: 'utf8',
    });

    assert.equal(result.status, 0, `expected exit 0, got ${result.status}; stderr=${result.stderr || ''}`);
    const firstLine = (result.stdout || '').split('\n')[0];
    assert.equal(firstLine, 'VERDICT: needs_breakdown', `first stdout line should be VERDICT: needs_breakdown, got "${firstLine}"`);

    const reasonLines = (result.stdout || '')
      .split('\n')
      .filter((line) => line.startsWith('REASON:'))
      .join('\n');
    assert.match(reasonLines, /verification-minutes/, 'should emit a verification-minutes reason');
    assert.match(reasonLines, /12\.5/, 'estimated minutes should be 12.5 (25 × 0.5)');
    assert.doesNotMatch(reasonLines, /target-file-count|test-case-count/, 'the wide list must be the only violation');
  });
} finally {
  cleanup();
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
} else {
  console.log('\nall checks passed');
  process.exit(0);
}