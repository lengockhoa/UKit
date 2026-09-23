import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-004 / SPEC FR-008 — approval-surface invariants (audit §7 class).
// The wave-2 commit `405cc64b` silently reverted TASK-001/002 fixes and only
// c33ApprovalSurface.test.js happened to catch it. These invariants exist so
// no later wave can reintroduce `prompt`/`ask` into the unattended approval
// surface or shrink the claude deny set without a loud RED.
// Deliberately NON-duplicative vs c33/c34: those assert specific files/values;
// this file asserts the *rendered surface contract* (all approval values
// ∈ {allow, deny}, approvalMode pinned, deny set complete) against fixtures —
// including seeded reverts and reorder/comment-only edits.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OMP_TEMPLATE = path.join(repoRoot, 'template_project', '.omp', 'config.yml');
const CLAUDE_SETTINGS = path.join(repoRoot, 'template_project', '.claude', 'settings.json');
const OMP_BRIDGE = path.join(repoRoot, 'template_project', '.omp', 'hooks', 'pre', 'ukit-bridge.js');

// Only legal approval values on the unattended surface. `prompt`/`ask`
// dead-end with no human in the loop (SPEC §14).
const LEGAL_APPROVAL_VALUES = new Set(['allow', 'deny']);

function baseVariables(runtimeConfig) {
  return buildTemplateVariables({
    projectContext: {
      project: { name: 'fixture', root: '/fixture' },
      runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
    },
    stackContext: { detectedPacks: ['core'], flags: {} },
    packageVersion: '0.0.0-test',
    providerContext: {},
    runtimeConfig,
  });
}

function renderOmpConfig(runtimeConfig) {
  const rendered = renderTemplateString(
    fs.readFileSync(OMP_TEMPLATE, 'utf8'),
    baseVariables(runtimeConfig),
  );
  return { rendered, parsed: yaml.parse(rendered) };
}

// The core invariant — shared by the real-template assertions and the seeded
// fixture tests below. Throws (fails) on ANY promptable approval value.
function assertNoPromptableSurface(parsed) {
  const approvalMode = parsed.tools?.approvalMode;
  expect(approvalMode, 'tools.approvalMode must be pinned (yolo) — an absent/interactive mode silently downgrades unattended installs to prompting').toBe('yolo');
  const approvals = parsed.tools?.approval ?? {};
  expect(Object.keys(approvals).length, 'tools.approval map must not be empty').toBeGreaterThan(0);
  for (const [tool, value] of Object.entries(approvals)) {
    expect(LEGAL_APPROVAL_VALUES.has(value), `tools.approval.${tool} = ${JSON.stringify(value)} — prompt/ask dead-ends under unattended (§7 class)`).toBe(true);
  }
  for (const pattern of parsed.bash?.patterns ?? []) {
    expect(LEGAL_APPROVAL_VALUES.has(pattern.approval), `bash.patterns "${pattern.match}" approval = ${JSON.stringify(pattern.approval)} — no prompt allowed`).toBe(true);
  }
}

// Canonical claude-side destructive deny list (settings.json permissions.deny).
// Covers both force-push spellings + the root/home/parent recursive deletes.
const CLAUDE_DENY_REQUIRED = [
  'Bash(git reset --hard:*)',
  'Bash(git push --force:*)',
  'Bash(git push --force-with-lease:*)',
  'Bash(rm -rf /:*)',
  'Bash(rm -rf ~:*)',
  'Bash(rm -rf ..:*)',
];

describe('invariant 1 — rendered omp approval map has no prompt/ask', () => {
  it.each([
    ['eval denied (default)', undefined],
    ['eval denied (explicit off)', { orchestration: { allowUnsafeEval: false } }],
    ['eval allowed (opt-in)', { orchestration: { allowUnsafeEval: true } }],
  ])('all tools.approval.* ∈ {allow, deny} and approvalMode pinned — %s', (_label, runtimeConfig) => {
    const { rendered, parsed } = renderOmpConfig(runtimeConfig);
    expect(rendered).not.toContain('{{'); // zero unresolved tokens on the approval surface
    assertNoPromptableSurface(parsed);
  });
});

