import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-004 / FR-004: every shipped instruction template carries the same
// "Stall & Wait Reporting" rules block — wait announcements, verbatim error
// surfacing, network/API (never UKit) blame, and a CONDITIONAL one-tool-call
// workaround scoped to malformed/concatenated tool-input errors or
// known-affected harnesses only.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');

const TARGETS = [
  'template_project/CLAUDE.md',
  'template_project/AGENTS.md',
  'CLAUDE.md',
  'AGENTS.md',
];

const HEADING = '## Stall & Wait Reporting';

function extractBlock(content) {
  const start = content.indexOf(HEADING);
  if (start === -1) return null;
  const rest = content.slice(start + HEADING.length);
  const next = rest.search(/^## /m);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('c33 — Stall & Wait Reporting guidance shipped in instruction files', () => {
  it('marker heading present in every shipped instruction file', () => {
    for (const target of TARGETS) {
      const content = read(target);
      expect(content, `${target} missing "${HEADING}"`).toContain(HEADING);
    }
  });

  it('block is <=15 lines and carries all three rules', () => {
    for (const target of TARGETS) {
      const block = extractBlock(read(target));
      expect(block, `${target}: block not found`).not.toBeNull();
      const lines = block.split('\n').filter((l) => l.trim().length > 0);
      expect(
        lines.length,
        `${target}: block has ${lines.length} non-empty lines (>15)`
      ).toBeLessThanOrEqual(15);

      // Rule 1: announce waits + verbatim errors + suspect network/API, never UKit.
      expect(block, `${target}: missing wait announcement`).toMatch(
        /[Ww]aiting for/
      );
      expect(block, `${target}: missing verbatim error rule`).toMatch(
        /verbatim/i
      );
      expect(block, `${target}: missing network/API suspect rule`).toMatch(
        /network|API/i
      );
      expect(block, `${target}: must never blame UKit`).toMatch(
        /never blame UKit/i
      );

      // Rule 2: cross-reference the every-stop-says-why contract.
      expect(block, `${target}: missing stop-reason cross-reference`).toMatch(
        /every stop|stops? (say|name)/i
      );

      // Rule 3: CONDITIONAL one-tool-call workaround — not a blanket rule.
      expect(block, `${target}: missing one-tool-call workaround`).toMatch(
        /one tool call per (assistant )?message/i
      );
      expect(
        block,
        `${target}: workaround must be conditional (only when …)`
      ).toMatch(/only when/i);
      expect(block, `${target}: missing trigger condition`).toMatch(
        /malformed|concatenated|known-affected/i
      );
    }
  });
});
