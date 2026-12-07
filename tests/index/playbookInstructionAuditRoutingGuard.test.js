import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-neg-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });


// Ordinary prompts keep their routes; the audit route applies only when the audit is the lead intent.
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit routing keeps other routes (%s)', (_n, resolve) => {
  it.each([
    ['fix the Save button', 'bug-fix'],
    ['fix bugs during login: crash on submit', 'bug-fix'],
    ['the login skill crashes on submit, fix it', 'bug-fix'],
    ['sửa lỗi nút Save', 'bug-fix'],
    ['Sửa lỗi CLI, có thể tham khảo skill', 'bug-fix'],
    ['verify the audit passes', 'verification'],
    ['publish 5.0.15 to npm', 'release'],
    // An audit verb + guidance word that only trails a leading fix/check/release ask keeps that route.
    ['fix the crash in login, then review the instructions output', 'bug-fix'],
    ['fix the bug where reduce() skips skills in the loader', 'bug-fix'],
    ['sửa lỗi crash khi login rồi đánh giá lại hướng dẫn', 'bug-fix'],
    ['đánh giá code này và hướng dẫn tôi sửa lỗi', 'bug-fix'],
    ['Fix the CLI crash; review the instructions in AGENTS.md before editing.', 'bug-fix'],
    ['Verify that CI can audit skills.', 'verification'],
    ['publish 5.0.15 after you review the skills', 'release'],
    ['Publish 5.0.15 after we review the release instructions.', 'release'],
  ])('unchanged route: %s -> %s', async (text, id) => {
    expect((await resolve(args(text))).playbookId).toBe(id);
  });

  it.each([
    'trim whitespace in the install instructions',
    'audit the npm dependencies following the instructions in SECURITY.md',
    'run the tests and evaluate whether the skills tests pass',
  ])('generic "instructions"/"skills" wording never selects skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('skill-evaluation');
  });

  it('add a frontend skill for Vue forms keeps its prior route', async () => {
    expect((await resolve(args('add a frontend skill for Vue forms'))).playbookId).toBe(BASELINE_ADD_SKILL);
  });
});
const BASELINE_ADD_SKILL = 'small-feature';
