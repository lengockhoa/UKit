import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Dispatch-compatibility contract (task-c05901b0c96679a3a977885631b12f0a):
// - the omp `tasks[]` example is an ordinary reviewer entry with NO sourceSession / per-task model
//   (not supported by the installed omp build; no seance workaround);
// - the deterministic-rejection retry rule lives in handoff-review.md (template + installed twin).
// These are doc-consistency tests only — they do not probe the omp host.
const REVIEW_FILES = [
  'template_project/.claude/commands/ukit/handoff-review.md',
  '.claude/commands/ukit/handoff-review.md',
];
const DISPATCH_FILES = [
  'template_project/.claude/commands/ukit/handoff-implement.md',
  'template_project/.claude/commands/ukit/handoff-fullstack.md',
  'template_project/.claude/commands/ukit/handoff-review.md',
];

// Fenced blocks that hold an omp `tasks:` array.
function ompTasksBlocks(text) {
  return [...text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)].map((m) => m[1]).filter((b) => /\btasks\s*:/.test(b));
}

describe('dispatch compat — omp tasks[] example is an ordinary reviewer entry', () => {
  for (const rel of REVIEW_FILES) {
    it(`${rel} carries an omp tasks[] example using agent "code-reviewer"`, () => {
      const blocks = ompTasksBlocks(read(rel));
      expect(blocks.length, `${rel} has no omp tasks[] example`).toBeGreaterThan(0);
      expect(blocks.some((b) => /agent:\s*"code-reviewer"/.test(b))).toBe(true);
    });

    it(`${rel} omp tasks[] example has no sourceSession and no per-task model field`, () => {
      for (const block of ompTasksBlocks(read(rel))) {
        expect(block).not.toMatch(/sourceSession/);
        expect(block).not.toMatch(/^\s*model\s*:/m);
      }
    });

    it(`${rel} prohibits unsupported fields by name and rejects a seance workaround`, () => {
      const text = read(rel);
      expect(text).toMatch(/sourceSession/);
      expect(text).toMatch(/never[^\n]{0,200}sourceSession|sourceSession[^\n]{0,200}(not supported|rejected|never)/i);
      expect(text).toMatch(/seance/i);
      expect(text).toMatch(/no seance workaround/i);
    });

    it(`${rel} states the deterministic-rejection retry rule with NOT_RUN and fingerprint`, () => {
      const text = read(rel);
      expect(text).toMatch(/deterministic/i);
      expect(text).toMatch(/NOT_RUN/);
      expect(text).toMatch(/fingerprint/i);
      expect(text).toMatch(/maxAttemptsPerFailure/);
      expect(text).toMatch(/not progress|never reset/i);
    });
  }

  it('the two handoff-review copies stay byte-identical', () => {
    expect(read(REVIEW_FILES[1])).toBe(read(REVIEW_FILES[0]));
  });

  it('dispatch-bearing commands carry no sourceSession/per-task model inside a tasks[] example', () => {
    for (const rel of DISPATCH_FILES) {
      for (const block of ompTasksBlocks(read(rel))) {
        expect(block, rel).not.toMatch(/sourceSession/);
        expect(block, rel).not.toMatch(/^\s*model\s*:/m);
      }
    }
  });
});
