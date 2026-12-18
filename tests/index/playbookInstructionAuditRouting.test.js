import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookId as mirrorResolve } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const builtinDir = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-instr-audit-'));
afterAll(() => fs.rmSync(sandbox, { recursive: true, force: true }));
const args = (promptText) => ({ promptText, executionMode: 'local-fix', escalationTriggers: [],
  projectRoot: path.join(sandbox, 'p'), homeDir: path.join(sandbox, 'h'), builtinDir });

const FIRST = 'Carry out an evidence-based audit and reduction of the agent-facing guidance in the UKit repository. Replace as much mechanically enforceable prose as possible with executable checks, types, typed interfaces, lints, or tests. Then run a blinded A/B/C evaluation to determine which remaining guidance improves results enough to justify its context cost.';
const FULL = `${FIRST}

Do not fix or implement product behavior. Verify every claim, and do not release or publish anything; no need to test the CLI. Reduce context, then reduce it again.`;
const OWNER = fs.readFileSync(path.resolve(import.meta.dirname, '../fixtures/routing/instruction-audit-owner-prompt.txt'), 'utf8');

describe.each([['mirror', mirrorResolve], ['src', srcResolve]])('instruction-audit routing (%s)', (_n, resolve) => {
  it.each([
    ['first paragraph', FIRST],
    ['full prompt with competing verbs', FULL],
    ['verbatim owner prompt (regression fixture)', OWNER],
    ['rà soát và rút gọn AGENTS.md, CLAUDE.md và các skill', 'rà soát và rút gọn AGENTS.md, CLAUDE.md và các skill'],
    ['VI instruction context', 'audit lại hướng dẫn agent (instruction context) xem cái nào đáng giữ'],
    ['VI verb+object rút gọn quy tắc tác nhân', 'Rà soát và rút gọn các quy tắc dành cho tác nhân'],
    ['VI kiểm toán ngữ cảnh hướng dẫn', 'Kiểm toán ngữ cảnh hướng dẫn'],
    ['trim playbooks', 'trim down the playbooks to cut context cost'],
    ['VI direct object skill', 'Kiểm toán skill'],
    ['VI bộ kỹ năng', 'Rà soát bộ kỹ năng'],
    ['EN review the skills', 'review the skills'],
    ['make this a skill', 'make this a skill'],
    ['skill outcomes', 'did the new routing skill improve outcomes?'],
  ])('routes skill-evaluation: %s', async (_label, text) => {
    const r = await resolve(args(text));
    expect(r.reason).toBeUndefined();
    expect(r.playbookId).toBe('skill-evaluation');
  });


  it('a resumable run record does not pull the owner audit prompt into session-pickup', async () => {
    const root = fs.mkdtempSync(path.join(sandbox, 'resume-'));
    fs.mkdirSync(path.join(root, '.ukit', 'storage', 'runs'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'runs', 'r1.json'), '{}');
    const withRecord = (promptText) => ({ ...args(promptText), projectRoot: root });
    expect((await resolve(withRecord(OWNER))).playbookId).toBe('skill-evaluation');
    expect((await resolve(withRecord('resume the run'))).playbookId).toBe('session-pickup');
  });
});
