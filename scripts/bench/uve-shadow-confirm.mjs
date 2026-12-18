// UVE shadow harness rule (isolation-rerun-v3): a failing test file outside the selection is a CONFIRMED miss when its
// failure reproduces in isolation under the mutation MORE OFTEN than it fails in isolation on the unmutated baseline,
// with equal run counts.
//   - mutated: the file is rerun alone once with the mutation in place; if it never fails alone under the mutation
//     across `attempts` probes it is `unconfirmed` (failed only in the full run).
//   - once it has failed alone under the mutation, the remaining runs ALTERNATE baseline / mutated (B, M, B, M, ...)
//     until both sides have `attempts` runs. v2 ran all mutated runs and then all baseline runs as two blocks, so a
//     time-correlated disturbance (runner load that fades during the shard) landed on one side only and read as a
//     mutation effect (observed: win32-x64 3/5 vs 0/5 on files that do not import the mutated module). Interleaving
//     spreads such noise over both sides; a real miss still fails every mutated run and stays confirmed.
//   - confirmed when mutated failures > baseline failures (conservative: a flake can be counted as a miss, which closes
//     the gate, never opens it).
// The rerun callback may return a boolean (true = failed) or { failed, detail } where detail names the failing test
// cases; details are kept in the evidence so a reader can see WHICH assertion failed on each side.
// Unconfirmed candidates are never silently dropped: the artifact keeps them with their rerun evidence. Only failures
// OUTSIDE the selection are rechecked; nothing here can turn a selected file into a miss.
const norm = (r) => (r && typeof r === 'object' ? { failed: Boolean(r.failed), detail: r.detail ?? null } : { failed: Boolean(r), detail: null });
const label = (r) => (r.failed ? 'fail' : 'pass');

export async function confirmMisses({ candidates, rerun, attempts = 5 }) {
  const confirmed = [];
  const confirmedEvidence = [];
  const unconfirmed = [];
  for (const file of candidates) {
    const mutated = [];
    const baseline = [];
    const order = [];
    // Probe under the mutation until the first isolated failure (at most `attempts` runs).
    while (mutated.length < attempts && !mutated.some((r) => r.failed)) {
      mutated.push(norm(await rerun(file, { mutated: true })));
      order.push('M');
    }
    if (mutated.some((r) => r.failed)) {
      // Interleave the rest: baseline first so each side alternates in time.
      while (baseline.length < attempts || mutated.length < attempts) {
        if (baseline.length < attempts) { baseline.push(norm(await rerun(file, { mutated: false }))); order.push('B'); }
        if (mutated.length < attempts) { mutated.push(norm(await rerun(file, { mutated: true }))); order.push('M'); }
      }
    }
    const mutatedFails = mutated.filter((r) => r.failed).length;
    const baselineFails = baseline.filter((r) => r.failed).length;
    const evidence = { file, mutatedRuns: mutated.map(label), baselineRuns: baseline.map(label), order: order.join('') };
    const details = { mutated: mutated.map((r) => r.detail), baseline: baseline.map((r) => r.detail) };
    if ([...details.mutated, ...details.baseline].some((d) => d !== null)) evidence.failureDetail = details;
    if (mutatedFails > baselineFails) { confirmed.push(file); confirmedEvidence.push(evidence); continue; }
    unconfirmed.push({ ...evidence, reason: mutatedFails ? `fails alone on the unmutated baseline at least as often (${baselineFails}/${attempts} vs ${mutatedFails}/${attempts} under the mutation; not attributed to it)` : `passes alone under the mutation in ${attempts}/${attempts} rerun(s) (failed only in the full run)` });
  }
  return { confirmed, unconfirmed, confirmedEvidence };
}
