// @test-size medium
// V5-12 lane 6 — measured comparisons, theme: primitive selection + parity + delivery (rows
// 155/201/352/353/354/355/356). Measure class: every case runs the REAL measured old-vs-new
// primitive comparison (per-file hashFileContent JS reference vs one nativeHashFiles batch over a
// real tree, per-side child processes) through the REAL claim gates, with the shipped prebuild
// installed by the canonical src/native/prebuilds.js helper and the real npm pack -> installed-copy
// consumer step.
import { afterAll, describe, it } from 'vitest';
import {
  SENTENCES, expectGapTie, expectRowIdentity, primitiveDrive, teardownLane6Drives, title, writeArtifact,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-12 lane 6 — primitive selection, parity and delivery (measured)', () => {
  it(title('155', SENTENCES['155'], 'driven: the primitive selection follows the measured numbers on the profiled boundary'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:155';
    expectRowIdentity('155', title('155', SENTENCES['155'], 'driven: the primitive selection follows the measured numbers on the profiled boundary'), label);
    expectGapTie('155', label);
    const d = await primitiveDrive();
    if (!(d.comparison.fair === true && d.comparison.time.status === 'measured' && ['faster', 'slower', 'equal'].includes(d.comparison.time.verdict))) throw new Error(`155: the measured comparison must be fair and measured (${JSON.stringify(d.comparison)})`);
    const totals = d.totalsMs;
    const expectedChoice = totals.native < totals.js ? 'native-batch' : 'js-per-file';
    if (!(d.choice.chosen === expectedChoice)) throw new Error(`155: the selection must follow the measured totals (chose ${d.choice.chosen}, totals ${JSON.stringify(totals)})`);
    if (!(d.choice.unprovenRow.eligible === false && d.choice.unprovenRow.why.includes('end-to-end proof missing') && d.choice.unprovenRow.why.includes('total elapsed time not measured'))) throw new Error(`155: the unproven faster-looking option must be refused with both named reasons (${d.choice.unprovenRow.why.join('; ')})`);
    if (!(d.choice.looksFasterButLost.includes('unproven-faster'))) throw new Error(`155: the unproven option must be recorded as the faster-LOOKING loser (${JSON.stringify(d.choice.looksFasterButLost)})`);
    if (!(d.profiledBoundary.includes('hashFileContent') && d.profiledBoundary.includes('nativeHashFiles'))) throw new Error(`155: the record must name the real profiled boundary (${d.profiledBoundary})`);
    if (!(d.coveredFiles === 12 && d.behaviorParity === true)) throw new Error(`155: the real workload must be covered with behavior parity (${d.coveredFiles} files)`);
    writeArtifact('lane6-primitive-parity.json', d);
  });

  it(title('201', SENTENCES['201'], 'driven: integrated candidate -> release gate -> consumer, measured end to end'), { timeout: 600_000 }, async () => {
    const label = 'V5-12:201';
    expectRowIdentity('201', title('201', SENTENCES['201'], 'driven: integrated candidate -> release gate -> consumer, measured end to end'), label);
    expectGapTie('201', label);
    const d = await primitiveDrive();
    const del = d.delivery;
    if (!(Number.isFinite(del.wallMs) && del.wallMs > 0)) throw new Error(`201: the end-to-end delivery time must be measured (${del.wallMs} ms)`);
    if (del.gateParity !== true) throw new Error('201: the release gate must pass on the integrated candidate');
    if (!(del.consumer.peakRssBytes > 0 && del.consumer.operationRef === 'op:b40-consumer-capture')) throw new Error(`201: the consumer step must really execute the shipped gates in the installed copy (${JSON.stringify(del.consumer)})`);
    if (!(del.installedCopyExecuted === true && del.packMs > 0)) throw new Error(`201: the npm-pack installed copy must be the consumer surface (pack ${del.packMs} ms)`);
  });

  it(title('352', SENTENCES['352'], 'driven: command, evidence owner, and exact resulting status retained on the task record'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:352';
    expectRowIdentity('352', title('352', SENTENCES['352'], 'driven: command, evidence owner, and exact resulting status retained on the task record'), label);
    expectGapTie('352', label);
    const d = await primitiveDrive();
    const t = d.taskRecord;
    if (!(t.command.includes('hashFileContent') && t.command.includes('nativeHashFiles'))) throw new Error(`352: the task record must retain the real workload command (${t.command})`);
    if (!(t.evidenceOwner.selectedCheck === 'hash-primitive' && t.evidenceOwner.ref === 'tests/trace/b40/helpers-lane6.js')) throw new Error(`352: the evidence owner must be retained with its exact ref (${JSON.stringify(t.evidenceOwner)})`);
    if (!(t.exactStatus.timeGate === 'measured' && ['faster', 'slower', 'equal'].includes(t.exactStatus.verdict) && t.exactStatus.recordComplete === true)) throw new Error(`352: the exact resulting status must be retained (${JSON.stringify(t.exactStatus)})`);
    if (t.operationRef !== 'op:b40-prim-native-batch') throw new Error(`352: the task record must carry the observed operation reference (${t.operationRef})`);
    if (d.manifestChecksumVerified !== true) throw new Error('352: the evidence owner chain must verify the installed binary checksum');
  });

  it(title('353', SENTENCES['353'], 'driven: receipt, actual result, and requested scope reconciled before finalizing'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:353';
    expectRowIdentity('353', title('353', SENTENCES['353'], 'driven: receipt, actual result, and requested scope reconciled before finalizing'), label);
    expectGapTie('353', label);
    const d = await primitiveDrive();
    const r = d.reconciliation;
    if (!(r.parity === true)) throw new Error(`353: proof parity must reconcile the receipt and the actual result (${JSON.stringify(r.parity)})`);
    if (!(r.lostProofReasons.includes('proof lost: V5-12:352'))) throw new Error(`353: a lost proof must be named exactly (${r.lostProofReasons.join('; ')})`);
    if (!(r.scope.included === 2 && r.scope.excluded.length === 1 && /materially different workload: inputFixture/.test(r.scope.excluded[0].rationale))) throw new Error(`353: the requested scope must be reconciled before comparing (${JSON.stringify(r.scope.excluded)})`);
  });

  it(title('354', SENTENCES['354'], 'driven: measured improvement with equivalent semantics and direct operation references'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:354';
    expectRowIdentity('354', title('354', SENTENCES['354'], 'driven: measured improvement with equivalent semantics and direct operation references'), label);
    expectGapTie('354', label);
    const d = await primitiveDrive();
    const m = d.measuredRow;
    if (!(m.status === 'measured' && m.baselineMs > 0 && m.candidateMs > 0)) throw new Error(`354: the system improvement must be measured with real numbers (${JSON.stringify(m)})`);
    if (!(m.refs.join(',') === 'op:b40-prim-js-per-file,op:b40-prim-native-batch')) throw new Error(`354: both sides must carry the direct reference to the actual observed operation (${m.refs.join(',')})`);
    if (!(d.behaviorParity === true && d.failureParity === true)) throw new Error(`354: behavior and failure semantics must be equivalent (${JSON.stringify(d.failureProbes)})`);
    if (!(d.comparison.time.baselineRef === 'op:b40-prim-js-per-file' && d.comparison.time.candidateRef === 'op:b40-prim-native-batch')) throw new Error('354: the speed claim must keep the direct operation references');
  });

  it(title('355', SENTENCES['355'], 'driven: real case selection and result scope inspected before calling it verified'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:355';
    expectRowIdentity('355', title('355', SENTENCES['355'], 'driven: real case selection and result scope inspected before calling it verified'), label);
    expectGapTie('355', label);
    const d = await primitiveDrive();
    const r = d.reconciliation.scope;
    if (!(r.included === 2 && r.excluded.length === 1 && r.excluded[0].operationRef === 'op:b40-prim-other-scope')) throw new Error(`355: the real case selection must partition comparable from excluded runs (${JSON.stringify(r.excluded)})`);
    if (!(d.coveredFiles === 12)) throw new Error(`355: the result scope must name the real covered case count (${d.coveredFiles})`);
    if (!(d.failureProbes.nativeMissing === 'left-out' && d.failureProbes.nativeBig === 'null-too-large')) throw new Error(`355: the failure slots must be part of the inspected result scope (${JSON.stringify(d.failureProbes)})`);
  });

  it(title('356', SENTENCES['356'], 'driven: behavior matched to the baseline where the measured improvement is claimed'), { timeout: 300_000 }, async () => {
    const label = 'V5-12:356';
    expectRowIdentity('356', title('356', SENTENCES['356'], 'driven: behavior matched to the baseline where the measured improvement is claimed'), label);
    expectGapTie('356', label);
    const d = await primitiveDrive();
    if (d.behaviorParity !== true) throw new Error('356: the new path must match the baseline behavior on every covered file');
    if (!(d.failureParity === true && d.failureProbes.missingJs !== 'unexpected-digest')) throw new Error(`356: the failure semantics must match the documented baseline contract (${JSON.stringify(d.failureProbes)})`);
    if (!(d.comparison.time.status === 'measured' && d.comparison.fair === true)) throw new Error(`356: the improvement claim must rest on the measured fair comparison (${JSON.stringify(d.comparison)})`);
    if (d.totalsMs.js <= 0 || d.totalsMs.native <= 0) throw new Error(`356: both sides of the claimed improvement must be real measured totals (${JSON.stringify(d.totalsMs)})`);
  });
});
