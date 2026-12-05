import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative, join } from 'node:path';
import { selectManifestItems, OPTIONAL_ADAPTER_ITEM_IDS } from '../../src/manifest/selectItems.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { toSelectedAdapterItemIds } from '../../src/cli/adapters.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const platformManifestPath = resolve(repoRoot, 'manifests/platform.full.yaml');
const templatesRoot = resolve(repoRoot, 'template_project');

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const entryPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(entryPath)));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files;
}

function makeItem(id, overrides = {}) {
  return {
    id,
    type: 'command',
    sourceTemplate: `.claude/commands/${id}.md`,
    targetPath: `.claude/commands/${id}.md`,
    mergeStrategy: 'overwrite_with_backup',
    enabledByDefault: true,
    requires: [],
    variables: [],
    packs: ['core'],
    ...overrides,
  };
}

describe('selectManifestItems', () => {
  it('selects all enabled items', () => {
    const items = [makeItem('a'), makeItem('b')];
    const result = selectManifestItems({ items });
    expect(result).toHaveLength(2);
  });

  it('excludes items not enabled by default', () => {
    const items = [makeItem('a'), makeItem('b', { enabledByDefault: false })];
    const result = selectManifestItems({ items });
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a');
  });

  it('includes items from all packs', () => {
    const items = [
      makeItem('a', { packs: ['core'] }),
      makeItem('b', { packs: ['frontend'] }),
      makeItem('c', { packs: ['postgres'] }),
    ];
    const result = selectManifestItems({ items });
    expect(result).toHaveLength(3);
  });

  it('includes items with no packs specified', () => {
    const items = [makeItem('a', { packs: [] })];
    const result = selectManifestItems({ items });
    expect(result).toHaveLength(1);
  });

  describe('pack-aware filtering', () => {
    it('selects only core items when detectedPacks is ["core"]', () => {
      const items = [
        makeItem('core-item', { packs: ['core'] }),
        makeItem('frontend-item', { packs: ['frontend'] }),
        makeItem('postgres-item', { packs: ['postgres'] }),
      ];
      const result = selectManifestItems({ items, detectedPacks: ['core'] });
      expect(result.map((i) => i.id)).toEqual(['core-item']);
    });

    it('selects core and frontend items when detectedPacks is ["core", "frontend"]', () => {
      const items = [
        makeItem('core-item', { packs: ['core'] }),
        makeItem('frontend-item', { packs: ['frontend'] }),
        makeItem('postgres-item', { packs: ['postgres'] }),
      ];
      const result = selectManifestItems({ items, detectedPacks: ['core', 'frontend'] });
      expect(result.map((i) => i.id)).toEqual(['core-item', 'frontend-item']);
    });

    it('always includes items with empty packs array', () => {
      const items = [
        makeItem('universal-item', { packs: [] }),
        makeItem('frontend-item', { packs: ['frontend'] }),
      ];
      const result = selectManifestItems({ items, detectedPacks: ['core'] });
      expect(result.map((i) => i.id)).toEqual(['universal-item']);
    });

    it('always includes items with no packs property', () => {
      const items = [
        makeItem('no-packs-item', {}),
        makeItem('frontend-item', { packs: ['frontend'] }),
      ];
      // Remove the packs property entirely from the first item
      delete items[0].packs;
      const result = selectManifestItems({ items, detectedPacks: ['core'] });
      expect(result.map((i) => i.id)).toEqual(['no-packs-item']);
    });

    it('selects all enabled items when detectedPacks is not provided', () => {
      const items = [
        makeItem('core-item', { packs: ['core'] }),
        makeItem('frontend-item', { packs: ['frontend'] }),
        makeItem('postgres-item', { packs: ['postgres'] }),
      ];
      const result = selectManifestItems({ items });
      expect(result).toHaveLength(3);
    });
  });

  describe('adapter filtering', () => {
    it('filters optional adapter items to selected adapter IDs', () => {
      const items = [
        makeItem('core-item'),
        makeItem('multi-codex-skills-link'),
        makeItem('multi-codex-readme', {
          requires: ['multi-codex-skills-link'],
        }),
      ];

      const result = selectManifestItems({
        items,
        selectedAdapterItemIds: [
          'multi-codex-skills-link',
          'multi-codex-readme',
        ],
      });

      expect(result.map((item) => item.id)).toEqual([
        'core-item',
        'multi-codex-skills-link',
        'multi-codex-readme',
      ]);
    });

    it('excludes all optional adapter items when no adapter IDs are selected', () => {
      const items = [
        makeItem('core-item'),
        makeItem('multi-codex-skills-link'),
      ];

      const result = selectManifestItems({
        items,
        selectedAdapterItemIds: [],
      });

      expect(result.map((item) => item.id)).toEqual(['core-item']);
    });

    it('OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* id', () => {
      expect([...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.includes('antigravity'))).toEqual([]);
    });
  });

  describe('dependency ordering', () => {
    it('orders items by dependency graph', () => {
      const items = [
        makeItem('child', { requires: ['parent'] }),
        makeItem('parent'),
      ];
      const result = selectManifestItems({ items });
      expect(result[0].id).toBe('parent');
      expect(result[1].id).toBe('child');
    });

    it('handles deep dependency chains', () => {
      const items = [
        makeItem('c', { requires: ['b'] }),
        makeItem('a'),
        makeItem('b', { requires: ['a'] }),
      ];
      const result = selectManifestItems({ items });
      expect(result.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    });

    it('throws on dependency cycle', () => {
      const items = [
        makeItem('a', { requires: ['b'] }),
        makeItem('b', { requires: ['a'] }),
      ];
      expect(() => selectManifestItems({ items })).toThrow(/cycle/i);
    });

    it('throws on self-referencing dependency', () => {
      const items = [makeItem('a', { requires: ['a'] })];
      expect(() => selectManifestItems({ items })).toThrow(/cycle/i);
    });

    it('throws on missing dependency', () => {
      const items = [makeItem('a', { requires: ['nonexistent'] })];
      expect(() => selectManifestItems({ items })).toThrow(/missing/i);
    });

    it('handles items with no dependencies', () => {
      const items = [makeItem('a'), makeItem('b'), makeItem('c')];
      const result = selectManifestItems({ items });
      expect(result).toHaveLength(3);
    });

    it('throws on three-way cycle', () => {
      const items = [
        makeItem('a', { requires: ['c'] }),
        makeItem('b', { requires: ['a'] }),
        makeItem('c', { requires: ['b'] }),
      ];
      expect(() => selectManifestItems({ items })).toThrow(/cycle/i);
    });
  });
  describe('filtered-out required deps — auto-include (TASK-009)', () => {
    it('auto-includes a dependency filtered out by pack selection', () => {
      const items = [
        makeItem('app', { requires: ['dep'], packs: ['frontend'] }),
        makeItem('dep', { packs: ['backend'] }),
      ];
      const result = selectManifestItems({ items, detectedPacks: ['frontend'] });
      expect(result.map((i) => i.id)).toEqual(['dep', 'app']);
    });

    it('auto-includes the whole transitive dep chain', () => {
      const items = [
        makeItem('a', { requires: ['b'], packs: ['frontend'] }),
        makeItem('b', { requires: ['c'], packs: ['backend'] }),
        makeItem('c', { packs: ['backend'] }),
      ];
      const result = selectManifestItems({ items, detectedPacks: ['frontend'] });
      expect(result.map((i) => i.id)).toEqual(['c', 'b', 'a']);
    });

    it('still throws when a required dep is absent from the manifest entirely', () => {
      const items = [
        makeItem('a', { requires: ['nonexistent'], packs: ['frontend'] }),
      ];
      expect(() => selectManifestItems({ items, detectedPacks: ['frontend'] })).toThrow(
        /missing/i,
      );
    });

    it('still detects cycles through auto-included items', () => {
      const items = [
        makeItem('a', { requires: ['b'], packs: ['frontend'] }),
        makeItem('b', { requires: ['a'], packs: ['backend'] }),
      ];
      expect(() => selectManifestItems({ items, detectedPacks: ['frontend'] })).toThrow(
        /cycle/i,
      );
    });
  });

  describe('real manifest — duraone-only pack selection (TASK-009 regression)', () => {
    // duraone-skill requires core-skill-delivery (pack 'core'); selecting only the
    // 'duraone' pack previously crashed with "requires missing item" and aborted
    // `ukit install`. The dep must be auto-included transitively.
    it('completes the install plan with required deps auto-included', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const selected = selectManifestItems({
        items: manifest.items,
        detectedPacks: ['duraone'],
      });
      const ids = selected.map((item) => item.id);
      expect(ids).toContain('duraone-skill');
      expect(ids).toContain('duraone-ref-frontend');
      expect(ids).toContain('duraone-ref-backend');
      expect(ids).toContain('duraone-ref-sql');
      expect(ids).toContain('duraone-ref-workflow');
      expect(ids).toContain('core-skill-delivery');
      // requires still governs order: dep before dependent.
      expect(ids.indexOf('core-skill-delivery')).toBeLessThan(
        ids.indexOf('duraone-skill'),
      );
    });
  });

  describe('project-important seed item (TASK-040)', () => {
    it('is selected for core-only packs', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const selected = selectManifestItems({
        items: manifest.items,
        detectedPacks: ['core'],
        selectedAdapterItemIds: [],
      });
      const ids = selected.map((item) => item.id);
      expect(ids).toContain('project-important');
      // Dependency order: ukit-runtime-scripts must precede hook-sensitive-data-guard.
      expect(ids.indexOf('ukit-runtime-scripts')).toBeLessThan(
        ids.indexOf('hook-sensitive-data-guard'),
      );
    });
  });

  describe('omp adapter — manifest coverage (TASK-006)', () => {
    // case 5: autoDiscoverTemplates is false, so a template file with no manifest item
    // is silently never installed. Checked in BOTH directions: a missing item and a
    // dangling sourceTemplate are equally bad and neither surfaces during a normal install.
    it('every template_project/.omp file has exactly one manifest item, and no item dangles', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const ompItems = manifest.items.filter((item) => item.id.startsWith('multi-omp-'));

      const onDisk = (await walk(resolve(templatesRoot, '.omp')))
        .map((absolute) => relative(templatesRoot, absolute))
        .sort();

      const covered = ompItems.map((item) => item.sourceTemplate).sort();
      expect(covered).toEqual(onDisk);

      for (const item of ompItems) {
        const source = resolve(templatesRoot, item.sourceTemplate);
        await expect(fs.access(source)).resolves.toBeUndefined();
      }
    });

    // case 6: absent by design (PLAN.md §3 D10) — omp's claude provider already reads
    // .claude/skills and .claude/commands, so a native-priority duplicate buys nothing.
    it('defines no omp link items and no skills/commands/ukit target', async () => {
      const manifest = await loadManifest(platformManifestPath);
      const ompTargets = manifest.items.filter((item) => item.targetPath.startsWith('.omp/'));

      expect(ompTargets.filter((item) => item.type === 'link')).toEqual([]);
      for (const forbidden of ['.omp/skills', '.omp/commands', '.omp/ukit']) {
        expect(ompTargets.filter((item) => item.targetPath === forbidden)).toEqual([]);
      }
    });

    // case 8: selecting only omp must not drag in another adapter's items.
    it('selecting only omp yields the 12 omp items and no other adapter items', async () => {
      const manifest = await loadManifest(platformManifestPath);

      const selected = selectManifestItems({
        items: manifest.items,
        detectedPacks: ['core'],
        selectedAdapterItemIds: toSelectedAdapterItemIds(['omp']),
      });

      const selectedIds = selected.map((item) => item.id);
      expect(selectedIds.filter((id) => id.startsWith('multi-codex-'))).toEqual([]);
      expect(selectedIds.filter((id) => id.startsWith('multi-opencode-'))).toEqual([]);
      expect(selectedIds.filter((id) => id.startsWith('multi-omp-'))).toHaveLength(12);
    });
  });
});
