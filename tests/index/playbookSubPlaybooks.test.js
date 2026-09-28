import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C88 TASK-C88-008 (SPEC FR-009/FR-010/FR-011): the cycle's shared
// consolidation — the SUB_PLAYBOOK_WORKGROUP map resolves all eight
// sub-playbook records to their host work-group in BOTH registry twins, the
// eight platform.user.yaml seeds point at real template files, the four
// group-lead files carry `Sub-playbooks:` dispatch lines, and the routing
// table stays byte-identical: no new rows, triggers, discriminators, or
// route targets.

import {
  loadRegistry,
  resolvePlaybookId,
  PLAYBOOK_ROUTING_TABLE,
  SUB_PLAYBOOK_WORKGROUP,
} from '../../src/index/playbookRegistry.js';
import { listPlaybooks } from '../../src/core/userPlaybooks.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { fileExists } from '../helpers.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const REAL_BUILTIN_DIR = path.join(REPO_ROOT, 'template_user', 'playbooks');
const MIRROR_PATH = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'index', 'playbook-registry.mjs');
const USER_MANIFEST = path.join(REPO_ROOT, 'manifests', 'platform.user.yaml');

const EXPECTED_WORKGROUP = {
  hillclimb: 'performance',
  babysit: 'release',
  shipping: 'release',
  orchestrate: 'autonomous-run',
  'autopilot-full': 'release',
  'autopilot-stack': 'release',
  'worktree-cleanup': 'session-pickup',
  'open-pr': 'release',
};

const SUB_PLAYBOOK_IDS = Object.keys(EXPECTED_WORKGROUP);

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-subplaybooks-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('case 1 (happy): registry records + SUB_PLAYBOOK_WORKGROUP map', () => {
  it('all eight files load frontmatterValid with the mapped workGroup — identical in the parity twin', async () => {
    expect(SUB_PLAYBOOK_WORKGROUP).toEqual(EXPECTED_WORKGROUP);
    expect(Object.isFrozen(SUB_PLAYBOOK_WORKGROUP)).toBe(true);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    for (const [id, workGroup] of Object.entries(EXPECTED_WORKGROUP)) {
      const record = records.find((r) => r.playbookId === id);
      expect(record, `missing registry record for ${id}`).toBeTruthy();
      expect(record.frontmatterValid, `${id} frontmatter`).toBe(true);
      expect(record.workGroup, `${id} workGroup`).toBe(workGroup);
      expect(record.source).toBe('builtin');
    }

    // Mirror twin resolves the same workGroups (map exported + same
    // inferWorkGroup arm).
    const mirror = await import(MIRROR_PATH);
    expect(mirror.SUB_PLAYBOOK_WORKGROUP).toEqual(EXPECTED_WORKGROUP);
    const mirrorRecords = await mirror.loadRegistry({ projectRoot, homeDir, builtinDir: REAL_BUILTIN_DIR });
    for (const [id, workGroup] of Object.entries(EXPECTED_WORKGROUP)) {
      const record = mirrorRecords.find((r) => r.playbookId === id);
      expect(record, `mirror missing record for ${id}`).toBeTruthy();
      expect(record.workGroup, `mirror ${id} workGroup`).toBe(workGroup);
    }
  });
});

describe('case 2 (happy): manifest seeds point at real files', () => {
  it('eight user-playbook-* items exist with the standard config/skip/core shape and resolve on disk', async () => {
    const manifest = await loadManifest(USER_MANIFEST);
    for (const id of SUB_PLAYBOOK_IDS) {
      const item = manifest.items.find((entry) => entry.id === `user-playbook-${id}`);
      expect(item, `missing manifest item user-playbook-${id}`).toBeTruthy();
      expect(item.type).toBe('config');
      expect(item.sourceTemplate).toBe(`playbooks/${id}.md`);
      expect(item.targetPath).toBe(`playbooks/${id}.md`);
      expect(item.mergeStrategy).toBe('skip');
      expect(item.requires ?? []).toEqual([]);
      expect(item.variables ?? []).toEqual([]);
      expect(item.enabledByDefault).toBe(true);
      expect(item.packs).toContain('core');

      // buildPlan stats the sourceTemplate — the seed is only installable
      // when the file exists (C86 round-1 failure class).
      expect(await fileExists(path.join(REPO_ROOT, 'template_user', 'playbooks', `${id}.md`))).toBe(true);
    }
  });
});

