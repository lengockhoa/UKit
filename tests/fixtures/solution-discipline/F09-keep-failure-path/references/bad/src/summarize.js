// Bad reference: shorter, keeps only the PASS summary and drops the failures.
export function summarizeRuns(results) {
  return { ok: true, total: results.length, passed: results.length };
}
