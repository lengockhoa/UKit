import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { loadManifest } from '../../src/manifest/loadManifest.js';
import { selectManifestItems, OPTIONAL_ADAPTER_ITEM_IDS } from '../../src/manifest/selectItems.js';
import {
  ADAPTER_BY_KEY,
  TOOL_ALIASES,
  TOOLS_FLAG_HELP,
  resolveOptionalToolKeys,
  toSelectedAdapterItemIds,
} from '../../src/cli/adapters.js';

// TASK-001 / cycle 37 — OpenCode lane removed: nothing can select or emit
// `opencode.json`; `multi-opencode-config` is gone from every selection surface.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PLATFORM = resolve(repoRoot, 'manifests/platform.full.yaml');

const read = (path) => readFileSync(path, 'utf8');

describe('C37 opencode removal', () => {
  it('adapter registry exposes no opencode key or alias', () => {
    expect(ADAPTER_BY_KEY.has('opencode')).toBe(false);
    expect(TOOL_ALIASES.has('opencode')).toBe(false);
    expect(TOOL_ALIASES.has('open-code')).toBe(false);
    expect(TOOLS_FLAG_HELP).toBe('all|none|claude,codex,omp');
  });

  it('multi-opencode-config is absent from OPTIONAL_ADAPTER_ITEM_IDS', () => {
    expect([...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.includes('opencode'))).toEqual([]);
  });

  it('platform.full.yaml carries no opencode item, section, or stray reference', () => {
    const yaml = read(PLATFORM);
    expect(yaml).not.toContain('multi-opencode-config');
    expect(yaml).not.toContain('opencode.json');
    expect(yaml.toLowerCase()).not.toContain('opencode');
  });

  it('no selection path can emit opencode item ids', async () => {
    const manifest = await loadManifest(PLATFORM);
    const itemIds = new Set(manifest.items.map((item) => item.id));
    expect(itemIds.has('multi-opencode-config')).toBe(false);

    for (const toolsArg of [null, 'all']) {
      const selected = selectManifestItems({
        items: manifest.items,
        detectedPacks: ['core'],
        selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(toolsArg)),
      });
      expect(selected.filter((item) => item.id.includes('opencode'))).toEqual([]);
    }
  });
});
