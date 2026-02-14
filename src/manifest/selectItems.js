function resolveItemOrder(items) {
  const itemById = new Map(items.map((item) => [item.id, item]));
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

export function selectManifestItems({ items }) {
  const selected = items.filter((item) => {
    return item.enabledByDefault !== false;
  });

  return resolveItemOrder(selected);
}
