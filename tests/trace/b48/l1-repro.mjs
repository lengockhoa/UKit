// Compares native programs built from one source in two folders. Input: [{folder, config, target, sha256}].
export function reproducible(builds, config) {
  const out = { same: [], different: [], incomplete: [] };
  for (const target of [...new Set(builds.filter((b) => b.config === config).map((b) => b.target))].sort()) {
    const mine = builds.filter((b) => b.config === config && b.target === target);
    out[new Set(mine.map((b) => b.folder)).size < 2 ? 'incomplete' : new Set(mine.map((b) => b.sha256)).size === 1 ? 'same' : 'different'].push(target);
  }
  return out;
}
