import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative } from 'node:path';
import os from 'node:os';

// TASK-001 / cycle 38 — post-C37 residual inventory: every case-insensitive
// `opencode` hit under src/, template_project/, scripts/, tests/, docs/ (minus
// node_modules/.git/AI_HANDOFF archive) must land in the explicit keeper
// allowlist below. Anything else is a residual the C37 sweep missed and the
// test fails with the offending path(s). TASK-007 may reuse KEEPER_ALLOWLIST
// as its boundary-marking contract; `unresolved` count contract = 0.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

const SCAN_DIRS = ['src', 'template_project', 'scripts', 'tests', 'docs'];
const SKIP_DIRS = new Set(['node_modules', '.git']);
const SKIP_PREFIXES = [
  // historical + pipeline docs — explicitly keeper-class, never residuals
  'docs/AI_HANDOFF/archive/',
];

// Every live opencode hit is one of: the steer helper + its consumers, legacy
// normalization, uninstall/gitignore cleanup, tests that pin the removed
// surface, and dated docs/history. Residual = a hit NOT in this list.
const KEEPER_ALLOWLIST = new Set([
  // steer helper + consumers (SPEC FR-004..FR-007 — leftover opencode.json
  // is a user file: detect + steer, never wire)
  'src/core/opencodeSteer.js',
  'src/core/status.js',
  'src/core/projectImportant.js',
  'src/core/runInstallPipeline.js',
  // FR-006 — permission report reuses findOpencodeArtifacts/opencodeSteerMessage
  // to surface the legacy opencode.json artifact without reloading an adapter.
  'src/core/permissionDoctor.js',
  'src/cli/commands/doctor.js',
  // legacy value normalization (stale config 'opencode' entries warn + strip)
  'src/core/runtimeConfig.js',
  'src/cli/adapters.js',
  // cleanup surfaces — uninstall removes a leftover opencode.json; the
  // gitignore entry prevents a user artifact from being committed
  'src/core/uninstall.js',
  'src/core/ensureGitignore.js',
  'template_project/.gitignore',
  '.gitignore',
  // tests pinning the removal contract + steer behaviour
  'tests/manifest/c37OpencodeRemoval.test.js',
  'tests/manifest/c38OpencodeResidual.test.js',
  'tests/manifest/selectItems.test.js',
  'tests/core/opencodeSteer.test.js',
  'tests/core/uninstall.test.js',
  'tests/core/ensureGitignore.test.js',
  'tests/core/runtimeConfig.test.js',
  'tests/cli/adapters.test.js',
  'tests/cli/doctorCommand.test.js',
  'tests/cli/index.test.js',
  'tests/cli/install-prune.test.js',
  'tests/cli/statusCommand.test.js',
  'tests/integration/installPipeline.test.js',
  // installPipeline split by behaviour (5.1.2) — same opencode.json non-write pins
  'tests/integration/installPipeline.main1.test.js',
  'tests/integration/installPipeline.main3.test.js',
  'tests/integration/installPipeline.main6.test.js',
  'tests/integration/installPipeline.omp.test.js',
  'tests/integration/packageArtifact.test.js',
  'tests/integration/packageArtifactProject.test.js',
  'tests/consistency/contextDocsParity.test.js',
  'tests/consistency/c33FreezeAudit.test.js',
  // C53 audit suite — 'opencode' appears only as an unknown-adapter fixture
  // string in the --adapter fallback test (tests/audit/cli.test.js)
  'tests/audit/cli.test.js',
  // b37 caller/ownership inventory lane — 'opencode' appears only as a planted
  // legacy-artifact fixture string in installed-state verification
  'tests/trace/b37/lane4-inventory-v511-a.test.js',
]);

// dated docs/history are keeper-class by directory, not by filename — a
// growing list of named docs would churn this allowlist on every worklog
// entry. Live-code dirs (src/template_project/scripts) get no such prefix: a hit
// there is always a residual unless individually allowlisted above.
const KEEPER_DOC_PREFIXES = [
  'docs/',
];

const walk = (dir, files = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, files);
    else if (entry.isFile()) files.push(full);
  }
  return files;
};

const inventoryOpencodeHits = (rootDir) => {
  const hits = [];
  let files;
  try {
    files = walk(rootDir);
  } catch {
    return hits; // missing dir → zero hits, no crash
  }
  for (const file of files) {
    let content;
    try {
      const stat = statSync(file);
      if (stat.size > 2 * 1024 * 1024) continue; // skip huge blobs
      content = readFileSync(file, 'utf8');
    } catch {
      continue; // unreadable/binary → not an opencode source ref
    }
    if (/opencode/i.test(content)) hits.push(file);
  }
  return hits;
};

const classifyHits = (hits, rootDir = repoRoot) => {
  const unresolved = [];
  const keepers = [];
  for (const file of hits) {
    const rel = relative(rootDir, file).split('\\').join('/');
    if (SKIP_PREFIXES.some((p) => rel.startsWith(p))) continue; // excluded scope
    if (KEEPER_ALLOWLIST.has(rel) || KEEPER_DOC_PREFIXES.some((p) => rel.startsWith(p))) {
      keepers.push(rel);
    } else {
      unresolved.push(rel);
    }
  }
  return { keepers, unresolved };
};

describe('C38 opencode residual inventory', () => {
  it('inventory classifies every live opencode hit', () => {
    const hits = SCAN_DIRS.flatMap((dir) =>
      inventoryOpencodeHits(resolve(repoRoot, dir)),
    );
    const { keepers, unresolved } = classifyHits(hits);
    // every hit lands in the allowlist — zero unclassified
    expect(unresolved, `unclassified opencode residual(s): ${unresolved.join(', ')}`).toEqual([]);
    expect(keepers.length).toBeGreaterThan(0);
  });

  it('zero-hit inventory still passes', async () => {
    const tmp = await fs.mkdtemp(join(os.tmpdir(), 'ukit-c38-empty-'));
    await fs.writeFile(join(tmp, 'clean.js'), 'export const x = 1;\n');
    const hits = inventoryOpencodeHits(tmp);
    const { keepers, unresolved } = classifyHits(hits, tmp);
    expect(hits).toEqual([]);
    expect(keepers).toEqual([]);
    expect(unresolved).toEqual([]);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('seeded residual outside allowlist fails classification', async () => {
    const tmp = await fs.mkdtemp(join(os.tmpdir(), 'ukit-c38-seeded-'));
    const seeded = join(tmp, 'residual.js');
    await fs.writeFile(seeded, '// leftover opencode reference\n');
    const { unresolved } = classifyHits(inventoryOpencodeHits(tmp), tmp);
    expect(unresolved).toEqual(['residual.js']);
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('known keeper surfaces still present', () => {
    const required = [
      'src/core/opencodeSteer.js',
      'src/core/status.js',
      'src/cli/commands/doctor.js',
      'src/core/runInstallPipeline.js',
      'src/core/uninstall.js',
      'src/core/ensureGitignore.js',
      'template_project/.gitignore',
      'tests/manifest/c37OpencodeRemoval.test.js',
    ];
    for (const rel of required) {
      expect(statSync(resolve(repoRoot, rel)).isFile(), `${rel} missing`).toBe(true);
    }
    // steer helper is actually referenced by its consumers
    const steerConsumers = [
      'src/core/status.js',
      'src/cli/commands/doctor.js',
      'src/core/runInstallPipeline.js',
      'src/core/projectImportant.js',
    ];
    for (const rel of steerConsumers) {
      expect(readFileSync(resolve(repoRoot, rel), 'utf8')).toContain('opencodeSteer');
    }
  });
});
