// Shared by the tests that quote the cold and warm run of the whole corpus.
const accounted = (c) => c.executed + c.cached + c.unaffected;

/** What the record must show before any of its numbers may be quoted. */
export function judge(r) {
  const wrong = []; const [cold, warm] = r.runs ?? [];
  if (!cold || !warm || cold.name !== 'cold' || warm.name !== 'warm') return ['two runs, cold then warm'];
  if (r.gate?.open !== true) wrong.push('the reuse gate was closed');
  for (const x of [cold, warm]) {
    if (x.verdict !== 'PASS' || x.exitCode !== 0 || x.failed !== 0) wrong.push(`${x.name}: ${x.verdict}, ${x.failed} failed`);
    if (accounted(x.counts) !== x.universe) wrong.push(`${x.name}: ${accounted(x.counts)} of ${x.universe} files accounted for`);
    if (x.dirtyAfter.length) wrong.push(`${x.name}: the run changed its own inputs`);
    if (!(x.wallMs > 0 && x.peakMb > 0)) wrong.push(`${x.name}: no time or no peak memory`);
  }
  if (cold.universe !== warm.universe) wrong.push('the corpus differs between the runs');
  if (cold.counts.cached + cold.counts.unaffected !== 0) wrong.push('the cold run reused a pass');
  if (!(warm.counts.cached + warm.counts.unaffected > 0 && warm.counts.executed < cold.counts.executed)) wrong.push('the warm run reused nothing');
  return wrong;
}
