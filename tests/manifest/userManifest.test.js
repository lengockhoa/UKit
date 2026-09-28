import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import YAML from 'yaml';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { validateManifest } from '../../src/manifest/validateManifest.js';
import { WORKFLOW_POLICIES } from '../../src/index/taskRouting.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const userManifestPath = resolve(repoRoot, 'manifests/platform.user.yaml');
const userTemplatesRoot = resolve(repoRoot, 'template_user');

const EXPECTED_ITEMS = [
  { id: 'user-readme', sourceTemplate: 'README.md', targetPath: 'README.md' },
  { id: 'user-config', sourceTemplate: 'storage/config.json', targetPath: 'storage/config.json' },
  { id: 'user-playbook-bugfix', sourceTemplate: 'playbooks/bug-fix.md', targetPath: 'playbooks/bug-fix.md' },
  { id: 'user-gateway-decision', sourceTemplate: 'storage/gatewayDecision.json', targetPath: 'storage/gatewayDecision.json' },
  {
    id: 'user-playbook-feature-implementation',
    sourceTemplate: 'playbooks/feature-implementation.md',
    targetPath: 'playbooks/feature-implementation.md',
  },
  {
    id: 'user-playbook-investigation',
    sourceTemplate: 'playbooks/investigation.md',
    targetPath: 'playbooks/investigation.md',
  },
  {
    id: 'user-playbook-small-feature',
    sourceTemplate: 'playbooks/small-feature.md',
    targetPath: 'playbooks/small-feature.md',
  },
  {
    id: 'user-playbook-refactor',
    sourceTemplate: 'playbooks/refactor.md',
    targetPath: 'playbooks/refactor.md',
  },
  {
    id: 'user-playbook-runtime-forensics',
    sourceTemplate: 'playbooks/runtime-forensics.md',
    targetPath: 'playbooks/runtime-forensics.md',
  },
  {
    id: 'user-playbook-session-pickup',
    sourceTemplate: 'playbooks/session-pickup.md',
    targetPath: 'playbooks/session-pickup.md',
  },
  {
    id: 'user-playbook-verification',
    sourceTemplate: 'playbooks/verification.md',
    targetPath: 'playbooks/verification.md',
  },
  {
    id: 'user-playbook-skill-evaluation',
    sourceTemplate: 'playbooks/skill-evaluation.md',
    targetPath: 'playbooks/skill-evaluation.md',
  },
  {
    id: 'user-playbook-performance',
    sourceTemplate: 'playbooks/performance.md',
    targetPath: 'playbooks/performance.md',
  },
  {
    id: 'user-playbook-verification-map',
    sourceTemplate: 'playbooks/verification-map.json',
    targetPath: 'playbooks/verification-map.json',
  },
  {
    id: 'user-playbook-autonomous-run',
    sourceTemplate: 'playbooks/autonomous-run.md',
    targetPath: 'playbooks/autonomous-run.md',
  },
  {
    id: 'user-playbook-architecture-decision',
    sourceTemplate: 'playbooks/architecture-decision.md',
    targetPath: 'playbooks/architecture-decision.md',
  },
  {
    id: 'user-playbook-migration',
    sourceTemplate: 'playbooks/migration.md',
    targetPath: 'playbooks/migration.md',
  },
  {
    id: 'user-playbook-release',
    sourceTemplate: 'playbooks/release.md',
    targetPath: 'playbooks/release.md',
  },
  {
    id: 'user-playbook-prototype',
    sourceTemplate: 'playbooks/prototype.md',
    targetPath: 'playbooks/prototype.md',
  },
  {
    id: 'user-playbook-hillclimb',
    sourceTemplate: 'playbooks/hillclimb.md',
    targetPath: 'playbooks/hillclimb.md',
  },
  {
    id: 'user-playbook-babysit',
    sourceTemplate: 'playbooks/babysit.md',
    targetPath: 'playbooks/babysit.md',
  },
  {
    id: 'user-playbook-shipping',
    sourceTemplate: 'playbooks/shipping.md',
    targetPath: 'playbooks/shipping.md',
  },
  {
    id: 'user-playbook-orchestrate',
    sourceTemplate: 'playbooks/orchestrate.md',
    targetPath: 'playbooks/orchestrate.md',
  },
  {
    id: 'user-playbook-autopilot-full',
    sourceTemplate: 'playbooks/autopilot-full.md',
    targetPath: 'playbooks/autopilot-full.md',
  },
  {
    id: 'user-playbook-autopilot-stack',
    sourceTemplate: 'playbooks/autopilot-stack.md',
    targetPath: 'playbooks/autopilot-stack.md',
  },
  {
    id: 'user-playbook-worktree-cleanup',
    sourceTemplate: 'playbooks/worktree-cleanup.md',
    targetPath: 'playbooks/worktree-cleanup.md',
  },
  {
    id: 'user-playbook-open-pr',
    sourceTemplate: 'playbooks/open-pr.md',
    targetPath: 'playbooks/open-pr.md',
  },
];
async function readPlaybookSeed(id) {
  const raw = await fs.readFile(resolve(userTemplatesRoot, `playbooks/${id}.md`), 'utf8');
  const match = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  expect(match, `${id}.md must start with frontmatter`).toBeTruthy();
  const frontmatter = YAML.parse(match[1]);
  // Seed files end with a trailing newline; the policy body does not.
  const body = match[2].endsWith('\n') ? match[2].slice(0, -1) : match[2];
  return { frontmatter, body };
}

