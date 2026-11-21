import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-standing-'));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });

describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('standing conditional bug phrasing (%s)', (_n, resolve) => {
  it.each([
    'Fix bug trong quá trình code và test',
    'fix bugs during development and testing',
  ])('does not mint bug-fix: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('bug-fix');
  });
  it.each([
    'fix the Save button',
    'fix bug trong quá trình login, login crashes on submit',
    // review 3.5.21: the standing clause must not swallow a following defect
    'fix bugs during login: crash on submit',
    'fix bug while login fails',
    'fix bug during login page rendering',
    'fix bugs in the course of login 500 error',
    'fix bug during checkout (payment broken)',
  ])('a real defect order still mints bug-fix: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).toBe('bug-fix');
  });
});
