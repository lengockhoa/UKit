// Dispatch lane uses the router's mode-only entry: same executionMode as the full route, no index/vision side effects.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-modeonly-'));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const cache = { read: () => null, write: () => false };
const PROMPTS = [
  'Implement the feature in app.js and add a unit test for it',
  'explain how the router works',
  'fix typo in README',
  'review the diff for security issues with auth tokens',
];

describe('routeTask modeOnly', () => {
  it.each(PROMPTS)('matches the full route executionMode: %s', async (promptText) => {
    const fast = await routeTask({ rootDir: root, promptText, modeOnly: true }, { deadlineMs: 5000, cache });
    const full = await routeTask({ rootDir: root, promptText }, { deadlineMs: 5000, cache });
    expect(fast.routeSummary.executionMode).toBeTruthy();
    expect(fast.routeSummary.executionMode).toBe(full.routeSummary.executionMode);
  });
  it('never builds the code index', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-modeonly2-'));
    try {
      await routeTask({ rootDir: dir, promptText: 'Implement the feature in app.js', modeOnly: true }, { deadlineMs: 5000, cache });
      expect(fs.existsSync(path.join(dir, '.cache'))).toBe(false);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
