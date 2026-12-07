import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-review-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });


// Code reviews and defect/perf/forensics asks that only mention a guidance file
// keep their pre-5.0.15 route (reviewer probes against HEAD 0d23a940).
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit over-match guard (%s)', (_n, resolve) => {
  it.each([
    ['review the playbooks for broken links and fix them', 'bug-fix'],
    ['review the skill.md file and fix the frontmatter error', 'bug-fix'],
    ['audit CLAUDE.md, the hook crashes on load', 'bug-fix'],
    ['evaluate the playbooks loader performance: it takes 3s', 'performance'],
    ['slim down the hook in playbooks loader that leaks memory', 'runtime-forensics'],
    ['evaluate the playbooks loader: it hangs sometimes', 'runtime-forensics'],
    ['please review my changes to playbooks/release.md', 'release'],
    ['review release playbook', 'release'],
  ])('keeps route: %s -> %s', async (text, id) => {
    expect((await resolve(args(text))).playbookId).toBe(id);
  });

  it.each([
    'review playbook-registry.mjs',
    'review CLAUDE.md',
    'review the PR that changed playbooks',
    'review instructions',
    'trim the playbook body to 2400 chars',
  ])('code/diff review never selects skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('skill-evaluation');
  });
});

