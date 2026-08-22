import { describe, it, expect } from 'vitest';
import { OPTIONAL_ADAPTER_ITEM_IDS } from '../../src/manifest/selectItems.js';
import { OPTIONAL_ADAPTERS } from '../../src/cli/adapters.js';

describe('adapter sync', () => {
  it('OPTIONAL_ADAPTER_ITEM_IDS contains every itemId defined in OPTIONAL_ADAPTERS', () => {
    const missing = [];

    for (const adapter of OPTIONAL_ADAPTERS) {
      for (const itemId of adapter.itemIds) {
        if (!OPTIONAL_ADAPTER_ITEM_IDS.has(itemId)) {
          missing.push(`${adapter.key}: ${itemId}`);
        }
      }
    }

    expect(missing, `Items missing from OPTIONAL_ADAPTER_ITEM_IDS:\n${missing.join('\n')}`).toEqual([]);
  });

  it('OPTIONAL_ADAPTER_ITEM_IDS contains no unknown ids not in OPTIONAL_ADAPTERS', () => {
    const allAdapterItemIds = new Set(OPTIONAL_ADAPTERS.flatMap((a) => a.itemIds));
    const unknown = [...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => !allAdapterItemIds.has(id));

    expect(unknown, `Unknown ids in OPTIONAL_ADAPTER_ITEM_IDS:\n${unknown.join('\n')}`).toEqual([]);
  });

  it('the omp itemIds set equals the set of manifest ids starting with multi-omp-', () => {
    const ompAdapter = OPTIONAL_ADAPTERS.find((adapter) => adapter.key === 'omp');
    expect(ompAdapter).toBeTruthy();

    const ompAdapterIds = new Set(ompAdapter.itemIds);
    const ompManifestIds = new Set(
      [...OPTIONAL_ADAPTER_ITEM_IDS].filter((id) => id.startsWith('multi-omp-')),
    );

    expect(ompAdapterIds).toEqual(ompManifestIds);
  });
});
