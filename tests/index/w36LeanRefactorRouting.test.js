// @test-size small
// V5-13 S36: a Lean Code order (consolidate duplicated code, delete dead code) is a structure-only change and must
// route the refactor playbook (pin -> migrate every caller -> delete the old surface), in the src registry and in the
// installed mirror alike. Before the fix these prompts matched no playbook row at all (reason no-route-match).
// Controls: file dedupe, an ordinary feature, and every audited Lean-word prompt that is a defect, create, question,
// performance or read-only ask keep the route they had before the Lean trigger (never ambiguous, never refactor).
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolvePlaybookId as srcResolve } from '../../src/index/playbookRegistry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const builtinDir = path.join(ROOT, 'template_user', 'playbooks');
const mirror = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/index/playbook-registry.mjs')).href);
const surfaces = [['src', srcResolve], ['installed mirror', mirror.resolvePlaybookId]];
const route = (fn, promptText) => fn({ promptText, executionMode: 'local-build', builtinDir, homeDir: path.join(ROOT, '.no-home'), projectRoot: null });

const LEAN = [
  'Consolidate the duplicate toCsv helpers in src/report.js and src/export.js into one module.',
  'Deduplicate the toCsv helper and remove the dead copy.',
  'Remove dead code from src/report.js',
  'Delete the duplicated logic in src/report.js and keep the one in src/csv.js',
  'xóa code trùng lặp trong src/report.js',
  'Remove the unused export in src/a.js',
  'Delete unused functions in utils.js',
  'Merge the two copies of formatDate into one',
];

// S36 audit controls: a Lean word inside a defect, create, question, performance or read-only ask keeps the route
// it had before the Lean trigger existed (null = no playbook). Never ambiguous, never refactor.
const CONTROLS = [
  ['Write a dedupe helper for email addresses', 'small-feature'],
  ['Create a deduplicate() method on the Cart class', 'small-feature'],
  ['Add deduplication to the import code so repeated rows are skipped', 'small-feature'],
  ['Add a dedupe step to the CSV import functions', 'small-feature'],
  ['Add a feature that warns about dead code in the linter output', 'small-feature'],
  ['Fix the bug where dedupe logic drops valid rows', 'bug-fix'],
  ['hàm trùng tên với thư viện gây lỗi', 'bug-fix'],
  ['mã bị trùng khi tạo đơn hàng, sửa giúp', 'small-feature'],
  ['Why is there duplicated code in src/a.js and src/b.js?', 'investigation'],
  ['Our consolidation module is slow, takes 3s per call', 'performance'],
  ['Find dead code in the repo and list it, do not change anything', null],
  ['The consolidated report module throws TypeError on empty input', null],
];

describe('lean code orders route the refactor playbook', () => {
  for (const [name, fn] of surfaces) {
    it.each(LEAN)(`${name}: %s`, async (p) => {
      const r = await route(fn, p);
      expect([r.playbookId, r.workGroup]).toEqual(['refactor', 'refactor']);
    });
  }

  for (const [name, fn] of surfaces) {
    it.each(CONTROLS)(`${name} control: %s -> %s`, async (p, expected) => {
      const r = await route(fn, p);
      expect(r.reason).not.toBe('ambiguous-route');
      expect(r.playbookId).toBe(expected);
    });
  }

  it('the defect control still routes bug-fix in a local-fix lane', async () => {
    for (const [, fn] of surfaces) {
      const r = await fn({ promptText: 'The consolidated report module throws TypeError on empty input', executionMode: 'local-fix', builtinDir, homeDir: path.join(ROOT, '.no-home'), projectRoot: null });
      expect(r.playbookId).toBe('bug-fix');
    }
  });

  it('controls keep their routes on both surfaces', async () => {
    for (const [, fn] of surfaces) {
      expect((await route(fn, 'Help me organize this messy folder and dedupe duplicate files')).playbookId).not.toBe('refactor');
      expect((await route(fn, 'Add a CSV export to src/report.js.')).playbookId).toBe('small-feature');
      expect((await route(fn, 'Extract the retry logic into a helper')).playbookId).toBe('refactor');
    }
  });
});
