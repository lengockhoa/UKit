export const OPTIONAL_ADAPTER_ITEM_IDS = new Set([
  'multi-codex-skills-link',
  'multi-codex-ukit-link',
  'multi-codex-readme',
  'multi-codex-settings-json',
  'multi-codex-settings-local',
  'multi-codex-agents-link',
  'multi-omp-agents-md',
  'multi-omp-rules',
  'multi-omp-config',
  'multi-omp-readme',
  'multi-omp-hook-bridge',
  'multi-omp-agent-bug-debugger',
  'multi-omp-agent-code-reviewer',
  'multi-omp-agent-feature-implementer',
  'multi-omp-agent-handoff-planner',
  'multi-omp-agent-ukit-small-task-maintainer',
  'multi-omp-agent-ukit-vision-analyst',
  'multi-omp-agent-ukit-deep-reasoner',
]);

// Resolve installation order over the selected items, auto-including required
// dependencies that were filtered out of the selection (e.g. by pack or adapter
// filtering). `requires` is a hard dependency, so a dep that exists in the
// manifest is pulled in transitively; only deps absent from `allItems` throw.
function resolveItemOrder(items, allItems) {
  const itemById = new Map((allItems ?? items).map((item) => [item.id, item]));
  const visiting = new Set();
  const visited = new Set();
  const ordered = [];

  function visit(item) {
    if (visited.has(item.id)) {
      return;
    }

    if (visiting.has(item.id)) {
      throw new Error(`Manifest dependency cycle detected at item: ${item.id}`);
    }

    visiting.add(item.id);

    for (const dependencyId of item.requires ?? []) {
      const dependencyItem = itemById.get(dependencyId);
      if (!dependencyItem) {
        throw new Error(`Manifest item ${item.id} requires missing item: ${dependencyId}`);
      }

      visit(dependencyItem);
    }

    visiting.delete(item.id);
    visited.add(item.id);
    ordered.push(item);
  }

  for (const item of items) {
    visit(item);
  }

  return ordered;
}

export function selectManifestItems({ items, detectedPacks, selectedAdapterItemIds }) {
  const packSet = detectedPacks ? new Set(detectedPacks) : null;
  const selectedAdapterSet = selectedAdapterItemIds
    ? new Set(selectedAdapterItemIds)
    : null;

  const selected = items.filter((item) => {
    if (item.enabledByDefault === false) return false;
    if (packSet && Array.isArray(item.packs) && item.packs.length > 0) {
      if (!item.packs.some((pack) => packSet.has(pack))) {
        return false;
      }
    }

    if (
      selectedAdapterSet &&
      OPTIONAL_ADAPTER_ITEM_IDS.has(item.id) &&
      !selectedAdapterSet.has(item.id)
    ) {
      return false;
    }

    return true;
  });

  return resolveItemOrder(selected, items);
}
