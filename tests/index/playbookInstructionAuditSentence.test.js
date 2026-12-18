import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-sentence-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });

// Strong guidance wording leads only over asks in later sentences; an app noun right after it
// ("agent rules page") or a competing ask in the same sentence keeps the ordinary route.
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit sentence scope (%s)', (_n, resolve) => {
  it.each([
    ['review the agent rules page, it crashes on save', 'bug-fix'],
    ['review agent-facing docs for the login bug fix', 'bug-fix'],
    ['review the agent rules form and add a delete button', 'feature-implementation'],
    ['review agent guidance and then publish', 'release'],
    ['audit agent guidance then fix the broken hook', 'bug-fix'],
    ['evaluate agent context size and verify the tests pass', 'verification'],
    ['review agent guidance e.g. the docs and publish', 'release'],
    ['review agent guidance, i.e. the root docs, then fix the hook crash', 'bug-fix'],
    ['rà soát lỗi đăng nhập', 'bug-fix'],
  ])('keeps its route: %s → %s', async (text, expected) => {
    expect((await resolve(args(text))).playbookId).toBe(expected);
  });

  it('app endpoint named with agent wording never selects skill-evaluation', async () => {
    expect((await resolve(args('review the agent instructions endpoint, it returns 500'))).playbookId).not.toBe('skill-evaluation');
  });

  // By design: the audit leads when it is the first sentence's ask (the owner prompt relies on it).
  it.each([
    'Audit the agent-facing guidance. Do not fix product bugs or publish.',
    'audit agent guidance. Then fix the hook crash.',
    'Rà soát và rút gọn các quy tắc dành cho tác nhân',
  ])('a competing ask in a later sentence does not override the audit: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).toBe('skill-evaluation');
  });
});
