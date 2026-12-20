// @test-size medium
// V5-13 lane 6 — measured comparisons, workstream: test resource controls (rows 150..160).
// Measure class: every case runs the REAL measured comparison the sentence names — the shipped
// claim/allocation gates plus one memoized real drive shared by the rows (b38 lane-5 shape).
import { afterAll, describe, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, resourceControlsDrive, teardownLane6Drives, title,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-13 lane 6 — test resource controls (measured)', () => {
  it(title('150', 'driven: live capture plus every ownership-protection refusal on the real gates, with legitimate custom settings honored along the real allocation'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:150';
    expectRowIdentity('150', title('150', 'driven: live capture plus every ownership-protection refusal on the real gates, with legitimate custom settings honored along the real allocation'), label);
    expectGapTie('150', label);
    const d = await resourceControlsDrive();
    if (!(Number.isFinite(d.liveCapture.peakRssBytes) && d.liveCapture.peakRssBytes > 0)) throw new Error('150: the live capture must record real positive resource usage');
    if (d.protections.brokenUsage !== 'process.resourceUsage() fields missing') throw new Error(`150: broken usage refusal drifted: ${d.protections.brokenUsage}`);
    if (d.protections.badField !== 'resource field peakRssBytes must be a measured non-negative number') throw new Error(`150: bad field refusal drifted: ${d.protections.badField}`);
    if (!d.protections.unselectedEvidence.includes('accepted evidence for unselected check(s): contributor-side-channel')) throw new Error(`150: unselected-evidence refusal drifted: ${d.protections.unselectedEvidence}`);
    if (!d.protections.noProvenance.includes('provenance needs commit and sha256 candidate fingerprint')) throw new Error(`150: provenance refusal drifted: ${d.protections.noProvenance}`);
    if (!d.protections.missingSide.includes('capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides')) throw new Error(`150: missing-side prerequisite drifted: ${d.protections.missingSide}`);
    if (!/resource usage not measured on every side: cpuSystemMs/.test(d.protections.halfMeasured)) throw new Error(`150: half-measured prerequisite drifted: ${d.protections.halfMeasured}`);
    if (!(d.customSettings.strictRefused.ok === false && d.customSettings.strictRefused.freeMb === 60 && d.customSettings.customLenient.ok === true && d.customSettings.customLenient.freeMb === 60)) throw new Error('150: the identical allocation state must refuse under the strict threshold and pass under the custom threshold');
    if (!(d.customSettings.customRefused.ok === false && d.customSettings.customRefused.waitedMs === 40)) throw new Error('150: the exhausted custom gate must honor maxWaitMs and report the real reading');
    if (!(d.customSettings.noGate.ok === true && d.customSettings.noGate.waitedMs === 0)) throw new Error('150: the no-gate allocation must be the trivial pass');
    if (!(d.customSettings.waitedRow.status === 'measured' && d.customSettings.waitedRow.baseline.value > 0)) throw new Error('150: the gated-vs-ungated wait row must be measured with a real waitedMs');
    if (!(Number.isFinite(d.customSettings.realProbeMb) && d.customSettings.realProbeMb > 0 && d.customSettings.injectedProbe === 3072)) throw new Error('150: the memory probe must work on the real host and fall back to os.freemem()');
    if (!(d.customSettings.timeMarkers.bsd === 1234 && d.customSettings.timeMarkers.gnu === 2048 * 1024 && d.customSettings.timeMarkers.missing === null)) throw new Error('150: the time -l/-v RSS markers must parse with real values and null on a missing marker');
  });

  it(title('152', 'driven: the four record fields are real and consistent for one actual allocation run'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:152';
    expectRowIdentity('152', title('152', 'driven: the four record fields are real and consistent for one actual allocation run'), label);
    expectGapTie('152', label);
    const d = await resourceControlsDrive();
    const f = d.fourField;
    if (!(f.trigger.operationRef === f.returnValue.capture.operationRef && f.trigger.probeInvocations === 3)) throw new Error(`152: the trigger must name the real operation it gated (${JSON.stringify(f.trigger)})`);
    if (!(f.input.criticalFreeMb === 25 && f.input.probeReadingsMb.join(',') === '10,20,30')) throw new Error(`152: the input representation must be the real probe sequence (${JSON.stringify(f.input)})`);
    if (!(f.returnValue.ok === true && f.returnValue.freeMb === 30 && Number.isFinite(f.returnValue.capture.peakRssBytes) && f.returnValue.capture.peakRssBytes > 0)) throw new Error(`152: the return value must be the real allocation result with real usage (${JSON.stringify(f.returnValue)})`);
    if (!(f.sideEffects.probeCalls === 3 && f.sideEffects.sleepsBetweenPolls === 2 && f.sideEffects.elapsedWallMs >= 0)) throw new Error(`152: the side effects must be the real counts of the run (${JSON.stringify(f.sideEffects)})`);
  });

  it(title('154', 'driven: decisions bound to candidate fingerprints, re-measured under a changed candidate, binding enforced before use'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:154';
    expectRowIdentity('154', title('154', 'driven: decisions bound to candidate fingerprints, re-measured under a changed candidate, binding enforced before use'), label);
    expectGapTie('154', label);
    const d = await resourceControlsDrive();
    const b = d.candidateBinding;
    if (!(b.fpA && b.fpB && b.fpA !== b.fpB && b.fpA.length === 64 && b.fpB.length === 64)) throw new Error('154: both decisions must bind real distinct candidate fingerprints');
    if (!(b.candASamples.every((x) => x === 40) && b.candBSamples.every((x) => x === 80))) throw new Error(`154: the changed-candidate re-run must really re-measure (A ${JSON.stringify(b.candASamples)} vs B ${JSON.stringify(b.candBSamples)})`);
    if (!(b.verifierNoFpReasons.includes('baseline verifier run has no candidate fingerprint'))) throw new Error(`154: a verifier run with no candidate fingerprint must be refused: ${JSON.stringify(b.verifierNoFpReasons)}`);
    if (!(b.sameCandidateReasons.includes('both runs are on the same candidate'))) throw new Error(`154: a same-candidate before/after pair must be refused: ${JSON.stringify(b.sameCandidateReasons)}`);
    if (!(b.partitionExcluded.length === 1 && /materially different workload/.test(b.partitionExcluded[0].rationale))) throw new Error(`154: the out-of-scope run must be excluded with its rationale: ${JSON.stringify(b.partitionExcluded)}`);
  });

  it(title('155', 'driven: the real per-unit vs batched subprocess scheduling comparison selects the measured winner'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:155';
    expectRowIdentity('155', title('155', 'driven: the real per-unit vs batched subprocess scheduling comparison selects the measured winner'), label);
    expectGapTie('155', label);
    const d = await resourceControlsDrive();
    const s = d.scheduling;
    if (!s.digestsEqual) throw new Error('155: both primitives must produce identical digests over the equivalent workload');
    if (!(s.counts['per-unit'].subprocessSpawns === 6 && s.counts['per-unit'].unitsProcessed === 6 && s.counts.batched.subprocessSpawns === 1 && s.counts.batched.unitsProcessed === 6)) throw new Error(`155: the drivers must count their real primitives (${JSON.stringify(s.counts)})`);
    if (!(s.time.status === 'measured' && Number.isFinite(s.time.deltaPct))) throw new Error(`155: the elapsed-time gate must be measured (${s.time.status})`);
    if (!(s.record.complete === true)) throw new Error('155: the scheduling comparison record must be complete (all three gates measured)');
    const expected = s.totalsMs.batched < s.totalsMs['per-unit'] ? 'subprocess-batched' : 'subprocess-per-unit';
    if (s.choice.chosen !== expected) throw new Error(`155: the recorded decision must follow the measured totals (chose ${s.choice.chosen}, totals ${JSON.stringify(s.totalsMs)})`);
    if (!(s.refusedChoice.chosen === expected && s.refusedChoice.looksFaster.includes('looks-faster'))) throw new Error(`155: the faster-looking primitive without end-to-end proof must be refused (choice ${JSON.stringify(s.refusedChoice)})`);
    if (!s.refusedChoice.rows.find((r) => r.name === 'looks-faster').why.some((w) => /end-to-end proof/.test(w))) throw new Error('155: the refusal must name the missing end-to-end proof');
    const loser = expected === 'subprocess-batched' ? 'subprocess-per-unit' : 'subprocess-batched';
    if (!s.choice.rows.find((r) => r.name === loser).why.some((w) => /^slower end to end \(/.test(w))) throw new Error('155: the loser must carry the concrete slower-end-to-end observation');
  });

  it(title('156', 'driven: the installed-adapter status ledger from a real npm pack, every part explicit'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:156';
    expectRowIdentity('156', title('156', 'driven: the installed-adapter status ledger from a real npm pack, every part explicit'), label);
    expectGapTie('156', label);
    const d = await resourceControlsDrive();
    const e = d.installedAdapter;
    if (e.length !== 4) throw new Error(`156: the ledger must cover the four parts (${e.length})`);
    if (!e.every((x) => typeof x.status === 'string' && x.status.length > 0)) throw new Error('156: every part must carry an explicit status');
    if (e.filter((x) => x.status === 'executed-in-installed-copy').length !== 3) throw new Error(`156: the three shipped gates must really execute in the installed copy (${JSON.stringify(e.map((x) => x.status))})`);
    const maintainer = e.find((x) => x.name === 'maintainer batch runner');
    if (!(maintainer && maintainer.status === 'not-shipped-in-installed-package' && /maintainer-tree only/.test(maintainer.reason))) throw new Error(`156: the unobservable part must keep its clear status (${JSON.stringify(maintainer)})`);
  });

  it(title('157', 'driven: required validation resolves before each downstream effect on the measured chain'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:157';
    expectRowIdentity('157', title('157', 'driven: required validation resolves before each downstream effect on the measured chain'), label);
    expectGapTie('157', label);
    const d = await resourceControlsDrive();
    const v = d.validationPlacement;
    if (v.order.join(',') !== 'capture-resource,resource-record,resource-claim') throw new Error(`157: the measured chain must order validation before effect (${v.order.join(',')})`);
    if (v.refusalBeforeRecord !== 'resource field peakRssBytes must be a measured non-negative number') throw new Error(`157: the placement refusal must carry the exact condition (${v.refusalBeforeRecord})`);
    if (!/resource usage not measured on every side: cpuSystemMs/.test(v.lateClaimPrerequisite)) throw new Error(`157: the late-validation counter-shape must be caught only downstream (${v.lateClaimPrerequisite})`);
  });

  it(title('158', 'driven: unchanged evidence reuses its recorded findings; changed evidence re-measures'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:158';
    expectRowIdentity('158', title('158', 'driven: unchanged evidence reuses its recorded findings; changed evidence re-measures'), label);
    expectGapTie('158', label);
    const d = await resourceControlsDrive();
    const r = d.reuse;
    if (!(r.runCount === 2 && r.reusedIdentical)) throw new Error(`158: unchanged evidence must reuse the byte-identical record with no second measurement (runCount ${r.runCount}, identical ${r.reusedIdentical})`);
    if (!(r.changedRunOperationRef && r.changedRunOperationRef !== r.firstRun.operationRef)) throw new Error('158: changed evidence must re-measure under a fresh operationRef');
    if (!/not >=20% faster/.test(r.reuseUnprovenReason)) throw new Error(`158: the shipped reuse gate must refuse an unproven reuse (${r.reuseUnprovenReason})`);
    if (r.reuseProven !== true) throw new Error('158: the shipped reuse gate must allow a measurably faster, order-independent reuse');
  });

  it(title('159', 'driven: requirement and scope references retained across a real allocation change'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:159';
    expectRowIdentity('159', title('159', 'driven: requirement and scope references retained across a real allocation change'), label);
    expectGapTie('159', label);
    const d = await resourceControlsDrive();
    const r = d.requirementScope;
    if (!(r.requirementRef.startsWith('requirement V5-13:159') && r.scopeRef.includes('speed-compare.mjs') && r.scopeRef.includes('test-batches.mjs'))) throw new Error(`159: the explicit references must be real (${r.requirementRef} | ${r.scopeRef})`);
    if (!(r.variantA.allocation !== r.variantB.allocation && JSON.stringify(r.variantA.samplesMs) !== JSON.stringify(r.variantB.samplesMs))) throw new Error('159: the allocation change must be real (different setting and different measured samples)');
  });

  it(title('160', 'driven: owner keeps canonical state; contributor evidence scoped through the owner API'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:160';
    expectRowIdentity('160', title('160', 'driven: owner keeps canonical state; contributor evidence scoped through the owner API'), label);
    expectGapTie('160', label);
    const d = await resourceControlsDrive();
    const o = d.ownership;
    if (!(o.ownerFp.length === 64 && o.canonicalOperationRef)) throw new Error('160: the owner must mint the canonical state under its own identity');
    if (!o.refusedContributor.includes('accepted evidence for unselected check(s): contributor-side-channel')) throw new Error(`160: the out-of-scope contributor evidence must be refused (${o.refusedContributor})`);
    if (!(o.contributorAccepted.startsWith('contributor:'))) throw new Error(`160: scoped contributor evidence must ride as accepted evidence (${o.contributorAccepted})`);
    if (!(o.attribution.baselineRef && o.attribution.candidateRef && o.attribution.rowRefs.every((x) => x))) throw new Error(`160: the attribution chain must survive claim and row (${JSON.stringify(o.attribution)})`);
  });
});
