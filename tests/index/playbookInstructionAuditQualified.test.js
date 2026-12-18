import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-qualified-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });


// Agent-qualified sets and a bare object that ends the prompt are guidance audits.
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit qualified objects (%s)', (_n, resolve) => {
  it.each([
    'audit the agent skills',
    'prune UKit playbooks',
    'prune .claude/skills',
    'audit AGENTS.md and the skills',
    'trim skills.',
    'review the skills!',
  ])('agent-qualified or prompt-final object selects skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).toBe('skill-evaluation');
  });

  it.each([
    'review the skills for ukitchen',
    'review the skills for the agent portal page',
    'review the skills for agent-matching service',
    'đánh giá kỹ năng cho tác nhân bán hàng',
  ])('agent qualifier followed by more words never selects skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('skill-evaluation');
  });

  it.each(['review the skills for the agents', 'đánh giá kỹ năng cho tác nhân'])(
    'prompt-final agent qualifier selects skill-evaluation: %s', async (text) => {
      expect((await resolve(args(text))).playbookId).toBe('skill-evaluation');
    });
});
