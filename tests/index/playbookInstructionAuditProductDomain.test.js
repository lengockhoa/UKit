import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-domain-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });


// Review round 4: in installed projects "skills"/"playbooks"/"kỹ năng" are often app-domain
// nouns (profiles, games, APIs). They count as agent guidance only next to a guidance file
// (AGENTS.md/CLAUDE.md/SKILL.md), with an agent qualifier (agent skills, UKit playbooks,
// .claude/skills), or — deliberately — as the bare object that ends the prompt ("review the skills").
describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit product-domain guard (%s)', (_n, resolve) => {
  it.each([
    'audit the skills balance for the warrior class',
    'trim skills list in the candidate profile',
    'audit skills endpoint responses',
    'audit skills API',
    'reduce skills bundle size',
    'prune skills older than 2 years',
    'trim skills from the user profile UI',
    'audit skills data in staging',
    'cắt giảm kỹ năng trong hồ sơ ứng viên',
    'review skills and playbooks code',
    'review skills and playbooks endpoints',
    'review the skills. They appear on the candidate profile page',
    'trim skills. Only keep the top 5 per candidate',
    'Kiểm toán skill, trong module nhân sự',
    'rà soát các kỹ năng, của ứng viên trên trang hồ sơ',
    'review all skills, levels and endorsements in the LinkedIn clone',
    'trim skills, playbooks in our game',
  ])('app-domain noun never selects skill-evaluation: %s', async (text) => {
    expect((await resolve(args(text))).playbookId).not.toBe('skill-evaluation');
  });

  it('trim the skills array before saving keeps bug-fix', async () => {
    expect((await resolve(args('trim the skills array before saving'))).playbookId).toBe('bug-fix');
  });

});
