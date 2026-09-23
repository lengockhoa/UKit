import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

// The delivery skill ships as a `{{…}}` template (rendered on install) plus a rendered
// active mirror (`.claude/skills/delivery/SKILL.md`). configDocsSync skips `{{` files, so
// parity here is checked by content anchors, not bytes — and because placeholders differ
// between the two copies, the anchors must avoid `{{…}}` lines.
const COPIES = [
  'template_project/.claude/skills/delivery/SKILL.md',
  '.claude/skills/delivery/SKILL.md',
];

// Canonical ladder wording pinned in docs/AI_HANDOFF/PLAN.md §3 (roadmap §5.1). TASK-004/
// TASK-005 pin the same anchors; do not paraphrase these substrings.
const LADDER_ANCHORS = [
  'smallest solution that fully meets',
  'same semantics',
  'standard library, native platform API, or an already-installed dependency',
  'custom code or a new dependency',
  'Never drop validation, security, accessibility',
  'root cause',
  'No speculative abstraction',
];

// The bug this guards: Tier 2 mandated an unconditional Glob/Grep scan even when the
// project index existed, contradicting the repo's index-first contract (roadmap §3).
const OLD_SCAN_MANDATE = [
  'Glob file tree → know what exists where',
  'Grep function/class/export signatures',
];

describe.each(COPIES)('%s', (rel) => {
  const text = fs.readFileSync(abs(rel), 'utf8');

  it('carries the canonical solution-selection ladder and carve-outs', () => {
    for (const anchor of LADDER_ANCHORS) {
      expect(text, `missing anchor: ${anchor}`).toContain(anchor);
    }
  });

  it('drops the unconditional scan mandate for an index-first fallback', () => {
    for (const old of OLD_SCAN_MANDATE) {
      expect(text, `unconditional mandate still present: ${old}`).not.toContain(old);
    }
    expect(text).toMatch(/index\/resolver[\s\S]*Glob\/Grep[\s\S]*only when/);
    expect(text).toMatch(/(?:stale|missing|no match)/);
  });

  it('retains existing protections', () => {
    expect(text).toContain('Docs are the center');
    expect(text).toContain('Source is always truth');
    expect(text).toContain('No drive-by refactors');
  });

  it('keeps the Execution Rules smallest-change rule intact', () => {
    expect(text).toContain('Smallest correct change set');
  });
});