describe('manifests/platform.user.yaml', () => {
  it('loads and every item resolves to user level with skip merge strategy', async () => {
    const manifest = await loadManifest(userManifestPath);

    expect(manifest.version).toBe(1);
    expect(manifest.name).toBe('ukit-user-layer');
    expect(manifest.level).toBe('user');
    expect(manifest.autoDiscoverTemplates).toBe(false);
    expect(manifest.items).toHaveLength(EXPECTED_ITEMS.length);

    for (const expected of EXPECTED_ITEMS) {
      const item = manifest.items.find((entry) => entry.id === expected.id);
      expect(item, `missing item ${expected.id}`).toBeTruthy();
      expect(item.type).toBe('config');
      expect(item.sourceTemplate).toBe(expected.sourceTemplate);
      expect(item.targetPath).toBe(expected.targetPath);
      expect(item.mergeStrategy).toBe('skip');
      expect(item.level ?? manifest.level).toBe('user');
      expect(item.enabledByDefault).toBe(true);
      expect(item.requires ?? []).toEqual([]);
      expect(item.variables ?? []).toEqual([]);
      expect(item.packs).toContain('core');
    }
  });

  it('passes validation only because every item is skip + non-link', async () => {
    const manifest = await loadManifest(userManifestPath);
    expect(validateManifest(manifest).errors).toEqual([]);

    const withOverwrite = structuredClone(manifest);
    withOverwrite.items[0].mergeStrategy = 'overwrite_with_backup';
    expect(validateManifest(withOverwrite).valid).toBe(false);

    const withLink = structuredClone(manifest);
    withLink.items[0].type = 'link';
    expect(validateManifest(withLink).valid).toBe(false);
  });

  it('playbook seed bodies are byte-identical to WORKFLOW_POLICIES', async () => {
    for (const id of ['bug-fix', 'feature-implementation']) {
      const { frontmatter, body } = await readPlaybookSeed(id);
      expect(frontmatter.id).toBe(id);
      expect(body).toBe(WORKFLOW_POLICIES[id]);
    }
  });

  it('user config seed parses to the minimal defaults', async () => {
    const raw = await fs.readFile(resolve(userTemplatesRoot, 'storage/config.json'), 'utf8');
    const config = JSON.parse(raw);
    expect(config.modelRoles).toEqual({
      code: 'code',
      judgment: 'smart',
      'review-panel': ['smart', 'code', 'lite'],
      'fast-worker': 'lite',
      vision: 'vision',
    });
    expect(config.autonomy).toEqual({ level: 'balanced' });
    expect(config.compact).toEqual({ tokenThreshold: 150000, hardCapTokens: 500000 });
  });
});
