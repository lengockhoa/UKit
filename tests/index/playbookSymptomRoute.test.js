import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePlaybookId } from '../../src/index/playbookRegistry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const builtinDir = path.join(ROOT, 'template_user', 'playbooks');
const route = (promptText) => resolvePlaybookId({ promptText, executionMode: 'local-fix', escalationTriggers: [], projectRoot: ROOT, homeDir: path.join(ROOT, '.nohome'), builtinDir });

describe('symptom wording routes to bug-fix on local-fix', () => {
  it.each([
    'export always produces an empty file',
    'login always returns null for admins',
    'the endpoint returns 500',
    'the worker never responds',
    'form không lưu được',
    'bảng hiển thị sai',
    "the form doesn't save",
    'nút không hoạt động',
    'trang bị trắng trang',
    'fix the wrong total',
  ])('%s -> bug-fix', async (p) => {
    expect((await route(p)).playbookId).toBe('bug-fix');
  });
});

describe('policies and plain change orders stay non-bug-fix', () => {
  it.each([
    'always run tests before commit',
    'từ nay luôn viết test trước',
    'change the button color',
    'update the version string to 5.0.15',
    'use tabs instead of spaces in format.js',
    'only show the banner after login',
  ])('%s -> not bug-fix', async (p) => {
    expect((await route(p)).playbookId).not.toBe('bug-fix');
  });
});
