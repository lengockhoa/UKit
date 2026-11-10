import { describe, it, expect, beforeAll } from 'vitest';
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

// The live-repo check is read-only and walks the whole checkout (~2.5s on a loaded external
// volume). Five tests used to repeat that walk and timed out at 5000ms under release-gate load;
// they now share one run. Assertions are unchanged.
let liveRepoRun = null;
function liveRepoChecks() {
  liveRepoRun ??= runDocContractChecks({ rootDir: root });
  return liveRepoRun;
}
// Warmed outside any single test's 5000ms budget, so the walk's cost is not charged to the first user.
beforeAll(async () => { await liveRepoChecks(); }, 60_000);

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
    const result = await liveRepoChecks();
    expect(result.summary).toEqual(
      expect.objectContaining({
        errors: expect.any(Number),
        warnings: expect.any(Number),
        passed: expect.any(Number),
        skipped: expect.any(Number),
      }),
    );
    expect(result.checks.map((c) => c.id).sort()).toEqual(
      ['archive-suggestions', 'budgets', 'commands', 'dead-docs', 'links', 'registry', 'render-vars', 'stale-version', 'template_project'].sort(),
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
    const result = await liveRepoChecks();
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

  it('live repo: core.md is under its 172 budget with planner headroom (≤170)', async () => {
    // SPEC FR-009 / TASK-217 — the 210-vs-160 overage was resolved by shrinking;
    // TASK-004's Stall & Wait Reporting block grew the file to 165 lines, so the
    // warning budget moved 160→172 and this floor 158→170 — still ≥2% headroom
    // so routine edits do not immediately re-trip the advisory.
    const content = fs.readFileSync(path.join(root, 'template_project/instructions/core.md'), 'utf8');
    const lines = content.split('\n').length;
    expect(lines).toBeLessThanOrEqual(170);
  });

  it('live repo: every registry budgeted file satisfies max_lines', async () => {
    const result = await liveRepoChecks();
    const budgets = byId(result, 'budgets');
    // check is clean (no error-budget violations) and the advisory detail
    // must not list core.md post-shrink; note budgets.severity stays 'error'
    // by design — 'passed' is the violation signal
    expect(budgets.passed).toBe(true);
    expect(budgets.detail ?? '').not.toMatch(/template_project\/instructions\/core\.md/);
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
    const result = await liveRepoChecks();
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

describe('docContracts — archive-suggestions check (DOC-304 / FR-007..008)', () => {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const NOW = Date.parse('2026-09-19T00:00:00Z');

  function setMtime(rootDir, rel, msEpoch) {
    const d = new Date(msEpoch);
    fs.utimesSync(path.join(rootDir, rel), d, d);
  }

  const STALE_ENTRY = {
    ...BASE_ENTRY,
    id: 'old-doc',
    path: 'docs/OLD.md',
    source_of_truth: 'docs/OLD.md',
    budget: '{ max_lines: 10, enforcement: warning }',
  };

  it('3-signal doc (unreferenced + over-budget + stale) is suggested with named signals', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/OLD.md', Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n'));
    setMtime(dir, 'docs/OLD.md', NOW - 200 * DAY_MS);
    writeRegistry(dir, [STALE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir, now: NOW });
    const check = byId(result, 'archive-suggestions');
    expect(check.severity).toBe('warning');
    expect(check.passed).toBe(true); // advisory only
    expect(check.detail).toMatch(/docs\/OLD\.md/);
    expect(check.detail).toMatch(/unreferenced/);
    expect(check.detail).toMatch(/over-budget/);
    expect(check.detail).toMatch(/stale/);
    expect(result.summary.errors).toBe(0);
  });

  it('doc with only 1 signal (stale only) is NOT suggested', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/A.md', '# A\nSee [one](ONE.md).\n');
    writeFile(dir, 'docs/ONE.md', '# One\n');
    setMtime(dir, 'docs/ONE.md', NOW - 200 * DAY_MS);
    writeRegistry(dir, [
      { ...BASE_ENTRY, id: 'a-doc', path: 'docs/A.md', source_of_truth: 'docs/A.md' },
      BASE_ENTRY, // docs/ONE.md — linked + within budget, stale only
    ]);

    const result = await runDocContractChecks({ rootDir: dir, now: NOW });
    const check = byId(result, 'archive-suggestions');
    expect(check.passed).toBe(true);
    expect(check.detail ?? '').not.toMatch(/ONE\.md/);
  });

  it('injected now boundary: mtime exactly at 180d is not stale, 180d+1s is', async () => {
    const mk = async (mtimeOffsetMs) => {
      const dir = makeTmpDir();
      // over-budget + unreferenced always; staleness is the swing signal
      writeFile(dir, 'docs/OLD.md', Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n'));
      setMtime(dir, 'docs/OLD.md', NOW - 180 * DAY_MS + mtimeOffsetMs);
      writeRegistry(dir, [STALE_ENTRY]);
      return runDocContractChecks({ rootDir: dir, now: NOW });
    };
    const atBoundary = await mk(0); // exactly 180d old → not stale → 2 signals anyway
    const detail = byId(atBoundary, 'archive-suggestions').detail ?? '';
    expect(detail).toMatch(/docs\/OLD\.md/);
    expect(detail).not.toMatch(/stale/);

    const justOver = await mk(-1000); // 180d + 1s → stale → 3 signals
    expect(byId(justOver, 'archive-suggestions').detail).toMatch(/stale/);
  });

  it('now omitted → Date.now() used, run does not throw', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/ONE.md', '# One\n');
    writeRegistry(dir, [BASE_ENTRY]);
    const result = await runDocContractChecks({ rootDir: dir });
    const check = byId(result, 'archive-suggestions');
    expect(check).toBeDefined();
    expect(check.severity).toBe('warning');
  });

  it('archive/derived/runtime/generated classes are never suggested', async () => {
    const dir = makeTmpDir();
    for (const cls of ['archive', 'derived', 'runtime', 'generated']) {
      const rel = `docs/${cls.toUpperCase()}.md`;
      writeFile(dir, rel, Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n'));
      setMtime(dir, rel, NOW - 400 * DAY_MS);
    }
    writeRegistry(dir, [
      ...['archive', 'derived', 'runtime', 'generated'].map((cls) => ({
        ...BASE_ENTRY,
        id: `${cls}-doc`,
        path: `docs/${cls.toUpperCase()}.md`,
        class: cls,
        source_of_truth: `docs/${cls.toUpperCase()}.md`,
        budget: '{ max_lines: 10, enforcement: warning }',
      })),
    ]);

    const result = await runDocContractChecks({ rootDir: dir, now: NOW });
    const check = byId(result, 'archive-suggestions');
    expect(check.passed).toBe(true);
    expect(check.detail ?? '').not.toMatch(/ARCHIVE\.md|DERIVED\.md|RUNTIME\.md|GENERATED\.md/);
  });

  it('>10 candidates ranked by signal count desc, detail truncated with "(+N more)"', async () => {
    const dir = makeTmpDir();
    const entries = [];
    for (let i = 0; i < 12; i++) {
      const rel = `docs/CAND_${String(i).padStart(2, '0')}.md`;
      writeFile(dir, rel, Array.from({ length: 50 }, (_, j) => `line ${j}`).join('\n'));
      // first 3 get a stale mtime (3 signals); rest get 2 signals
      setMtime(dir, rel, i < 3 ? NOW - 300 * DAY_MS : NOW - 10 * DAY_MS);
      entries.push({
        ...BASE_ENTRY,
        id: `cand-${i}`,
        path: rel,
        source_of_truth: rel,
        budget: '{ max_lines: 10, enforcement: warning }',
      });
    }
    writeRegistry(dir, entries);

    const result = await runDocContractChecks({ rootDir: dir, now: NOW });
    const check = byId(result, 'archive-suggestions');
    expect(check.passed).toBe(true);
    expect(check.detail).toMatch(/\(\+2 more\)/);
    // 3-signal docs rank first
    const firstEntry = check.detail.split(';')[0];
    expect(firstEntry).toMatch(/CAND_0[012]\.md/);
    expect(firstEntry).toMatch(/stale/);
    expect(check.detail).not.toMatch(/CAND_11\.md/);
  });
});