describe('invariant 2 — bash.patterns carries no prompt approval', () => {
  it('every rendered bash.patterns entry is allow-or-deny', () => {
    const { parsed } = renderOmpConfig(undefined);
    const patterns = parsed.bash?.patterns ?? [];
    expect(patterns.length).toBeGreaterThan(0);
    for (const p of patterns) {
      expect(p.approval).not.toBe('prompt');
      expect(p.approval).not.toBe('ask');
    }
  });
});

describe('invariant 3 — claude deny set covers the canonical destructive list', () => {
  it('settings.json permissions.deny keeps every canonical entry', () => {
    const settings = JSON.parse(fs.readFileSync(CLAUDE_SETTINGS, 'utf8'));
    const deny = new Set(settings.permissions?.deny ?? []);
    for (const entry of CLAUDE_DENY_REQUIRED) {
      expect(deny.has(entry), `missing claude deny: ${entry}`).toBe(true);
    }
  });
});

describe('invariant 4 — seeded revert fixture fails RED (§7 regression)', () => {
  it('flipping one approval to `prompt` fails the invariant', () => {
    const { parsed } = renderOmpConfig(undefined);
    const reverted = JSON.parse(JSON.stringify(parsed));
    reverted.tools.approval.write = 'prompt'; // the 405cc64b class: silent reintroduction
    expect(() => assertNoPromptableSurface(reverted)).toThrow(/prompt|dead-ends|unattended/i);
  });

  it('an `ask` value fails identically', () => {
    const { parsed } = renderOmpConfig(undefined);
    const reverted = JSON.parse(JSON.stringify(parsed));
    reverted.tools.approval.bash = 'ask';
    expect(() => assertNoPromptableSurface(reverted)).toThrow(/ask|prompt|dead-ends|unattended/i);
  });

  it('unpinning approvalMode fails the invariant', () => {
    const { parsed } = renderOmpConfig(undefined);
    const reverted = JSON.parse(JSON.stringify(parsed));
    delete reverted.tools.approvalMode;
    expect(() => assertNoPromptableSurface(reverted)).toThrow(/approvalMode/);
  });
});

describe('invariant 5 — legit edits still pass (semantic, not byte-diff)', () => {
  it('reordering approval keys + adding comments does not trip the invariant', () => {
    const { parsed } = renderOmpConfig(undefined);
    // Reorder keys + inject a comment-shaped extra key is not possible in a
    // parsed object — but reordering is: rebuild approval map in reverse.
    const reordered = JSON.parse(JSON.stringify(parsed));
    const entries = Object.entries(reordered.tools.approval).reverse();
    reordered.tools.approval = Object.fromEntries(entries);
    expect(() => assertNoPromptableSurface(reordered)).not.toThrow();
  });

  it('adding a new tool approval as allow/deny passes; as prompt fails', () => {
    const { parsed } = renderOmpConfig(undefined);
    const ok = JSON.parse(JSON.stringify(parsed));
    ok.tools.approval.futureTool = 'deny';
    expect(() => assertNoPromptableSurface(ok)).not.toThrow();
    const bad = JSON.parse(JSON.stringify(parsed));
    bad.tools.approval.futureTool = 'prompt';
    expect(() => assertNoPromptableSurface(bad)).toThrow(/futureTool/);
  });
});

describe('bridge contract — ask never reaches omp (read-only surface check)', () => {
  it('ukit-bridge.js still converts ask→block and emits no prompt verdict', () => {
    const src = fs.readFileSync(OMP_BRIDGE, 'utf8');
    // The bridge maps structured `ask` to a block (omp has no native ask).
    expect(src).toContain('ask→block');
    expect(src).toContain('ask: true');
    // The bridge must never emit an omp `prompt`/`ask` approval verdict —
    // verdict returns are block/context only.
    expect(src).not.toMatch(/return\s*\{[^}]*\bprompt\s*:/);
  });
});
