export function summarizeDiff(diffResults) {
  return {
    create: diffResults.filter((entry) => entry.action === 'create').length,
    update: diffResults.filter((entry) => entry.action === 'update').length,
    unchanged: diffResults.filter((entry) => entry.action === 'unchanged').length,
    skip: diffResults.filter((entry) => entry.action === 'skip').length,
  };
}

export function toDiffRows(diffResults) {
  return diffResults.map((entry) => ({
    id: entry.id,
    action: entry.action,
    targetPath: entry.targetPath,
  }));
}