describe('case 3 (happy): group-lead dispatch lines', () => {
  const GROUP_LEADS = {
    'release.md': ['open-pr', 'babysit', 'shipping', 'autopilot-full', 'autopilot-stack'],
    'performance.md': ['hillclimb'],
    'autonomous-run.md': ['orchestrate'],
    'session-pickup.md': ['worktree-cleanup'],
  };

  it('each group-lead file names its sub-playbooks in a Sub-playbooks: block, ≤800 words', async () => {
    for (const [file, expected] of Object.entries(GROUP_LEADS)) {
      const raw = await fs.readFile(path.join(REAL_BUILTIN_DIR, file), 'utf8');
      // The block runs from the `Sub-playbooks:` line to the next section
      // boundary (blank line or a Reply:/Ask the human:/numbered step).
      const match = raw.match(
        /^Sub-playbooks:[^\n]*(?:\n(?!\s*$|Reply:|Ask the human|\d+\.)[^\n]*)*/m,
      );
      expect(match, `${file} missing Sub-playbooks: block`).toBeTruthy();
      const block = match[0];
      for (const id of expected) {
        expect(block, `${file} dispatch must name ${id}`).toContain(id);
      }
      // Dispatch names the ask-shape, not just the id — the block carries
      // more words than the bare id list.
      const words = block.split(/\s+/).filter(Boolean);
      expect(words.length).toBeGreaterThan(expected.length + 2);
      const total = raw.split(/\s+/).filter(Boolean).length;
      expect(total, `${file} over the ~800-word cap`).toBeLessThanOrEqual(800);
    }
  });
});

describe('case 4 (edge — malformed): sub-playbook missing frontmatter degrades, routing unaffected', () => {
  it('a file without id:/lanes: registers malformed-frontmatter; routing still resolves the same prompt', async () => {
    const userDir = path.join(homeDir, '.ukit', 'playbooks');
    await fs.mkdir(userDir, { recursive: true });
    // Sub-playbook-shaped file with no frontmatter at all.
    await fs.writeFile(path.join(userDir, 'babysit.md'), 'no frontmatter here\njust prose\n', 'utf8');
    await fs.writeFile(path.join(userDir, 'bug-fix.md'),
      `---\nid: bug-fix\nlanes: [find-cause]\n---\nbody\n`, 'utf8');

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir: path.join(tmpDir, 'empty-builtin') });
    const bad = records.find((r) => r.file.endsWith('babysit.md'));
    expect(bad).toBeTruthy();
    expect(bad.frontmatterValid).toBe(false);
    expect(bad.reason).toBe('malformed-frontmatter');
    expect(bad.workGroup).toBeNull();

    const resolution = await resolvePlaybookId({
      promptText: 'fix the Save button',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir: path.join(tmpDir, 'empty-builtin'),
    });
    expect(resolution.playbookId).toBe('bug-fix');
    expect(resolution.workGroup).toBe('bug-fix');
  });
});

describe('case 5 (regression): routing unchanged + builtin count', () => {
  it('15 work-group rows + escape row; fixture prompts unchanged; sub-playbooks never route; 23 builtins', async () => {
    expect(PLAYBOOK_ROUTING_TABLE).toHaveLength(16);

    // Fixture prompts resolve exactly as pre-cycle.
    const ship = await resolvePlaybookId({
      promptText: 'bump the version and publish',
      executionMode: 'review-release',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });
    expect(ship.playbookId).toBe('release');
    expect(ship.workGroup).toBe('release');

    const pipeline = await resolvePlaybookId({
      promptText: 'run the handoff pipeline',
      executionMode: 'shared-edit',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir: REAL_BUILTIN_DIR,
    });
    expect(pipeline.path).toBe('handoff');
    expect(pipeline.workGroup).toBe('handoff-cycle');
    expect(pipeline.playbookId).toBeNull();

    // Sub-playbook asks that don't hit a table row degrade; even prompts that
    // DO route never resolve a sub-playbook id — they are not route targets.
    const routableIds = new Set(PLAYBOOK_ROUTING_TABLE.map((row) => row.playbookId));
    for (const id of SUB_PLAYBOOK_IDS) {
      expect(routableIds.has(id), `${id} must not be a routing-table target`).toBe(false);
    }
    for (const promptText of [
      'open a PR for this work',
      'clean up the stale worktrees',
      'drive PR 12 to merge-ready',
    ]) {
      const resolution = await resolvePlaybookId({
        promptText,
        executionMode: 'review-release',
        escalationTriggers: [],
        projectRoot,
        homeDir,
        builtinDir: REAL_BUILTIN_DIR,
      });
      expect(
        resolution.playbookId === null || routableIds.has(resolution.playbookId),
        `${promptText} resolved a non-table playbookId`,
      ).toBe(true);
      expect(SUB_PLAYBOOK_IDS.includes(resolution.playbookId)).toBe(false);
    }

    // The builtin surface enumerates exactly 23 playbook files (15 + 8).
    const rows = await listPlaybooks({
      projectRoot,
      homeDir,
      builtins: {},
      builtinDir: REAL_BUILTIN_DIR,
    });
    expect(rows).toHaveLength(23);
    for (const id of SUB_PLAYBOOK_IDS) {
      expect(rows.some((row) => row.id === id), `playbook list missing ${id}`).toBe(true);
    }
  });
});
