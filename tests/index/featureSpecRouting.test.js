import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { resolvePlaybookId as resolveSrc } from '../../src/index/playbookRegistry.js';
import { resolvePlaybookId as resolveInstalled } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

// Controlled E2E pilot findings (reproduced against the real host prompt):
//  1. "implement X … then run the tests and confirm it passes" tied the build row with the
//     verification row (ambiguous-route → no playbook).
//  2. "throw RangeError / throw an exception when …" in a feature SPEC read as an observed
//     failure/debug signal → find-cause + bug-fix workflow + bug-debugger worker.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PROMPT = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/pilot-ellipsize-feature-prompt.txt'), 'utf8');

let tmp;
beforeAll(() => { tmp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-featspec-')); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe.each([['src', resolveSrc], ['installed', resolveInstalled]])('playbook resolution (%s)', (_n, resolve) => {
  it('a build ask that ends with "run the tests and confirm" resolves the feature playbook, not a tie', async () => {
    const r = await resolve({ promptText: PROMPT, executionMode: 'local-build', projectRoot: tmp });
    expect(r.reason).not.toBe('ambiguous-route');
    expect(r.playbookId).toBe('feature-implementation');
  });

  it.each([
    'verify the login flow still works',
    'check that the cache is warm',
    'confirm the cache is populated',
  ])('a check-led ask still resolves verification: %j', async (promptText) => {
    const r = await resolve({ promptText, executionMode: 'review-release', projectRoot: tmp });
    expect(r.playbookId).toBe('verification');
  });
});

describe('error wording inside a feature spec is behavior, not an observed failure', () => {
  const route = (promptText) => deriveTaskRoute({ rootDir: tmp, promptText, commandNamespace: '.claude' });
  const SPEC = 'Implement a new public feature: an ellipsize helper across files in src/text.js and src/index.js.\n';

  it.each([
    '- Throw RangeError when max is invalid.',
    '- Throw an exception when max is invalid.',
    '- Raise a validation error if max is negative.',
  ])('%j keeps the build lane', async (line) => {
    const r = await route(`${SPEC}${line}`);
    expect(r.routeSummary.executionMode).not.toBe('find-cause');
    expect(r.routeSummary.executionScores.failureSignal).toBe(false);
  });

  it('the real pilot prompt routes as a build, not a bug fix', async () => {
    const r = await route(PROMPT);
    expect(r.routeSummary.executionMode).not.toBe('find-cause');
  });

  it('a genuine failure report still reads as a failure', async () => {
    const r = await route('The export crashes with an exception when the list is empty, please investigate');
    expect(r.routeSummary.executionScores.failureSignal).toBe(true);
    expect(r.routeSummary.executionMode).toBe('find-cause');
  });
});
