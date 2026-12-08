// UVE shadow harness rule: a failing test file outside the selection is a CONFIRMED miss when its failure reproduces in
// isolation under the mutation MORE OFTEN than it fails in isolation on the unmutated baseline, with equal run counts.
//   - mutated: the file is rerun alone `attempts` times (default 5, no early stop) with the mutation in place.
//   - baseline: only if it failed at least once under the mutation, it is rerun alone `attempts` times with the
//     mutation reverted.
//   - confirmed when mutated failures > baseline failures. A test that always fails under the mutation and flakes
//     alone now and then stays a miss unless the baseline fails on every run too; a flake that fails equally often on
//     both sides is not attributed to the mutation, and one that fails more often under the mutation is (conservative:
//     a flake can be counted as a miss, which closes the gate, never opens it).
// A candidate that never fails alone under the mutation (e.g. a timing assertion that failed only under full-suite
// load) is reported as `unconfirmed`, never silently dropped: the artifact keeps it with its rerun evidence. Confirmed
// misses keep their rerun evidence too (`confirmedEvidence`). Only failures OUTSIDE the selection are rechecked; nothing
// here can turn a selected file into a miss.
export async function confirmMisses({ candidates, rerun, attempts = 5 }) {
  const confirmed = [];
  const confirmedEvidence = [];
  const unconfirmed = [];
  for (const file of candidates) {
    const mutated = [];
    for (let i = 0; i < attempts; i += 1) mutated.push(await rerun(file, { mutated: true }));
    const mutatedFails = mutated.filter(Boolean).length;
    const baseline = [];
    if (mutatedFails > 0) for (let i = 0; i < attempts; i += 1) baseline.push(await rerun(file, { mutated: false }));
    const baselineFails = baseline.filter(Boolean).length;
    const evidence = { file, mutatedRuns: mutated.map((f) => (f ? 'fail' : 'pass')), baselineRuns: baseline.map((f) => (f ? 'fail' : 'pass')) };
    if (mutatedFails > baselineFails) { confirmed.push(file); confirmedEvidence.push(evidence); continue; }
    unconfirmed.push({ ...evidence, reason: mutatedFails ? `fails alone on the unmutated baseline at least as often (${baselineFails}/${attempts} vs ${mutatedFails}/${attempts} under the mutation; not attributed to it)` : `passes alone under the mutation in ${attempts}/${attempts} rerun(s) (failed only in the full run)` });
  }
  return { confirmed, unconfirmed, confirmedEvidence };
}
