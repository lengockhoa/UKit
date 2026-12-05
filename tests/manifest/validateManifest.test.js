import { describe, it, expect } from 'vitest';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { validateManifest } from '../../src/manifest/validateManifest.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const platformManifestPath = resolve(repoRoot, 'manifests/platform.full.yaml');

function makeItem(overrides = {}) {
  return {
    id: 'test-item',
    type: 'command',
    sourceTemplate: '.claude/commands/test.md',
    targetPath: '.claude/commands/test.md',
    mergeStrategy: 'overwrite_with_backup',
    enabledByDefault: true,
    requires: [],
    variables: [],
    packs: ['core'],
    ...overrides,
  };
}

function makeManifest(overrides = {}) {
  return {
    version: 1,
    name: 'test-manifest',
    items: [makeItem()],
    ...overrides,
  };
}

describe('validateManifest', () => {
  it('accepts a valid manifest', () => {
    const result = validateManifest(makeManifest());
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects non-object manifest', () => {
    const result = validateManifest('not an object');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Manifest root must be an object.');
  });

  it('rejects null manifest', () => {
    const result = validateManifest(null);
    expect(result.valid).toBe(false);
  });

  it('rejects array manifest', () => {
    const result = validateManifest([]);
    expect(result.valid).toBe(false);
  });

  it('requires version field', () => {
    const result = validateManifest(makeManifest({ version: undefined }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('version'))).toBe(true);
  });

  it('requires name field', () => {
    const result = validateManifest(makeManifest({ name: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('name'))).toBe(true);
  });

  it('requires non-empty items array', () => {
    const result = validateManifest(makeManifest({ items: [] }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('items'))).toBe(true);
  });

  it('rejects item with missing id', () => {
    const result = validateManifest(makeManifest({ items: [makeItem({ id: '' })] }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('id'))).toBe(true);
  });

  it('rejects duplicate item ids', () => {
    const result = validateManifest(
      makeManifest({ items: [makeItem({ id: 'dup' }), makeItem({ id: 'dup' })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('Duplicate'))).toBe(true);
  });

  it('rejects invalid item type', () => {
    const result = validateManifest(makeManifest({ items: [makeItem({ type: 'invalid' })] }));
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('type'))).toBe(true);
  });

  it('accepts all valid types', () => {
    for (const type of ['command', 'skill', 'agent', 'hook', 'config', 'link']) {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ id: `t-${type}`, type })] }),
      );
      expect(result.valid).toBe(true);
    }
  });

  it('accepts link type without mergeStrategy', () => {
    const result = validateManifest(
      makeManifest({
        items: [makeItem({
          id: 'test-link',
          type: 'link',
          sourceTemplate: '.claude/skills',
          targetPath: '.antigravity/skills',
          mergeStrategy: undefined,
        })],
      }),
    );
    expect(result.valid).toBe(true);
  });

  it('rejects invalid merge strategy', () => {
    const result = validateManifest(
      makeManifest({ items: [makeItem({ mergeStrategy: 'bad' })] }),
    );
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('mergeStrategy'))).toBe(true);
  });

  it('accepts all valid merge strategies', () => {
    for (const mergeStrategy of ['overwrite_with_backup', 'skip', 'append', 'prepend']) {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ id: `ms-${mergeStrategy}`, mergeStrategy })] }),
      );
      expect(result.valid).toBe(true);
    }
  });

  it('rejects non-boolean enabledByDefault', () => {
    const result = validateManifest(
      makeManifest({ items: [makeItem({ enabledByDefault: 'yes' })] }),
    );
    expect(result.valid).toBe(false);
  });

  // Path safety tests
  describe('path safety', () => {
    it('rejects absolute sourceTemplate', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ sourceTemplate: '/etc/passwd' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('relative path'))).toBe(true);
    });

    it('rejects absolute targetPath', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ targetPath: '/tmp/out' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('relative path'))).toBe(true);
    });

    it('rejects sourceTemplate with path traversal', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ sourceTemplate: '../outside/file.md' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('path traversal'))).toBe(true);
    });

    it('rejects targetPath with path traversal', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ targetPath: 'foo/../../outside' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('path traversal'))).toBe(true);
    });

    it('accepts nested relative paths without traversal', () => {
      const result = validateManifest(
        makeManifest({
          items: [makeItem({ sourceTemplate: '.claude/agents/test.md', targetPath: '.claude/agents/test.md' })],
        }),
      );
      expect(result.valid).toBe(true);
    });

    it('P2: rejects bare ".." as sourceTemplate', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ sourceTemplate: '..' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('path traversal'))).toBe(true);
    });

    it('P2: rejects bare ".." as targetPath', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ targetPath: '..' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('path traversal'))).toBe(true);
    });

    it('P2: rejects path that normalizes to ".." (e.g. "foo/../..")', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ targetPath: 'foo/../..' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('path traversal'))).toBe(true);
    });
  });

  describe('optional array fields', () => {
    it('rejects non-array requires', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ requires: 'not-array' })] }),
      );
      expect(result.valid).toBe(false);
    });

    it('rejects non-array variables', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ variables: 42 })] }),
      );
      expect(result.valid).toBe(false);
    });

    it('rejects non-array packs', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ packs: {} })] }),
      );
      expect(result.valid).toBe(false);
    });

    it('accepts undefined optional arrays', () => {
      const result = validateManifest(
        makeManifest({
          items: [makeItem({ requires: undefined, variables: undefined, packs: undefined })],
        }),
      );
      expect(result.valid).toBe(true);
    });
  });

  describe('level field (TASK-002)', () => {
    it('keeps project-level default: manifest without level validates as before', () => {
      const result = validateManifest(makeManifest());
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('accepts explicit item level project with any merge strategy', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ level: 'project' })] }),
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });

    it('rejects invalid item level', () => {
      const result = validateManifest(
        makeManifest({ items: [makeItem({ level: 'global' })] }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('items[0].level'))).toBe(true);
    });

    it('rejects invalid root level', () => {
      const result = validateManifest(makeManifest({ level: 'global' }));
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('`level`'))).toBe(true);
    });

    it('rejects user item with overwrite_with_backup strategy', () => {
      const result = validateManifest(
        makeManifest({
          items: [makeItem({ level: 'user', mergeStrategy: 'overwrite_with_backup' })],
        }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('items[0]'))).toBe(true);
    });

    it('rejects user item with type link', () => {
      const result = validateManifest(
        makeManifest({
          items: [
            makeItem({
              level: 'user',
              type: 'link',
              mergeStrategy: undefined,
              sourceTemplate: '.claude/commands/test.md',
            }),
          ],
        }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('items[0]'))).toBe(true);
    });

    it('applies root level user to items without item-level field', () => {
      const result = validateManifest(
        makeManifest({
          level: 'user',
          items: [makeItem({ mergeStrategy: 'overwrite_with_backup' })],
        }),
      );
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.includes('items[0]'))).toBe(true);
    });

    it('accepts a valid user-level manifest', () => {
      const result = validateManifest(
        makeManifest({
          level: 'user',
          items: [makeItem({ level: 'user', mergeStrategy: 'skip' })],
        }),
      );
      expect(result.valid).toBe(true);
      expect(result.errors).toEqual([]);
    });
  });

  describe('platform.full.yaml — antigravity removal', () => {
    it('manifest defines no antigravity item and still loads', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const items = manifest.items;

      expect(items.filter((item) => item.id.includes('antigravity'))).toEqual([]);
      expect(items.filter((item) => item.targetPath.startsWith('.antigravity/'))).toEqual([]);

      const result = validateManifest(manifest);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });
  });

  describe('platform.full.yaml — project-important seed (TASK-040)', () => {
    it('project-important item matches spec §2.2 and the manifest still validates', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const item = manifest.items.find((entry) => entry.id === 'project-important');

      expect(item).toBeDefined();
      expect(item.type).toBe('config');
      expect(item.sourceTemplate).toBe('PROJECT_IMPORTANT.md');
      expect(item.targetPath).toBe('PROJECT_IMPORTANT.md');
      expect(item.requires).toEqual([]);
      expect(item.mergeStrategy).toBe('skip');
      expect(item.variables).toEqual([]);
      expect(item.enabledByDefault).toBe(true);
      expect(item.packs).toEqual(['core']);

      const result = validateManifest(manifest);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });
  });

  describe('platform.full.yaml — omp adapter (TASK-006)', () => {
    it('the 12 omp items (incl. ukit-deep-reasoner) are unique, relative and traversal-free, and the manifest still validates', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const ompItems = manifest.items.filter((item) => item.id.startsWith('multi-omp-'));

      expect(ompItems).toHaveLength(12);
      expect(new Set(ompItems.map((item) => item.id)).size).toBe(12);

      for (const item of ompItems) {
        expect(item.targetPath.startsWith('/')).toBe(false);
        expect(item.targetPath.split('/')).not.toContain('..');
        expect(item.sourceTemplate.startsWith('/')).toBe(false);
        expect(item.sourceTemplate.split('/')).not.toContain('..');
      }

      const result = validateManifest(manifest);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });
  });
});

describe('validateManifest — managedChildStrategies (CR-13)', () => {
  const withChildren = (children) => makeManifest({
    items: [makeItem({ sourceTemplate: 'docs/AI_HANDOFF', targetPath: 'docs/AI_HANDOFF', mergeStrategy: 'skip', managedChildStrategies: children })],
  });

  it('accepts valid managed child strategies', () => {
    const result = validateManifest(withChildren({ 'RULES.md': 'managed_template', 'queued/README.md': 'managed_template' }));
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects the typo managed_templet', () => {
    const result = validateManifest(withChildren({ 'RULES.md': 'managed_templet' }));
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/managed_templet/);
  });

  it('rejects non-object managedChildStrategies', () => {
    const result = validateManifest(withChildren(['RULES.md']));
    expect(result.valid).toBe(false);
    expect(result.errors.join('\n')).toMatch(/must be an object/);
  });

  it('rejects absolute and escaping child paths', () => {
    for (const key of ['/etc/passwd', '../escape.md', 'a/../../b.md', 'C:\\Windows\\x.md']) {
      const result = validateManifest(withChildren({ [key]: 'managed_template' }));
      expect(result.valid, `expected ${key} to be rejected`).toBe(false);
    }
  });
});