describe('docContracts — render-vars isolated-checkout scope (FR-004 / TASK-C97-003)', () => {
  // SPEC FR-004: render-vars enumerates only the CURRENT checkout's rendered
  // surfaces. Exact nested isolated-checkout subtrees `.claude/worktrees/<x>/`
  // and `.worktrees/<x>/` are pruned before descent; ordinary lookalike
  // directories, real active derived artifacts and root CLAUDE.md/AGENTS.md
  // stay enforced. All fixtures are disposable tmp dirs — independent of the
  // live repo worktree layout — and the validator must never modify/delete
  // them (exploration worktrees are never touched to pass validation).

  // Mirrors the real repo registry entry `mirror-claude-dir` (manifests/
  // documentation.yaml): `.claude/` is a derived dir entry.
  const DERIVED_CLAUDE_ENTRY = {
    id: 'mirror-claude-dir',
    path: '.claude/',
    class: 'derived',
    audience: ['agent'],
    owner: 'adapter',
    source_of_truth: '.claude/',
    merge_strategy: 'skip',
    load_policy: 'always',
    validation: ['manual'],
    archive_policy: 'never',
  };
  // Disposable derived ROOT fixture: covers `.worktrees/<task>/` even though
  // the normal current registry never enumerates the repo root as derived.
  const DERIVED_ROOT_ENTRY = {
    id: 'derived-root-fixture',
    path: './',
    class: 'derived',
    audience: ['agent'],
    owner: 'adapter',
    source_of_truth: './',
    merge_strategy: 'skip',
    load_policy: 'always',
    validation: ['manual'],
    archive_policy: 'never',
  };

  const RESOLVED_ROOT = '# CLAUDE\nrendered instructions, fully resolved\n';
  const RESOLVED_AGENTS = '# AGENTS\nrendered agent instructions, fully resolved\n';
  const RESOLVED_ACTIVE = '# ukit active\nukit is up to date\n';

  it('happy: rendered active artifacts in the current checkout stay clean', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/commands/ukit/active.md', RESOLVED_ACTIVE);
    writeFile(dir, '.claude/agents/helper.md', '# helper\nresolved body\n');
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    expect(render.passed).toBe(true);
    expect(render.severity).toBe('error');
    expect(render.detail).toBeUndefined();
  });

  it('regression: nested .claude/worktrees raw literals do not fail the current checkout and fixtures remain unchanged', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/commands/ukit/active.md', RESOLVED_ACTIVE);
    const changeLogRaw = '# Changelog\n{{constructor}} unreleased\n';
    const archiveRaw = '# Archive\n{{token}} placeholder\n';
    writeFile(dir, '.claude/worktrees/agent-X/CHANGELOG.md', changeLogRaw);
    writeFile(dir, '.claude/worktrees/agent-X/docs/ARCHIVE.md', archiveRaw);
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    expect(render.passed).toBe(true);
    expect(render.detail ?? '').not.toMatch(/worktrees\/agent-X/);
    expect(render.detail ?? '').not.toMatch(/CHANGELOG\.md/);
    // Exploration worktrees are never deleted or altered to pass validation.
    expect(fs.readFileSync(path.join(dir, '.claude/worktrees/agent-X/CHANGELOG.md'), 'utf8')).toBe(changeLogRaw);
    expect(fs.readFileSync(path.join(dir, '.claude/worktrees/agent-X/docs/ARCHIVE.md'), 'utf8')).toBe(archiveRaw);
    expect(fs.existsSync(path.join(dir, '.claude/worktrees/agent-X'))).toBe(true);
  });

  it('boundary edge: alternative .worktrees subtree under a derived root fixture is pruned', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    const changeLogRaw = '# Changelog\n{{ukit.version}} stale nested checkout\n';
    const rawDoc = '# raw\n{{raw}} placeholder\n';
    writeFile(dir, '.worktrees/task-X/CHANGELOG.md', changeLogRaw);
    writeFile(dir, '.worktrees/task-X/docs/raw.md', rawDoc);
    writeRegistry(dir, [DERIVED_ROOT_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    expect(render.passed).toBe(true);
    expect(render.detail ?? '').not.toMatch(/\.worktrees/);
    expect(render.detail ?? '').not.toMatch(/raw\.md/);
    // Fixtures remain on disk, byte-identical.
    expect(fs.readFileSync(path.join(dir, '.worktrees/task-X/CHANGELOG.md'), 'utf8')).toBe(changeLogRaw);
    expect(fs.readFileSync(path.join(dir, '.worktrees/task-X/docs/raw.md'), 'utf8')).toBe(rawDoc);
  });

  it('security edge: real active artifact with unresolved variable still fails and is named', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/commands/ukit/active.md', '# active\n{{ukit.version}}\n');
    writeFile(dir, '.claude/worktrees/agent-X/CHANGELOG.md', '# Changelog\n{{constructor}}\n');
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    expect(render.passed).toBe(false);
    expect(render.severity).toBe('error');
    expect(render.detail).toMatch(/\.claude\/commands\/ukit\/active\.md/);
    expect(render.detail).toMatch(/\{\{ukit\.version\}\}/);
    // The nested isolated subtree is pruned even while a real artifact fails.
    expect(render.detail ?? '').not.toMatch(/worktrees\/agent-X/);
  });

  it('scope edge: lookalike ordinary directory still fails and sibling checkout is out of scope', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/worktrees-not-isolated/active.md', '# active\n{{ukit.version}}\n');
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);
    // Disposable sibling repository OUTSIDE the checked root: never traversed,
    // never reported, and never deleted.
    const sibling = fs.mkdtempSync(path.join(os.tmpdir(), 'doccontracts-sibling-'));
    const siblingRaw = '# Changelog\n{{constructor}}\n';
    fs.writeFileSync(path.join(sibling, 'CHANGELOG.md'), siblingRaw);

    try {
      const result = await runDocContractChecks({ rootDir: dir });
      const render = byId(result, 'render-vars');
      expect(render.passed).toBe(false);
      expect(render.detail).toMatch(/worktrees-not-isolated\/active\.md/);
      expect(render.detail.includes(sibling)).toBe(false);
      // No deletion of either the lookalike or the sibling checkout.
      expect(fs.readFileSync(path.join(dir, '.claude/worktrees-not-isolated/active.md'), 'utf8')).toContain('{{ukit.version}}');
      expect(fs.readFileSync(path.join(sibling, 'CHANGELOG.md'), 'utf8')).toBe(siblingRaw);
    } finally {
      fs.rmSync(sibling, { recursive: true, force: true }); // test-owned sibling only
    }
  });

  it('regression: root instructions with unresolved variables still fail', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', '# CLAUDE\n{{ukit.version}} unresolved\n');
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/commands/ukit/active.md', RESOLVED_ACTIVE);
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    expect(render.passed).toBe(false);
    expect(render.detail).toMatch(/CLAUDE\.md/);
    expect(render.detail).toMatch(/\{\{ukit\.version\}\}/);
  });
});

