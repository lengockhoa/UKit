import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-compete-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });


// Review round 3: a trailing guidance clause never overrides a leading feature/refactor/migration
// task, and code nouns, file extensions, security audits and questions stay off skill-evaluation.
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit competing intents (%s)', (_n, resolve) => {
  it.each([
    ['add a dark mode toggle to settings and audit the skills', 'small-feature'],
    ['migrate the skills to the new frontmatter schema, then audit CLAUDE.md', 'migration'],
    ['refactor the router module, then prune unused skills', 'refactor'],
    ['implement caching in the router, and review AGENTS.md and CLAUDE.md afterwards', 'small-feature'],
    ['write a test for prune skills', 'small-feature'],
    ['add a reduce function to skills', 'small-feature'],
  ])('keeps route: %s -> %s', async (text, id) => {
    expect((await resolve(args(text))).playbookId).toBe(id);
  });

  it.each([
    'audit skills.json',
    'audit the skills.test.js',
    'kiểm toán skills.json',
    'reduce memory usage of the skills loader',
    'prune old files from the skills dir',
    'reduce duplication in skills tests',
    'trim trailing whitespace in all skills',
    'what does audit CLAUDE.md do?',
    'audit the security of our skills',
    'resume where we left off and audit agent rules',
  ])('never skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('skill-evaluation');
  });
});
