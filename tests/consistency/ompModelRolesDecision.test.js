import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const TEMPLATE_CONFIG = 'template_project/.omp/config.yml';
const ACTIVE_CONFIG = '.omp/config.yml';

// TASK-005 / SPEC §5 UD-FR02 + §14 — `decision` is a capability lane (like
// `vision`), not a cost tier: it binds to the LOCAL JEV/Lava typed-decision
// model `unic-decision` (see docs/pstack/UNIC_DECISION_GUIDE.md). It must ship
// in both config copies and must never be rewritten to a vendor model name.
const COST_TIERS_AND_VISION = {
  smol: 'unic-lite',
  default: 'unic-code',
  slow: 'unic-smart',
  vision: 'unic-vision',
  lite: 'unic-lite',
  code: 'unic-code',
  smart: 'unic-smart',
};

describe('modelRoles.decision capability lane (TASK-005)', () => {
  // case 1 — both config copies carry the role. The template copy is tracked
  // and always present; the root copy is a gitignored installed mirror, so it
  // is checked when present (same skip convention as configDocsSync.test.js).
  it('case 1: template_project/.omp/config.yml binds decision: unic-decision; tiers + vision unchanged', () => {
    const parsed = YAML.parse(fs.readFileSync(abs(TEMPLATE_CONFIG), 'utf8'));
    expect(parsed.modelRoles.decision).toBe('unic-decision');
    for (const [key, value] of Object.entries(COST_TIERS_AND_VISION)) {
      expect(parsed.modelRoles[key]).toBe(value);
    }
    // no literal vendor model name substituted for the alias
    for (const value of Object.values(parsed.modelRoles)) {
      expect(value).toMatch(/^unic-/);
    }
  });

  it('case 1b: root .omp/config.yml (installed copy) carries the same binding when present', () => {
    if (!fs.existsSync(abs(ACTIVE_CONFIG))) return; // fresh clone / worktree — nothing installed
    const parsed = YAML.parse(fs.readFileSync(abs(ACTIVE_CONFIG), 'utf8'));
    expect(parsed.modelRoles.decision).toBe('unic-decision');
    for (const [key, value] of Object.entries(COST_TIERS_AND_VISION)) {
      expect(parsed.modelRoles[key]).toBe(value);
    }
  });

  // case 2 — the modelRoles block keeps its explanatory comments, including
  // the new decision capability-lane note, and the alias block is untouched.
  it('case 2: capability-lane comment block survives; aliases untouched', () => {
    const text = fs.readFileSync(abs(TEMPLATE_CONFIG), 'utf8');
    expect(text).toContain('capability lane');
    expect(text).toContain('unic-decision');
    expect(text).toContain('UNIC_DECISION_GUIDE.md');
    expect(text).toContain('lite: unic-lite');
    expect(text).toContain('code: unic-code');
    expect(text).toContain('smart: unic-smart');
  });

  // case 3 — mergeOmpConfig per-key union (src/core/ompConfigMerge.js §7.3):
  // an existing install that predates `decision` gains it while every
  // user-owned role survives verbatim; a template-matching install is a no-op.
  it('case 3: merge adds decision to a pre-decision install and preserves user roles', () => {
    const renderedText = fs.readFileSync(abs(TEMPLATE_CONFIG), 'utf8');
    const existingText = `modelRoles:
  lite: unic-lite
  code: unic-code
  smart: my-model
  vision: unic-vision
  advisor: x

tools:
  approval:
    bash: allow
`;
    const { text, report } = mergeOmpConfig(existingText, renderedText);
    const parsed = YAML.parse(text);
    expect(parsed.modelRoles.decision).toBe('unic-decision');
    expect(parsed.modelRoles.smart).toBe('my-model');
    expect(parsed.modelRoles.advisor).toBe('x');
    expect(parsed.modelRoles.lite).toBe('unic-lite');
    expect(report.addedModelRoleKeys).toContain('decision');
    expect(report.preservedModelRoles).toBe(true);
  });

  it('case 3b: render idempotency — merging a template-matching install is a no-op', () => {
    const renderedText = fs.readFileSync(abs(TEMPLATE_CONFIG), 'utf8');
    const { text, report } = mergeOmpConfig(renderedText, renderedText);
    expect(text).toBe(renderedText);
    expect(report.addedModelRoleKeys).toEqual([]);
    expect(report.preservedModelRoles).toBe(false);
  });
});
