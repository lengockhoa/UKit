import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePlaybookId } from '../../src/index/playbookRegistry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const builtinDir = path.join(ROOT, 'template_user', 'playbooks');

function route(promptText, executionMode, extra = {}) {
  return resolvePlaybookId({ promptText, executionMode, escalationTriggers: [], projectRoot: ROOT, homeDir: path.join(ROOT, '.nohome'), builtinDir, ...extra });
}

describe('lane fallback requires a defect signal (local-fix)', () => {
  it.each([
    'update the version string to 5.0.15',
    'use tabs instead of spaces in format.js',
    'only show the banner after login',
    'change the button color',
    'always run tests before commit',
  ])('%s -> not bug-fix', async (p) => {
    const r = await route(p, 'local-fix');
    expect(r.playbookId).not.toBe('bug-fix');
  });
  it('a bare change verb with no defect or standing policy has no playbook', async () => {
    expect((await route('change the button color', 'local-fix')).playbookId).toBeNull();
  });
  it('real defect still bug-fix', async () => {
    expect((await route('the login button throws TypeError', 'local-fix')).playbookId).toBe('bug-fix');
  });
});

describe('tiny-fix lane honours the risk floor', () => {
  it('rename the session cookie in auth keeps a playbook', async () => {
    const r = await route('rename the session cookie', 'tiny-fix', { targetFile: 'src/api/auth/session.js' });
    expect(r.playbookId).toBe('refactor');
  });
  it('plain typo fix in a label (no risk) has no playbook', async () => {
    expect((await route('fix the typo in the login label', 'tiny-fix')).playbookId).toBeNull();
  });
});

describe('vietnamese pre-release check and forensics question guard', () => {
  it('"kiểm tra trước khi release" is not release', async () => {
    expect((await route('kiểm tra trước khi release', 'review-release')).playbookId).not.toBe('release');
  });
  it.each([
    'memory keeps growing, does that matter?',
    'the cache is leaking memory, what do you think?',
  ])('%s -> not runtime-forensics', async (p) => {
    expect((await route(p, 'find-cause')).playbookId).not.toBe('runtime-forensics');
  });
  it('an actual leak order is still runtime-forensics', async () => {
    expect((await route('memory keeps growing after each request', 'find-cause')).playbookId).toBe('runtime-forensics');
  });
});
