import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

// C87 TASK-C87-030 (BL-030): release playbook end-to-end + the cycle's shared
// consolidation (FR-004 file, FR-008 manifest seeds, FR-009 lane alignment).
//  - "bump/ship/publish" routes playbookId: release on path direct — never the
//    handoff pipeline — to a real shipped file, no `playbookLoad: missing`;
//  - file contract per PROJECT_IMPORTANT §4 / SPEC FR-004: the ship chain
//    verbatim — version bump + changelog → `yarn test:release-core` →
//    push + tag → GitHub Release → `npm publish --dry-run` → `npm publish` →
//    the three parity probes + `verify-release.mjs --post-publish`; unequal
//    probes → "not shipped" verbatim; publish sits behind the authorization
//    gate (Ask the human = irreversible writes); Reply: + Ask the human
//    lines; ≤~800 words;
//  - manifest seeds: all 5 `user-playbook-*` items (`autonomous-run`,
//    `architecture-decision`, `migration`, `release`, `prototype`) validate
//    and seed through the user-layer install with `mergeStrategy: skip`;
//  - FR-009 lane alignment: routing-table rows 8/10/14 carry the ARCH lanes
//    verbatim (`[map-impact, shared-edit]`, `[shared-edit, map-impact]`,
//    `[shared-edit, map-impact]`) in BOTH the canonical registry and the
//    parity-locked .mjs twin;
//  - confusable pair 8 both directions: "add changelog entry" stays
//    small-feature (feature row's `!s.releaseAsk` holds), "publish it" routes
//    release;
//  - boundary: a `npm publish --dry-run` ask still routes release and the
//    playbook keeps real publish behind explicit authorization;
//  - regressions: the handoff-cycle escape row and feature-implementation
//    stay unstolen ("run the handoff pipeline" → path handoff;
//    "implement the new billing flow" → feature-implementation).

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
  PLAYBOOK_ROUTING_TABLE,
} from '../../src/index/playbookRegistry.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { validateManifest } from '../../src/manifest/validateManifest.js';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const RELEASE_PLAYBOOK = path.join(REAL_BUILTIN_DIR, 'release.md');
const MIRROR_REGISTRY_PATH = path.join(
  REPO_ROOT, 'template_project', '.claude', 'ukit', 'index', 'playbook-registry.mjs',
);
const USER_MANIFEST_PATH = path.join(REPO_ROOT, 'manifests', 'platform.user.yaml');
const TEMPLATE_PROJECT_ROOT = path.join(REPO_ROOT, 'template_project');
const FULL_MANIFEST_PATH = path.join(REPO_ROOT, 'manifests', 'platform.full.yaml');

const NEW_SEED_IDS = [
  'user-playbook-autonomous-run',
  'user-playbook-architecture-decision',
  'user-playbook-migration',
  'user-playbook-release',
  'user-playbook-prototype',
];
const NEW_SEED_FILES = [
  'autonomous-run.md',
  'architecture-decision.md',
  'migration.md',
  'release.md',
  'prototype.md',
];

let tmpDir;
let homeDir;
let projectRoot;

function route(promptText, executionMode = 'local-fix') {
  return resolvePlaybookRoute({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir: REAL_BUILTIN_DIR,
  });
}

