// UVE shadow harness rule: a failing test file outside the selection is a CONFIRMED miss only when its failure
// reproduces in isolation under the mutation and does not reproduce in isolation on the unmutated baseline.
//   - mutated: the file is rerun alone up to `attempts` times with the mutation in place; ANY failure = reproduces
//     (conservative: one reproduction is enough to keep it a miss).
//   - baseline: the file is rerun alone `attempts` times with the mutation reverted; ALL must pass, otherwise the
//     failure is not attributable to the mutation (pre-existing flake).
// A candidate that never fails alone under the mutation (e.g. a timing assertion that failed only under full-suite
// load) is reported as `unconfirmed`, never silently dropped: the artifact keeps it with its rerun evidence.
// Only failures OUTSIDE the selection are rechecked; nothing here can turn a selected file into a miss or hide one
// whose failure reproduces.
export async function confirmMisses({ candidates, rerun, attempts = 3 }) {
  const confirmed = [];
  const unconfirmed = [];
  for (const file of candidates) {
    const mutated = [];
    for (let i = 0; i < attempts; i += 1) {
      const failed = await rerun(file, { mutated: true });
      mutated.push(failed);
      if (failed) break;
    }
    const reproduces = mutated.some(Boolean);
    const baseline = [];
    if (reproduces) for (let i = 0; i < attempts; i += 1) baseline.push(await rerun(file, { mutated: false }));
    const baselineClean = baseline.every((f) => !f);
    const evidence = { file, mutatedRuns: mutated.map((f) => (f ? 'fail' : 'pass')), baselineRuns: baseline.map((f) => (f ? 'fail' : 'pass')) };
    if (reproduces && baselineClean) confirmed.push(file);
    else unconfirmed.push({ ...evidence, reason: reproduces ? 'fails alone on the unmutated baseline too (not caused by the mutation)' : `passes alone under the mutation in ${mutated.length}/${attempts} rerun(s) (failed only in the full run)` });
  }
  return { confirmed, unconfirmed };
}
