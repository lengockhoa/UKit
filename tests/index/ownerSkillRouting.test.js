// @test-size light
// An owner's own Skill without a `triggers:` list is still selected when the prompt names it or a file its description
// covers, and never on loose words. Cases: 10
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';

let root;
const put = (id, head) => { fs.mkdirSync(path.join(root, '.claude/skills', id), { recursive: true }); fs.writeFileSync(path.join(root, '.claude/skills', id, 'SKILL.md'), `---\nname: ${id}\n${head}\n---\n# Body\nsrc/body.js\n`); };
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-skill-'));
  put('acme-invoice', 'description: Use when changing Acme invoice totals, rounding or src/invoice.js.');
  put('ledger', 'description: >-\n  Rules for the finance ledger,\n  kept in data/ledger/rules.json.\nversion: 1');
  put('ship-notes', 'description: Notes for src/notes.js.\ntriggers: [release diary]');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
const ids = async (prompt) => (await routeTask({ rootDir: root, promptText: prompt, adapter: 'claude', commandNamespace: '.claude' }, { deadlineMs: 20_000 })).activeSkills.map((s) => s.id);
const picks = async (prompt, id) => (await ids(prompt)).includes(id);

describe('owner Skill selection', () => {
  it.each([
    ['Fix total(): it does not follow our Acme invoice rounding rule and the test fails.', 'acme-invoice'],
    ['Sửa hàm total cho đúng quy tắc invoice của ACME', 'acme-invoice'],
    ['Use the acme-invoice skill here.', 'acme-invoice'],
    ['src/invoice.js returns a wrong total, fix it.', 'acme-invoice'],
    ['Check data/ledger/rules.json for a missing case.', 'ledger'],
    ['Write today\'s release diary.', 'ship-notes'],
  ])('%s', async (prompt, id) => { expect(await picks(prompt, id)).toBe(true); });
  it.each([
    ['Fix the rounding in the totals column.', 'acme-invoice'],
    ['Add a ledger view to the finance page.', 'ledger'],
    ['Refactor src/body.js.', 'acme-invoice'],
    ['Fix the crash in src/notes.js.', 'ship-notes'],
  ])('not selected on loose words, body text or when the owner listed triggers: %s', async (prompt, id) => { expect(await picks(prompt, id)).toBe(false); });
});
