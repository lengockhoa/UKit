import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  runDocContractChecks,
  collectScannableDocs,
  computeInboundLinkIndex,
} from '../../src/core/docContracts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// SPEC FR-005 / DOC-203 — the doc contract validator. It is the single
// machine-checkable surface for rules that used to live only as prose or as
// scattered consistency tests; TASK-210 wires this into `ukit doctor --docs`.
// Contract: never throws — bad input becomes failed/skipped checks.

function makeTmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'doccontracts-'));
}

function writeFile(rootDir, rel, content) {
  const p = path.join(rootDir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

const BASE_ENTRY = {
  id: 'entry-one',
  path: 'docs/ONE.md',
  class: 'canonical',
  audience: ['agent'],
  owner: 'product',
  source_of_truth: 'docs/ONE.md',
  merge_strategy: 'none',
  load_policy: 'on-demand',
  validation: ['manual'],
  archive_policy: 'never',
};

function writeRegistry(rootDir, entries, extra = '') {
  const yaml =
    'version: 1\ngenerated: false\ndescription: fixture registry\nentries:\n' +
    entries
      .map((e) => {
        const lines = Object.entries(e).map(([k, v]) => {
          if (Array.isArray(v)) return `    ${k}: [${v.join(', ')}]`;
          return `    ${k}: ${v}`;
        });
        return `  - ${lines[0].trim()}\n${lines.slice(1).join('\n')}`;
      })
      .join('\n');
  writeFile(rootDir, 'manifests/documentation.yaml', yaml + extra);
}

const byId = (result, id) => result.checks.find((c) => c.id === id);

describe('docContracts — report contract (SPEC §8)', () => {
  it('returns { checks, summary } with the seven v1 rule ids', async () => {
    const result = await runDocContractChecks({ rootDir: root });
    expect(result.summary).toEqual(
      expect.objectContaining({
        errors: expect.any(Number),
        warnings: expect.any(Number),
        passed: expect.any(Number),
        skipped: expect.any(Number),
      }),
    );
    expect(result.checks.map((c) => c.id).sort()).toEqual(
      ['budgets', 'commands', 'dead-docs', 'links', 'registry', 'render-vars', 'stale-version', 'templates'].sort(),
    );
    for (const c of result.checks) {
      expect(['error', 'warning']).toContain(c.severity);
      expect(typeof c.passed).toBe('boolean');
      expect(typeof c.label).toBe('string');
    }
  });

  it('never throws on a nonsense rootDir', async () => {
    const result = await runDocContractChecks({ rootDir: '/definitely/not/a/real/path' });
    expect(result.summary.errors).toBe(0);
    expect(result.summary.skipped).toBeGreaterThan(0);
  });
});

describe('docContracts — happy path on the real repo', () => {
  it('runDocContractChecks({rootDir: repo}) reports zero errors', async () => {
    const result = await runDocContractChecks({ rootDir: root });
    const failed = result.checks.filter((c) => !c.passed && !c.skipped);
    expect(
      failed.map((c) => `${c.id}: ${c.detail || ''}`),
      'failed checks',
    ).toEqual([]);
    expect(result.summary.errors).toBe(0);
  });
});

describe('docContracts — links check', () => {
  it('flags a relative md link to a missing file with file:line detail', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\nSee [nope](NOPE.md) and [ok](TWO.md).\n');
    writeFile(dir, 'docs/TWO.md', '# Two\n');
    writeRegistry(dir, [BASE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const links = byId(result, 'links');
    expect(links.passed).toBe(false);
    expect(links.severity).toBe('error');
    expect(links.detail).toMatch(/docs\/ONE\.md:2/);
    expect(links.detail).toMatch(/NOPE\.md/);
  });
});

describe('docContracts — missing manifest', () => {
  it('registry and budgets checks report skipped, run does not throw', async () => {
    const dir = makeTmpDir();
    const result = await runDocContractChecks({ rootDir: dir });
    for (const id of ['registry', 'budgets']) {
      const check = byId(result, id);
      expect(check.passed).toBe(false);
      expect(check.skipped).toBe(true);
      expect(check.detail).toMatch(/documentation\.yaml/);
    }
    expect(result.summary.errors).toBe(0);
    expect(result.summary.skipped).toBeGreaterThanOrEqual(2);
  });
});

describe('docContracts — budgets check', () => {
  it('error-budget file over max_lines fails with severity error', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
    writeRegistry(dir, [
      { ...BASE_ENTRY, budget: '{ max_lines: 10, enforcement: error }' },
    ]);

    const result = await runDocContractChecks({ rootDir: dir });
    const budgets = byId(result, 'budgets');
    expect(budgets.passed).toBe(false);
    expect(budgets.severity).toBe('error');
    expect(budgets.detail).toMatch(/docs\/ONE\.md/);
    expect(budgets.detail).toMatch(/10/);
  });

  it('warning-budget file over max_lines stays advisory (warning severity, no error)', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n'));
    writeRegistry(dir, [
      { ...BASE_ENTRY, budget: '{ max_lines: 10, enforcement: warning }' },
    ]);

    const result = await runDocContractChecks({ rootDir: dir });
    const budgets = byId(result, 'budgets');
    // advisory: violation is reported in detail but does not fail the check
    expect(budgets.passed).toBe(true);
    expect(budgets.severity).toBe('warning');
    expect(budgets.detail).toMatch(/docs\/ONE\.md/);
    expect(result.summary.errors).toBe(0);
  });

  it('live repo: core.md is under its 160 budget with planner headroom (≤158)', async () => {
    // SPEC FR-009 / TASK-217 — the 210-vs-160 overage is resolved by shrinking;
    // 158 gives ≥1% headroom under the warning budget so routine edits do not
    // immediately re-trip the advisory.
    const content = fs.readFileSync(path.join(root, 'templates/instructions/core.md'), 'utf8');
    const lines = content.split('\n').length;
    expect(lines).toBeLessThanOrEqual(158);
  });

  it('live repo: every registry budgeted file satisfies max_lines', async () => {
    const result = await runDocContractChecks({ rootDir: root });
    const budgets = byId(result, 'budgets');
    // check is clean (no error-budget violations) and the advisory detail
    // must not list core.md post-shrink; note budgets.severity stays 'error'
    // by design — 'passed' is the violation signal
    expect(budgets.passed).toBe(true);
    expect(budgets.detail ?? '').not.toMatch(/templates\/instructions\/core\.md/);
  });
});

describe('docContracts — dead-docs check (DOC-303 / FR-005..006)', () => {
  it('registered + inbound-linked docs pass; unregistered unlinked doc is flagged', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/A.md', '# A\nSee [b](B.md).\n');
    writeFile(dir, 'docs/B.md', '# B\n');
    writeFile(dir, 'docs/ORPHAN.md', '# Orphan\n');
    writeRegistry(dir, [{ ...BASE_ENTRY, path: 'docs/A.md', source_of_truth: 'docs/A.md' }]);

    const result = await runDocContractChecks({ rootDir: dir });
    const dead = byId(result, 'dead-docs');
    expect(dead.severity).toBe('warning');
    expect(dead.passed).toBe(true); // advisory only — findings live in detail
    expect(dead.detail).toMatch(/docs\/ORPHAN\.md/);
    expect(dead.detail).not.toMatch(/docs\/B\.md/);
    expect(dead.detail).not.toMatch(/docs\/A\.md/);
    expect(result.summary.errors).toBe(0);
  });

  it('empty scope (registry + one registered file only) passes clean', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\n');
    writeRegistry(dir, [BASE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const dead = byId(result, 'dead-docs');
    expect(dead.passed).toBe(true);
    expect(dead.skipped).toBeUndefined();
    expect(dead.detail ?? '').not.toMatch(/ONE\.md/);
  });

  it('dir-type entry coverage and source_of_truth targets are never flagged', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\n');
    writeFile(dir, 'docs/x/INNER.md', '# Inner — covered by dir entry, no inbound links\n');
    writeFile(dir, 'docs/SOT.md', '# Truth — unlinked but is a source_of_truth target\n');
    writeRegistry(dir, [
      BASE_ENTRY,
      {
        id: 'dir-entry',
        path: 'docs/x/',
        class: 'canonical',
        audience: ['agent'],
        owner: 'product',
        source_of_truth: 'docs/SOT.md',
        merge_strategy: 'none',
        load_policy: 'on-demand',
        validation: ['manual'],
        archive_policy: 'never',
      },
    ]);

    const result = await runDocContractChecks({ rootDir: dir });
    const dead = byId(result, 'dead-docs');
    expect(dead.passed).toBe(true);
    expect(dead.detail ?? '').not.toMatch(/INNER\.md/);
    expect(dead.detail ?? '').not.toMatch(/SOT\.md/);
  });

  it('exclusions honored: CHANGELOG.md, README.md, archive/ docs never flagged', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\n');
    writeFile(dir, 'CHANGELOG.md', '# Changelog\n');
    writeFile(dir, 'README.md', '# Readme\n');
    writeFile(dir, 'docs/AI_HANDOFF/archive/cycle-1/X.md', '# Archived\n');
    writeRegistry(dir, [BASE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const dead = byId(result, 'dead-docs');
    expect(dead.passed).toBe(true);
    const detail = dead.detail ?? '';
    expect(detail).not.toMatch(/CHANGELOG\.md/);
    expect(detail).not.toMatch(/README\.md/);
    expect(detail).not.toMatch(/cycle-1\/X\.md/);
  });

  it('>10 dead docs truncate detail with "(+N more)"', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\n');
    for (let i = 0; i < 12; i++) {
      writeFile(dir, `docs/ORPHAN_${String(i).padStart(2, '0')}.md`, `# Orphan ${i}\n`);
    }
    writeRegistry(dir, [BASE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const dead = byId(result, 'dead-docs');
    expect(dead.passed).toBe(true);
    expect(dead.detail).toMatch(/\(\+2 more\)/);
    expect(dead.detail).toMatch(/docs\/ORPHAN_00\.md/);
    expect(dead.detail).not.toMatch(/ORPHAN_11\.md/);
  });

  it('live repo: dead-docs reports no orphan under docs/ or root *.md', async () => {
    const result = await runDocContractChecks({ rootDir: root });
    const dead = byId(result, 'dead-docs');
    expect(dead.passed).toBe(true);
    expect(dead.detail ?? '', 'live repo orphans').not.toMatch(/\.md/);
  });

  it('exported helpers: collectScannableDocs + computeInboundLinkIndex', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/A.md', '# A\nSee [b](B.md).\n');
    writeFile(dir, 'docs/B.md', '# B\n');
    writeFile(dir, 'docs/ORPHAN.md', '# Orphan\n');
    writeRegistry(dir, [{ ...BASE_ENTRY, path: 'docs/A.md', source_of_truth: 'docs/A.md' }]);
    const registry = (await import('yaml')).parse(
      fs.readFileSync(path.join(dir, 'manifests/documentation.yaml'), 'utf8'),
    );

    const docs = await collectScannableDocs(dir, registry);
    expect(docs).toEqual(expect.arrayContaining(['docs/A.md', 'docs/B.md', 'docs/ORPHAN.md']));

    const index = await computeInboundLinkIndex(dir, docs);
    expect(index instanceof Map).toBe(true);
    expect([...(index.get('docs/B.md') || [])]).toContain('docs/A.md');
    expect(index.get('docs/ORPHAN.md')?.size ?? 0).toBe(0);
  });
});

describe('docContracts — templates check (FR-013)', () => {
  it('both _TEMPLATE.md copies declare the 4-field Executor Report header', async () => {
    const result = await runDocContractChecks({ rootDir: root });
    const templates = byId(result, 'templates');
    expect(templates.passed, templates.detail).toBe(true);
  });

  it('flags a copy missing a required header field', async () => {
    const dir = makeTmpDir();
    writeRegistry(dir, [BASE_ENTRY]);
    writeFile(dir, 'docs/ONE.md', '# One\n');
    writeFile(
      dir,
      'docs/AI_HANDOFF/tasks/_TEMPLATE.md',
      '<!--\n- EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>\n-->\n',
    );
    writeFile(
      dir,
      'templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md',
      '<!--\n- EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model>\n-->\n',
    );

    const result = await runDocContractChecks({ rootDir: dir });
    const templates = byId(result, 'templates');
    expect(templates.passed).toBe(false);
    expect(templates.detail).toMatch(/templates\/docs\/AI_HANDOFF\/tasks\/_TEMPLATE\.md/);
    expect(templates.detail).toMatch(/EXECUTOR_SUBAGENT/);
  });
});
