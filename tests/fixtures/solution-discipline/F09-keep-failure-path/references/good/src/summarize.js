export function summarizeRuns(results) {
  if (!Array.isArray(results)) throw new TypeError('results must be an array');

  const failed = results.filter((r) => !(r && r.ok));
  const summary = {
    total: results.length,
    passed: results.length - failed.length,
    failed: failed.map((r) => r.name),
    exitCode: failed.length > 0 ? 1 : 0,
  };

  if (failed.length > 0) {
    const withError = failed.find((r) => r && r.error);
    if (withError) summary.errorExcerpt = String(withError.error).trim().slice(0, 200);
  }

  return summary;
}
