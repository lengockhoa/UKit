// @test-size medium
// V5-13 lane 6 — measured comparisons, workstream: performance and scope tradeoffs (rows 201..207).
// Measure class: every case runs the REAL scoped-cleanup bench (nativeStripFiles vs the
// stripCommentsStringAware JS reference) in per-side child processes plus one memoized real drive.
import { afterAll, describe, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, teardownLane6Drives, title, tradeoffsDrive,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-13 lane 6 — performance and scope tradeoffs (measured)', () => {
  it(title('201', 'driven: the baseline and expected effect carry real measured numbers'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:201';
    expectRowIdentity('201', title('201', 'driven: the baseline and expected effect carry real measured numbers'), label);
    expectGapTie('201', label);
    const d = await tradeoffsDrive();
    const b = d.baseline;
    if (!(Number.isFinite(b.currentImplementation.medianMs) && b.currentImplementation.medianMs > 0 && b.currentImplementation.samplesMs.length === 2)) throw new Error(`201: the current implementation must have real positive samples (${JSON.stringify(b.currentImplementation)})`);
    if (!(Number.isFinite(b.candidate.medianMs) && b.candidate.medianMs > 0 && b.candidate.samplesMs.length === 2)) throw new Error(`201: the candidate must have real positive samples (${JSON.stringify(b.candidate)})`);
    if (!(b.expectedEffect.fingerprintsMatch === true && b.expectedEffect.commentsRemoved === true && b.expectedEffect.codePreserved === true && b.expectedEffect.files === 40)) throw new Error(`201: the expected effect must be measured on the real tree (${JSON.stringify(b.expectedEffect)})`);
    if (!(b.currentImplementation.counts.stripCalls === 40 && b.candidate.counts.stripCalls === 1)) throw new Error(`201: the drivers must count their real strip work (${JSON.stringify(b.currentImplementation.counts)} vs ${JSON.stringify(b.candidate.counts)})`);
  });

  it(title('203', 'driven: the scoped cleanup never writes outside the authorized scope'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:203';
    expectRowIdentity('203', title('203', 'driven: the scoped cleanup never writes outside the authorized scope'), label);
    expectGapTie('203', label);
    const d = await tradeoffsDrive();
    const s = d.scopeGuard;
    if (!(s.authorized.length === 8 && s.rewritten.length === 8)) throw new Error(`203: the authorized scope must be really rewritten (${s.rewritten.length}/8)`);
    if (s.outsideScopeWrites !== 0) throw new Error(`203: the unrelated files must stay byte-identical (${s.outsideScopeWrites} outside-scope writes)`);
    if (!(s.unrelated.length === 2 && s.refusal.includes('never returned or touched'))) throw new Error(`203: the refusal must be recorded (${s.refusal})`);
  });

  it(title('204', 'driven: the compatibility path preserved with explicit reasons on the real run'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:204';
    expectRowIdentity('204', title('204', 'driven: the compatibility path preserved with explicit reasons on the real run'), label);
    expectGapTie('204', label);
    const d = await tradeoffsDrive();
    const c = d.compatibility;
    if (!(c.nativeUnavailableReason === 'disabled' && c.preserved === true)) throw new Error(`204: the disabled-backend run must preserve the compatibility path (${c.nativeUnavailableReason}, preserved ${c.preserved})`);
    if (!(c.reasonField && c.reasonField.includes('UKIT_NATIVE=0'))) throw new Error(`204: the reason field must be explicit (${c.reasonField})`);
    if (!(c.perFileCompat.jsDigest && /^[0-9a-f]{64}$/.test(c.perFileCompat.jsDigest))) throw new Error(`204: the too-large slot must carry the real JS-reference decision (${JSON.stringify(c.perFileCompat)})`);
  });

  it(title('206', 'driven: the proven small simplification wins; the broad unmeasured rewrite is refused'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:206';
    expectRowIdentity('206', title('206', 'driven: the proven small simplification wins; the broad unmeasured rewrite is refused'), label);
    expectGapTie('206', label);
    const d = await tradeoffsDrive();
    const t = d.comparison.time.totalsMs;
    const expected = t.native < t.js ? 'native-batch-strip' : 'proven-scoped-strip';
    if (d.choice.chosen !== expected) throw new Error(`206: the recorded decision must follow the measured totals (chose ${d.choice.chosen}, totals ${JSON.stringify(t)})`);
    if (!(d.broadRowReasons.includes('end-to-end proof missing') && d.broadRowReasons.includes('total elapsed time not measured'))) throw new Error(`206: the broad unmeasured rewrite must be refused with both named reasons (${JSON.stringify(d.broadRowReasons)})`);
    if (!d.choice.looksFasterButLost.includes('broad-unmeasured-rewrite')) throw new Error(`206: the broad rewrite must be recorded as the faster-looking loser (${JSON.stringify(d.choice.looksFasterButLost)})`);
    if (!(d.record.complete === true && d.comparison.resourceStatus === 'measured' && d.comparison.repeatedWorkStatus === 'measured')) throw new Error('206: the choice must ride on a complete measured record');
  });

  it(title('207', 'driven: the test and platform gates retained and measured on the verification record'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:207';
    expectRowIdentity('207', title('207', 'driven: the test and platform gates retained and measured on the verification record'), label);
    expectGapTie('207', label);
    const d = await tradeoffsDrive();
    const g = d.gates;
    if (!(g.elapsedTime.status === 'measured' && g.resourceUsage.status === 'measured' && g.repeatedWork.status === 'measured')) throw new Error(`207: every enumerated gate must be measured (${g.elapsedTime.status}/${g.resourceUsage.status}/${g.repeatedWork.status})`);
    if (g.fairComparison !== true) throw new Error('207: the comparison must be fair at the same workload/host/config');
    if (!(g.capacityTeeth.changed === true && g.capacityTeeth.changes.some((c) => c.what === 'cpu-load') && g.capacityTeeth.changes.some((c) => c.what === 'free-ram-mb'))) throw new Error(`207: the platform capacity detector must keep its teeth (${JSON.stringify(g.capacityTeeth)})`);
    if (!(g.platform.platform && g.platform.arch && /\d+\.\d+\.\d+/.test(g.platform.node))) throw new Error(`207: the platform gate must record the real host (${JSON.stringify(g.platform)})`);
    if (!(d.variability.js === 'stable' || d.variability.js === 'noisy')) throw new Error(`207: the recorded variability status must be a real observation (${d.variability.js})`);
  });
});
