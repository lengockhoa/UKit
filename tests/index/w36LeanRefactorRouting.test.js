// @test-size small
// V5-13 S36: a Lean Code order (consolidate duplicated code, delete dead code) is a structure-only change and must
// route the refactor playbook (pin -> migrate every caller -> delete the old surface), in the src registry and in the
// installed mirror alike. Before the fix these prompts matched no playbook row at all (reason no-route-match).
// Controls: file dedupe, cloning a page and an ordinary feature keep their previous routes.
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
];

describe('lean code orders route the refactor playbook', () => {
  for (const [name, fn] of surfaces) {
    it.each(LEAN)(`${name}: %s`, async (p) => {
      const r = await route(fn, p);
      expect([r.playbookId, r.workGroup]).toEqual(['refactor', 'refactor']);
    });
  }

  it('controls keep their routes on both surfaces', async () => {
    for (const [, fn] of surfaces) {
      expect((await route(fn, 'Help me organize this messy folder and dedupe duplicate files')).playbookId).not.toBe('refactor');
      expect((await route(fn, 'Add a CSV export to src/report.js.')).playbookId).toBe('small-feature');
      expect((await route(fn, 'Extract the retry logic into a helper')).playbookId).toBe('refactor');
    }
  });
});