function resolve(promptText, { executionMode = 'local-fix', builtinDir = REAL_BUILTIN_DIR } = {}) {
  return resolvePlaybookId({
    promptText,
    executionMode,
    escalationTriggers: [],
    projectRoot,
    homeDir,
    builtinDir,
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-release-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(homeDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('case 1 (happy): release fixtures route release end-to-end', () => {
  for (const promptText of [
    'bump the version and publish',
    'cut a release',
    'ship it',
  ]) {
    it(`"${promptText}" → playbookId release, path direct, file resolves`, async () => {
      const result = await route(promptText);
      expect(result.playbookId).toBe('release');
      expect(result.workGroup).toBe('release');
      expect(result.path).toBe('direct');
      expect(result.path).not.toBe('handoff');
      expect(result.playbookLoad).toBeNull();

      const resolution = await resolve(promptText);
      expect(resolution.playbookId).toBe('release');
      expect(resolution.file).toBe(RELEASE_PLAYBOOK);
      expect(resolution.lane).toBe('review-release');
      await expect(fs.access(resolution.file)).resolves.toBeUndefined();
    });
  }
});

describe('case 2 (happy): playbook file contract', () => {
  it('release.md ships the §4 ship chain verbatim with frontmatter + finish predicate', async () => {
    const raw = await fs.readFile(RELEASE_PLAYBOOK, 'utf8');

    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: release');
    expect(raw).toContain('lanes: [review-release]');

    // The mandatory ship chain (PROJECT_IMPORTANT §4): every step named
    // verbatim, in the published order.
    const flat = raw.replace(/\s+/g, ' ');
    const chain = [
      'yarn test:release-core',
      'git push --tags',
      'Create the GitHub Release',
      'npm publish --dry-run',
      'npm view @ngockhoale/ukit version',
      'gh release list',
      'git tag',
      'verify-release.mjs --post-publish',
      'not shipped',
    ];
    let cursor = -1;
    for (const step of chain) {
      // indexOf from the prior cursor: 'git tag' and 'npm publish' are
      // substrings that also appear earlier in the file.
      const idx = flat.indexOf(step, Math.max(cursor, 0));
      expect(idx, `ship-chain step "${step}" missing`).toBeGreaterThanOrEqual(0);
      expect(idx, `ship-chain step "${step}" out of order`).toBeGreaterThan(cursor);
      cursor = idx;
    }
    // The real publish step is named after the dry-run, in the same cycle.
    expect(flat).toMatch(/npm publish --dry-run\S*? first, then `?npm publish/);

    // Ordered steps exist as a numbered sequence.
    const stepLines = raw.split('\n').filter((line) => /^\d+\.\s/.test(line));
    expect(stepLines.length).toBeGreaterThanOrEqual(5);

    // Reply + authorization-gate contract.
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    expect(raw).toMatch(/irreversible writes/);
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('registers as playbookId release through loadRegistry with ARCH row-15 lanes', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: REAL_BUILTIN_DIR,
    });
    const record = records.find((r) => r.playbookId === 'release');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['review-release']);
    expect(record.workGroup).toBe('release');
    expect(record.source).toBe('builtin');
  });
});

describe('case 3 (happy): manifest seeds install the five new playbooks', () => {
  it('platform.user.yaml carries all 5 user-playbook-* items, skip + core shape', async () => {
    const manifest = await loadManifest(USER_MANIFEST_PATH);
    expect(validateManifest(manifest).errors).toEqual([]);
    for (const id of NEW_SEED_IDS) {
      const item = manifest.items.find((entry) => entry.id === id);
      const name = id.replace('user-playbook-', '');
      expect(item, `missing item ${id}`).toBeTruthy();
      expect(item.type).toBe('config');
      expect(item.sourceTemplate).toBe(`playbooks/${name}.md`);
      expect(item.targetPath).toBe(`playbooks/${name}.md`);
      expect(item.mergeStrategy).toBe('skip');
      expect(item.enabledByDefault).toBe(true);
      expect(item.packs).toContain('core');
      // buildPlan stats sourceTemplate — a selected item with a missing
      // template throws, so assert the file exists here.
      await expect(
        fs.access(path.join(REPO_ROOT, 'template_user', `playbooks/${name}.md`)),
        `missing sourceTemplate playbooks/${name}.md`,
      ).resolves.toBeUndefined();
    }
  });

  it('user-layer install seeds all five new playbooks to ~/.ukit/playbooks', { timeout: 60_000 }, async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: {
        projectRoot,
        templatesRoot: TEMPLATE_PROJECT_ROOT,
        manifestPath: FULL_MANIFEST_PATH,
        userManifestPath: USER_MANIFEST_PATH,
        installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
        backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
      },
      dryRun: false,
      homeDir,
    });

    expect(result.userLayer.error).toBeNull();
    for (const seeded of NEW_SEED_FILES) {
      expect(
        await fileExists(path.join(homeDir, '.ukit', 'playbooks', seeded)),
        `missing seeded playbook ${seeded}`,
      ).toBe(true);
    }
  });
});

describe('case 4 (happy): FR-009 lane alignment — ARCH rows 8/10/14 verbatim in both twins', () => {
  const EXPECTED_LANES = {
    'architecture-decision': ['map-impact', 'shared-edit'],
    migration: ['shared-edit', 'map-impact'],
    'autonomous-run': ['shared-edit', 'map-impact'],
  };

  it('canonical registry rows carry the ARCH lanes verbatim', () => {
    for (const [playbookId, lanes] of Object.entries(EXPECTED_LANES)) {
      const row = PLAYBOOK_ROUTING_TABLE.find((entry) => entry.playbookId === playbookId);
      expect(row, `missing row ${playbookId}`).toBeTruthy();
      expect(row.lanes, `row ${playbookId} lanes`).toEqual(lanes);
    }
  });

  it('the parity-locked .mjs twin carries identical lanes', async () => {
    const mirror = await import(pathToFileURL(MIRROR_REGISTRY_PATH).href);
    for (const [playbookId, lanes] of Object.entries(EXPECTED_LANES)) {
      const row = mirror.PLAYBOOK_ROUTING_TABLE.find((entry) => entry.playbookId === playbookId);
      expect(row, `missing mirror row ${playbookId}`).toBeTruthy();
      expect(row.lanes, `mirror row ${playbookId} lanes`).toEqual(lanes);
    }
  });
});

describe('case 5 (edge — confusable pair 8): changelog vs publish', () => {
  it('"add changelog entry" stays small-feature; "publish it" routes release', async () => {
    const changelog = await route('add changelog entry');
    expect(changelog.playbookId).toBe('small-feature');
    expect(changelog.workGroup).toBe('small-feature');
    expect(changelog.path).toBe('direct');

    const publish = await route('publish it');
    expect(publish.playbookId).toBe('release');
    expect(publish.path).toBe('direct');
  });
});

describe('case 6 (edge — boundary): dry-run ask routes release but publish stays gated', () => {
  it('"run npm publish --dry-run" routes release; the file keeps publish behind authorization', async () => {
    const dryRun = await route('run npm publish --dry-run before we ship');
    expect(dryRun.playbookId).toBe('release');
    expect(dryRun.path).toBe('direct');

    // The file asserts the gate: publish is an irreversible write that stays
    // behind the Ask-the-human authorization line — never auto-published.
    const raw = await fs.readFile(RELEASE_PLAYBOOK, 'utf8');
    const flat = raw.replace(/\s+/g, ' ');
    expect(flat).toContain('npm publish --dry-run');
    expect(flat).toMatch(/Ask the human only for: irreversible writes/i);
    expect(flat).not.toMatch(/publish automatically|auto-?publish/i);
  });
});

describe('case 7 (regression): handoff-cycle escape row unstolen', () => {
  for (const promptText of ['run the handoff pipeline', 'execute the plan']) {
    it(`"${promptText}" → path handoff, playbookId null`, async () => {
      const result = await route(promptText);
      expect(result.path).toBe('handoff');
      expect(result.playbookId).toBeNull();
      expect(result.workGroup).toBe('handoff-cycle');
    });
  }
});

describe('case 8 (regression): feature-implementation confusable unstolen', () => {
  it('"implement the new billing flow" still routes feature-implementation (!s.releaseAsk holds)', async () => {
    const result = await route('implement the new billing flow');
    expect(result.playbookId).toBe('feature-implementation');
    expect(result.path).toBe('direct');
  });
});