describe('docContracts — templates check (FR-013)', () => {
  it('both _TEMPLATE.md copies declare the 4-field Executor Report header', async () => {
    const result = await liveRepoChecks();
    const templates = byId(result, 'template_project');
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
      'template_project/docs/AI_HANDOFF/tasks/_TEMPLATE.md',
      '<!--\n- EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model>\n-->\n',
    );

    const result = await runDocContractChecks({ rootDir: dir });
    const templates = byId(result, 'template_project');
    expect(templates.passed).toBe(false);
    expect(templates.detail).toMatch(/template_project\/docs\/AI_HANDOFF\/tasks\/_TEMPLATE\.md/);
    expect(templates.detail).toMatch(/EXECUTOR_SUBAGENT/);
  });
});

describe('docContracts — bounded doc walk (FR-004 collectScannableDocs / TASK-C97-018)', () => {
  // SPEC FR-004 (extended): `collectScannableDocs` — the walk behind dead-docs
  // and archive-suggestions — enumerates the CURRENT checkout only. Two costs
  // inflated it past the 5000ms test budget on the live repo: (a) `.claude/`
  // holds preserved exploration worktrees whose own `node_modules` symlink
  // drags the whole installed tree in, and (b) `node_modules/node_modules`
  // self-symlinks into an unbounded cycle. This task prunes isolated-checkout
  // subtrees (`.claude/worktrees/<agent>/`, `.worktrees/<task>/`) before
  // descent and breaks `walkFiles` symlink cycles by realpath, additionally
  // skipping `node_modules` by basename. No timeout is raised; no worktree is
  // removed. Every fixture below is a disposable tmp tree, independent of the
  // live repo's worktree count, so RED/GREEN are deterministic.
  //
  // Scope note (executor, TASK-C97-018): the pre-existing FR-006
  // `deadDocExcluded` already drops ANY dot-segment path before returning, so
  // `.claude/**` and `node_modules/**` can never be observable in
  // `collectScannableDocs` output regardless of the walk. The isolated-checkout
  // / `node_modules` exclusions are therefore observable — and RED — through
  // the `render-vars` walk, the one derived-directory walk whose results are
  // NOT dot-filtered. That observable surface is exercised in test 3.

  // Mirrors the real registry entry `mirror-claude-dir` (manifests/
  // documentation.yaml): `.claude/` is a derived dir entry.
  const DERIVED_CLAUDE_ENTRY = {
    id: 'mirror-claude-dir',
    path: '.claude/',
    class: 'derived',
    audience: ['agent'],
    owner: 'adapter',
    source_of_truth: '.claude/',
    merge_strategy: 'skip',
    load_policy: 'always',
    validation: ['manual'],
    archive_policy: 'never',
  };
  const DOCS_DIR_ENTRY = { ...BASE_ENTRY, path: 'docs/', source_of_truth: 'docs/' };
  const RESOLVED_ROOT = '# CLAUDE\nrendered instructions, fully resolved\n';
  const RESOLVED_AGENTS = '# AGENTS\nrendered agent instructions, fully resolved\n';

  it('1. collectScannableDocs scans docs/ but the .claude dot tree is out of dead-doc scope', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/a.md', '# a\n');
    writeFile(dir, '.claude/real/keep.md', '# keep\n');
    writeFile(dir, '.claude/worktrees/agent1/README.md', '# agent1\n');
    writeFile(dir, '.worktrees/t1/docs/x.md', '# x\n');
    writeFile(dir, '.claude/worktrees-not-isolated/lookalike.md', '# look\n');
    writeFile(dir, '.claude/node_modules/pkg/readme.md', '# nm\n');
    const registry = { entries: [DERIVED_CLAUDE_ENTRY] };

    const docs = await collectScannableDocs(dir, registry);

    expect(docs).toContain('docs/a.md');
    // FR-006 pre-existing scope: dot-segment paths are never dead-doc orphans.
    expect(docs).not.toContain('.claude/real/keep.md');
    expect(docs.some((p) => p.includes('.claude/worktrees/'))).toBe(false);
    expect(docs.some((p) => p.includes('.worktrees/'))).toBe(false);
    expect(docs.some((p) => p.includes('.claude/worktrees-not-isolated/'))).toBe(false);
    expect(docs.some((p) => p.split('/').includes('node_modules'))).toBe(false);
    expect(new Set(docs).size).toBe(docs.length);
  });

  it('2. symlink cycle in a scanned dir terminates and yields each real doc once', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/a.md', '# a\n');
    writeFile(dir, 'docs/keep.md', '# keep\n');
    // `docs/loop -> docs` — a non-dot basename, so the yielded loop paths
    // survive FR-006 and are the observable RED before the realpath fix.
    fs.symlinkSync('.', path.join(dir, 'docs/loop'), 'dir');
    writeRegistry(dir, [DOCS_DIR_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir, now: Date.now() });
    const docs = await collectScannableDocs(dir, { entries: [DOCS_DIR_ENTRY] });

    expect(docs).toContain('docs/a.md');
    expect(docs).toContain('docs/keep.md');
    expect(docs.some((p) => p.includes('/loop/'))).toBe(false);
    expect(new Set(docs).size).toBe(docs.length);
    expect(result.summary.errors).toBe(0);
  });

  it('3. render-vars stays bounded: lookalike dir enforced, worktrees and node_modules excluded', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'CLAUDE.md', RESOLVED_ROOT);
    writeFile(dir, 'AGENTS.md', RESOLVED_AGENTS);
    writeFile(dir, '.claude/worktrees/agent1/CHANGELOG.md', '# Changelog\n{{constructor}} noise\n');
    writeFile(dir, '.claude/worktrees-not-isolated/lookalike.md', '# look\n{{ukit.version}}\n');
    writeFile(dir, '.claude/node_modules/pkg/bad.md', '# bad\n{{ukit.version}}\n');
    writeRegistry(dir, [DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const render = byId(result, 'render-vars');
    const detail = render.detail || '';
    // The lookalike is a REAL artifact and must still be enforced + named.
    expect(render.passed).toBe(false);
    expect(detail).toMatch(/worktrees-not-isolated\/lookalike\.md/);
    expect(detail).not.toMatch(/worktrees\/agent1/);
    expect(detail).not.toMatch(/node_modules/);
  });

  it('4. dangling symlink and unreadable entries do not throw', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/a.md', '# a\n');
    fs.symlinkSync('/nonexistent-c97-018', path.join(dir, 'docs/dead'), 'dir');
    fs.symlinkSync('/nonexistent-c97-018.md', path.join(dir, 'docs/dead.md'), 'file');
    writeRegistry(dir, [DOCS_DIR_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    const docs = await collectScannableDocs(dir, { entries: [DOCS_DIR_ENTRY] });

    expect(docs).toContain('docs/a.md');
    expect(result.summary.errors).toBe(0);
  });

  it('5. runDocContractChecks keeps the nine check ids and a valid fixture is error-free', async () => {
    const dir = makeTmpDir();
    writeFile(dir, 'docs/a.md', '# a\n');
    writeFile(dir, '.claude/real/keep.md', '# keep\n');
    writeFile(dir, '.claude/worktrees/agent1/README.md', '# agent1\n');
    writeFile(dir, '.worktrees/t1/docs/x.md', '# x\n');
    writeFile(dir, '.claude/worktrees-not-isolated/lookalike.md', '# look\n');
    writeFile(dir, '.claude/node_modules/pkg/readme.md', '# nm\n');
    writeRegistry(dir, [DOCS_DIR_ENTRY, DERIVED_CLAUDE_ENTRY]);

    const result = await runDocContractChecks({ rootDir: dir });
    expect(result.checks.map((c) => c.id).sort()).toEqual(
      ['archive-suggestions', 'budgets', 'commands', 'dead-docs', 'links', 'registry', 'render-vars', 'stale-version', 'template_project'].sort(),
    );
    expect(result.summary.errors).toBe(0);
  });
});
