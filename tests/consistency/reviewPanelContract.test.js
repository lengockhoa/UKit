import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

// TASK-002 / SPEC FR-004: the diversity-review contract must land identically in all
// four code-reviewer copies (claude template + installed, omp template + installed)
// and in both handoff-review command copies. Anchors below are the contract's
// canonical vocabulary — do not paraphrase them in the contract text.
const AGENT_FILES = [
  'template_project/.claude/agents/code-reviewer.md',
  '.claude/agents/code-reviewer.md',
  'template_project/.omp/agents/code-reviewer.md',
  '.omp/agents/code-reviewer.md',
];

const COMMAND_FILES = [
  'template_project/.claude/commands/ukit/handoff-review.md',
  '.claude/commands/ukit/handoff-review.md',
];

const AGGREGATE_CLI = 'review-panel-aggregate.mjs';
const CONSENSUS_RULE = 'consensus≥2 identical findings = high signal';
const LEAD_BUCKETS = ['Act on', 'Consider', 'Noted', 'Dismissed'];

function read(rel) {
  return fs.readFileSync(abs(rel), 'utf8');
}

describe('test 1 — happy: panel contract present in all four code-reviewer files', () => {
  for (const rel of AGENT_FILES) {
    it(`${rel} carries the Panel review section with PANEL_MEMBER + AGREEMENT_MAP + buckets`, () => {
      const text = read(rel);
      expect(text).toContain('## Panel review');
      expect(text).toContain('PANEL_MEMBER');
      expect(text).toContain('AGREEMENT_MAP');
      expect(text).toContain("modelRoles['review-panel']");
      expect(text).toContain(CONSENSUS_RULE);
      for (const bucket of LEAD_BUCKETS) {
        expect(text).toContain(bucket);
      }
    });
  }
});

describe('test 2 — edge (parity): installed twins are byte-identical to templates', () => {
  it('.claude/agents/code-reviewer.md === template_project/.claude/agents/code-reviewer.md', () => {
    expect(read('.claude/agents/code-reviewer.md')).toBe(
      read('template_project/.claude/agents/code-reviewer.md'),
    );
  });

  it('.omp/agents/code-reviewer.md === template_project/.omp/agents/code-reviewer.md', () => {
    expect(read('.omp/agents/code-reviewer.md')).toBe(
      read('template_project/.omp/agents/code-reviewer.md'),
    );
  });

  it('.claude/commands/ukit/handoff-review.md === template twin', () => {
    expect(read('.claude/commands/ukit/handoff-review.md')).toBe(
      read('template_project/.claude/commands/ukit/handoff-review.md'),
    );
  });
});

describe('test 3 — edge (missing-member): degenerate panel falls back to a single reviewer', () => {
  for (const rel of AGENT_FILES) {
    it(`${rel} defines the empty/1-entry panel fallback`, () => {
      const text = read(rel);
      expect(text).toMatch(/empty or has one entry/i);
      expect(text).toContain('single reviewer');
      expect(text).toContain('PANEL_MEMBER: solo');
    });
  }
});

describe('test 4 — happy: handoff-review.md names the aggregation CLI + consensus rule', () => {
  for (const rel of COMMAND_FILES) {
    it(`${rel} instructs panel spawn → aggregate → lead bucketing`, () => {
      const text = read(rel);
      expect(text).toContain("modelRoles['review-panel']");
      expect(text).toContain(AGGREGATE_CLI);
      expect(text).toContain(CONSENSUS_RULE);
      for (const bucket of LEAD_BUCKETS) {
        expect(text).toContain(bucket);
      }
    });
  }
});
