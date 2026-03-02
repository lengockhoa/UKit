import { describe, it, expect } from 'vitest';
import { selectManifestItems } from '../../src/manifest/selectItems.js';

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
        makeItem('multi-codex-commands-link'),
        makeItem('multi-codex-config', {
          requires: ['multi-codex-skills-link', 'multi-codex-commands-link'],
        }),
        makeItem('multi-kilo-skills-link'),
      ];

      const result = selectManifestItems({
        items,
        selectedAdapterItemIds: [
          'multi-codex-skills-link',
          'multi-codex-commands-link',
          'multi-codex-config',
        ],
      });

      expect(result.map((item) => item.id)).toEqual([
        'core-item',
        'multi-codex-skills-link',
        'multi-codex-commands-link',
        'multi-codex-config',
      ]);
    });

    it('excludes all optional adapter items when no adapter IDs are selected', () => {
      const items = [
        makeItem('core-item'),
        makeItem('multi-codex-skills-link'),
        makeItem('multi-kilo-skills-link'),
      ];

      const result = selectManifestItems({
        items,
        selectedAdapterItemIds: [],
      });

      expect(result.map((item) => item.id)).toEqual(['core-item']);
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
});
