// Pure decisions for native-rust-trace.mjs: every threshold is derived from the spread of the run it judges.
const r = (n, d = 3) => +Number(n).toFixed(d);
export const UNKNOWN = 'UNKNOWN';

/** Run-to-run noise of one side: how far its median sits above its best run (>= 1). */
const noiseOf = (t) => (t?.medianMs > 0 && t?.minMs > 0 ? t.medianMs / t.minMs : null);

/**
 * native vs JS for one op. The noise floor is the larger median/min ratio of the two sides, so a gain only counts when
 * it is bigger than what the same code shows between two of its own runs.
 */
export function decideOp({ js, native, mismatches } = {}) {
  if (!Number.isInteger(mismatches)) return { decision: UNKNOWN, reason: 'parity was not measured' };
  if (mismatches > 0) return { decision: 'fix-parity-before-use', mismatches };
  const noise = [noiseOf(js), noiseOf(native)];
  if (noise.some((n) => n === null)) return { decision: UNKNOWN, reason: 'timings are missing or below clock resolution', mismatches };
  const noiseFloor = Math.max(...noise);
  const speedup = js.medianMs / native.medianMs;
  const decision = speedup > noiseFloor ? 'keep-native' : speedup < 1 / noiseFloor ? 'native-slower-keep-js-default-review' : 'marginal-keep-either';
  return { decision, speedup: r(speedup), noiseFloor: r(noiseFloor), mismatches };
}

/**
 * Should the hottest frame left after the existing native ops become a new native op? Even a port that costs nothing
 * cannot beat 1 / (1 - share) on the whole build; inside the build's own noise the frame is ruled out. Above it, it is
 * selected only when a port of that frame was measured (`port`: decideOp input) and wins; an unmeasured port stays open.
 */
export function decideNewNative({ residual, totalSampledMs, buildTimings, port = null } = {}) {
  const noiseFloor = noiseOf(buildTimings);
  if (!residual?.frame || !(totalSampledMs > 0) || noiseFloor === null) {
    return { newNativeReplacement: UNKNOWN, candidate: { status: UNKNOWN, reason: 'residual profile or build timings are missing' } };
  }
  const share = Math.min(1, residual.selfMs / totalSampledMs);
  const bestCaseSpeedup = share < 1 ? r(1 / (1 - share)) : null; // null: unbounded
  const basis = { frame: residual.frame, shareOfSampled: r(share), bestCaseSpeedup, noiseFloor: r(noiseFloor) };
  if (bestCaseSpeedup !== null && bestCaseSpeedup <= noiseFloor) {
    return { newNativeReplacement: 'none', candidate: { status: 'ruled-out', ...basis, reason: 'even a free port of the hottest remaining frame stays within build noise' } };
  }
  if (!port) {
    return { newNativeReplacement: 'none', candidate: { status: 'port-not-measured', ...basis, reason: 'a port could pay off at best by bestCaseSpeedup, but none was measured, so none is selected' } };
  }
  const measured = decideOp(port);
  return measured.decision === 'keep-native'
    ? { newNativeReplacement: residual.frame, candidate: { status: 'selected', ...basis, port: measured, reason: 'the measured port is faster than JS beyond the noise of both sides' } }
    : { newNativeReplacement: 'none', candidate: { status: 'port-rejected', ...basis, port: measured, reason: `measured port verdict: ${measured.decision}` } };
}
