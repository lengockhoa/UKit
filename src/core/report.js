export function summarizeDiff(diffResults) {
  const summary = { create: 0, update: 0, unchanged: 0, skip: 0 };
  for (const entry of diffResults) {
    if (entry.action in summary) {
      summary[entry.action] += 1;
    }
  }
  return summary;
}

export function toDiffRows(diffResults) {
  return diffResults.map((entry) => ({
    id: entry.id,
    action: entry.action,
    targetPath: entry.targetPath,
  }));
}
