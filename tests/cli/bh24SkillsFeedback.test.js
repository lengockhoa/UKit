// Regression for `ukit feedback` (5.2.x bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runFeedback } from '../../src/cli/commands/feedback.js';

const dirs = [];

afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe('ukit feedback', () => {
  it.each([['help'], ['help me'], ['--target a.js help']])('shows usage and records nothing for %s', async (line) => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-feedback-'));
    dirs.push(projectRoot);
    await runFeedback({ projectRoot, argv: line.split(' '), config: { observability: { stage: 'off' } } });
    expect(fs.existsSync(path.join(projectRoot, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'))).toBe(false);
  });

  it('records an unquoted label that contains the word help', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-feedback-'));
    dirs.push(projectRoot);
    await runFeedback({ projectRoot, argv: ['that', 'skill', 'did', 'not', 'help'], config: { observability: { stage: 'off' } } });
    const file = path.join(projectRoot, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).text).toBe('that skill did not help');
  });
});
