import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// TASK-C91-018: spec/settings guardrail fixes.
//  - W3-04: stale-spec-check flagged EVERY multi-match edit as ambiguous-spec
//    even when the tool_input declared `replace_all: true` — a legal whole-file
//    replace of a repeated string was blocked.
//  - W3-05: `yarn test` with no file args (the whole suite) was estimated at 0
//    verification minutes, letting verification-heavy tasks slip the budget.

import { checkStaleSpec } from '../../template_project/.claude/ukit/index/stale-spec-check.mjs';
import { estimateVerificationMinutes } from '../../src/core/taskBudgetValidator.js';
import { estimateVerificationMinutes as estimateVerificationMinutesTwin } from '../../template_project/.claude/ukit/index/task-budget-validator.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c91-spec-guards-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('stale-spec-check honors replace_all (W3-04)', () => {
  it('case 3 (regression): replace_all:true on a multi-match old_string is not flagged ambiguous-spec', async () => {
    // .claude/ukit/ paths are shared-risk → strict mode applies.
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'worker.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const repeated = 1;\nconst repeated = 2;\n', 'utf8');

    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/worker.mjs',
          old_string: 'const repeated',
          new_string: 'const swapped',
          replace_all: true,
        },
      },
    });

    expect(result.code).not.toBe('ambiguous-spec');
    expect(result.status).toBe('ok');
    expect(result.specStatus).toBe('replace-all');
    expect(result.matchCount).toBe(2);
  });

  it('same multi-match edit without replace_all stays blocked ambiguous-spec', async () => {
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'worker.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const repeated = 1;\nconst repeated = 2;\n', 'utf8');

    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/worker.mjs',
          old_string: 'const repeated',
          new_string: 'const swapped',
        },
      },
    });

    expect(result.status).toBe('blocked');
    expect(result.code).toBe('ambiguous-spec');
  });

  it('replace_all:true with zero matches still reports stale-spec', async () => {
    const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'worker.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const present = 1;\n', 'utf8');

    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/worker.mjs',
          old_string: 'const missing = 0;',
          new_string: 'const missing = 1;',
          replace_all: true,
        },
      },
    });

    expect(result.status).toBe('blocked');
    expect(result.code).toBe('stale-spec');
  });
});

describe('task-budget-validator whole-suite estimate (W3-05)', () => {
  it('case 4 (boundary): bare `yarn test` estimates > 0 minutes in source and twin', () => {
    const source = estimateVerificationMinutes(['yarn test']);
    const twin = estimateVerificationMinutesTwin(['yarn test']);
    expect(source).toBeGreaterThan(0);
    expect(twin).toBe(source);
  });

  it('yarn vitest run with no file args also estimates the whole suite', () => {
    expect(estimateVerificationMinutes(['yarn vitest run'])).toBeGreaterThan(0);
    expect(estimateVerificationMinutesTwin(['yarn vitest run'])).toBeGreaterThan(0);
  });

  it('per-file pricing is unchanged for explicit file lists', () => {
    expect(estimateVerificationMinutes(['yarn test a.test.js b.test.js'])).toBe(1);
    expect(estimateVerificationMinutesTwin(['yarn test a.test.js b.test.js'])).toBe(1);
  });
});
