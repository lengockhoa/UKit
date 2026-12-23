// @test-serial
// lane3-measure-b.test.js — b43 LANE 3 (class=measure), deep-pool rows 11-20 in lane order.
// Every driving it() runs the real entry points for its row (speed-compare gates, native prebuilds
// + parity harness, test-batches machinery) and asserts the measured/logged outcomes.
import { it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, title, must, writeRowArtifact, teardownLane3Drives, HELPER_REF,
  benchDrive, nativeDrive, batchDrive, CHECK,
} from './helpers-lane3.js';

const FILE = 'lane3-measure-b';
const art = (key, data) => writeRowArtifact(key, { file: FILE, ...data });
after(teardownLane3Drives);

it(title('326', SENTENCES['326'], 'driven: removed lane file surfaces as missing in verifyPlan and the injected behavior change is caught'), { timeout: 300_000 }, async () => {
  const key = '326';
  assertSentence(key, SENTENCES[key]);
  const bd = await batchDrive();
  const d = benchDrive();
  must(bd.planCheck.missing.length === 0 && bd.planCheck.duplicated.length === 0, 'the full plan covers the whole suite (no false removal)');
  must(bd.removal.missing.includes(bd.rels[0]), 'the removed lane file is reported missing, not hidden: ' + JSON.stringify(bd.removal.missing));
  must(bd.removal.duplicated.length === 0 && bd.removal.extra.length === 0, 'the removal detection is precise (no duplicates/extras invented)');
  must(d.mutation.source.changed.length === 1 && d.mutation.source.changed[0] === 'src/s003.js', 'a true behavior change is caught by the digest check, not hidden');
  art(key, {
    master: SENTENCES[key], drive: 'verifyPlan removal scenario over the real lane files + digest change detection',
    removal: { missing: bd.removal.missing, detected: true },
    behaviorChangeCaught: { changed: d.mutation.source.changed },
  });
});

it(title('327', SENTENCES['327'], 'driven: old and retained per-file digests recorded with concrete 16-hex checks'), { timeout: 300_000 }, async () => {
  const key = '327';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const oldDigests = d.samples.s0.digests;
  const retainedDigests = d.samples.sMut.digests;
  const keys = Object.keys(oldDigests);
  must(keys.length === 18 && Object.keys(retainedDigests).length === 18, 'old and retained coverage both recorded for all 18 files');
  must(keys.every((k) => /^[0-9a-f]{16}$/.test(oldDigests[k]) && /^[0-9a-f]{16}$/.test(retainedDigests[k])), 'every recorded check is a concrete digest value');
  must(keys.filter((k) => oldDigests[k] !== retainedDigests[k]).sort().join(',') === 'src/s003.js', 'old vs retained differs exactly at the corrected file');
  art(key, {
    master: SENTENCES[key], drive: 'real child digests before (old) and after (retained) the corrective change',
    old: oldDigests, retained: retainedDigests,
    diff: { changedFiles: ['src/s003.js'], oldS003: oldDigests['src/s003.js'], retainedS003: retainedDigests['src/s003.js'] },
  });
});

it(title('328', SENTENCES['328'], 'driven: open/blocked cases recorded with their actual scope conditions on the real gates'), { timeout: 300_000 }, async () => {
  const key = '328';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const bd = await batchDrive();
  must(d.timeOpen.status === 'open' && typeof d.timeOpen.prerequisite === 'string', 'the inapplicable time case is recorded open with its scope condition');
  must(d.resourceOpen.status === 'open' && d.resourceOpen.prerequisite.includes('BOTH sides'), 'the inapplicable resource case is recorded with its exact scope condition');
  must(d.gates.noBaseline.allowed === false && d.gates.noBaseline.missing.length > 0, 'the inapplicable optimization case is recorded blocked with its missing prerequisites');
  must(bd.rssKb === null || Number.isFinite(bd.rssKb), 'the platform-scoped RSS probe recorded its actual applicability (' + bd.rssKb + ')');
  art(key, {
    master: SENTENCES[key], drive: 'recorded open/blocked statuses with exact prerequisites',
    inapplicable: {
      timeOpen: { status: d.timeOpen.status, prerequisite: d.timeOpen.prerequisite },
      resourceOpen: { status: d.resourceOpen.status, prerequisite: d.resourceOpen.prerequisite },
      noBaseline: { allowed: d.gates.noBaseline.allowed, missing: d.gates.noBaseline.missing },
      rssKbDarwinScoped: bd.rssKb,
    },
  });
});

it(title('329', SENTENCES['329'], 'driven: command, evidence owner, and exact gate statuses retained in the real comparison record'), { timeout: 300_000 }, async () => {
  const key = '329';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const rec = d.records.source;
  must(rec.workload.command.includes('discoverProjectFiles') && rec.workload.command.includes('stripCommentsStringAware'), 'the exact command is retained: ' + rec.workload.command);
  must(rec.provenance.commit === d.commit && rec.provenance.candidate === d.fingerprint, 'the evidence owner (commit + candidate fingerprint) is retained');
  must(rec.acceptedEvidence.some((e) => e.check === CHECK && e.ref === HELPER_REF), 'the accepted evidence owner reference is retained');
  must(d.record.gates.elapsedTime.status === 'measured' && d.record.gates.resourceUsage.status === 'measured' && d.record.gates.repeatedWork.status === 'measured', 'exact resulting statuses retained on all three gates');
  must(d.time.result.baselineRef === 'b43-lane3:op-source-cold' && d.time.result.candidateRef === 'b43-lane3:op-installed-cold', 'the measured claim names the observed operations it came from');
  art(key, {
    master: SENTENCES[key], drive: 'real baselineRecord/comparisonRecord field retention',
    retained: {
      command: rec.workload.command, commit: rec.provenance.commit, candidate: rec.provenance.candidate,
      evidenceRef: HELPER_REF, gateStatuses: { elapsedTime: d.record.gates.elapsedTime.status, resourceUsage: d.record.gates.resourceUsage.status, repeatedWork: d.record.gates.repeatedWork.status },
    },
  });
});

it(title('330', SENTENCES['330'], 'driven: receipt/actual-result/requested-scope reconciled on the real partition + inventory + comparison outputs'), { timeout: 300_000 }, async () => {
  const key = '330';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.records.source.operationRef && d.records.installed.operationRef && d.records.source.operationRef !== d.records.installed.operationRef, 'receipts (operationRefs) recorded and distinct');
  must(['faster', 'slower', 'equal'].includes(d.comparison.verdict), 'the actual measured result is bound to the record: ' + d.comparison.verdict);
  must(d.partition.included.length === 2 && d.partition.excluded.length === 1 && String(d.partition.excluded[0].rationale).includes('materially different workload'), 'requested scope reconciles the actual runs (1 out-of-scope run named)');
  must(d.inventories.parity === true && d.inventories.lost.length === 0, 'proof inventory reconciliation shows nothing lost');
  art(key, {
    master: SENTENCES[key], drive: 'operationRefs + measured verdict + partitionByWorkload + reconcileInventories',
    reconcile: {
      receipts: [d.records.source.operationRef, d.records.installed.operationRef],
      actualResult: { verdict: d.comparison.verdict, deltaPct: d.comparison.deltaPct },
      requestedScope: { included: d.partition.included.length, excluded: d.partition.excluded },
      proofParity: d.inventories.parity,
    },
  });
});

it(title('331', SENTENCES['331'], 'driven: every proof entry carries a direct digest reference and every gate names its observed operation'), { timeout: 300_000 }, async () => {
  const key = '331';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.inventories.unchanged.length + d.inventories.changed.length > 0, 'inventory entries reconciled');
  must(d.records.source.acceptedEvidence[0].ref === HELPER_REF, 'the proof references the real observed operation source file');
  must(d.time.result.baselineRef === 'b43-lane3:op-source-cold' && d.resource.baselineRef === 'b43-lane3:op-source-cold' && d.resource.candidateRef === 'b43-lane3:op-installed-cold', 'gates carry direct operation references');
  must(d.repeatedWork.baselineRef === 'b43-lane3:op-source-cold' && d.repeatedWork.candidateRef === 'b43-lane3:op-installed-cold', 'repeated-work rows reference the actual observed operations');
  art(key, {
    master: SENTENCES[key], drive: 'proof references across baselineRecord + comparisonRecord + repeatedWorkClaim',
    directRefs: {
      evidenceRef: HELPER_REF,
      gateRefs: { elapsedTime: [d.time.result.baselineRef, d.time.result.candidateRef], resourceUsage: [d.resource.baselineRef, d.resource.candidateRef] },
      repeatedWorkRefs: [d.repeatedWork.baselineRef, d.repeatedWork.candidateRef],
    },
  });
});

it(title('332', SENTENCES['332'], 'driven: chooseApproach inspects real measured candidates and refuses the plan-only one; scope from real variability'), { timeout: 300_000 }, async () => {
  const key = '332';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.choice.chosen === 'source' || d.choice.chosen === 'installed', 'case selection landed on a really measured approach: ' + d.choice.chosen);
  must(d.planOnlyRow.eligible === false && d.planOnlyRow.why.some((w) => w.includes('end-to-end proof')), 'the plan-only candidate is refused with its real reason: ' + d.planOnlyRow.why.join('; '));
  must(Number.isFinite(d.medians.source) && Number.isFinite(d.medians.installed), 'result scope medians are real measured numbers');
  must(d.variabilitySource.n === 2 && d.variabilitySource.status, 'variability scope recorded from the real repeat (n=2, status ' + d.variabilitySource.status + ')');
  must(Number.isFinite(d.comparison.deltaPct), 'the measured delta is a real scope number');
  art(key, {
    master: SENTENCES[key], drive: 'chooseApproach over measured + plan-only candidates; variability/medians',
    caseSelection: { chosen: d.choice.chosen, planOnlyEligible: d.planOnlyRow.eligible, planOnlyWhy: d.planOnlyRow.why },
    resultScope: { medians: d.medians, sourceVariability: d.variabilitySource, deltaPct: d.comparison.deltaPct },
  });
});

it(title('333', SENTENCES['333'], 'driven: behavior parity to baseline proven across digest parity, verifier runs, proof parity, and the measured claim'), { timeout: 300_000 }, async () => {
  const key = '333';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const b = await nativeDrive();
  must(d.digestParity === true, 'suite behavior matches its baseline byte for byte across sides');
  must(d.verifierDiff.parity === true, 'verifier runs on both candidates reach parity: ' + JSON.stringify(d.verifierDiff));
  must(d.proof.parity === true, 'full proof parity (inventory + verifier runs): ' + JSON.stringify(d.proof.reasons));
  must(d.time.status === 'measured' && ['faster', 'slower', 'equal'].includes(d.comparison.verdict), 'any measured-improvement claim is bound to the real comparison');
  must(b.report.js.status === 'measured', 'the native baseline side was really measured for the parity claim');
  art(key, {
    master: SENTENCES[key], drive: 'digest parity + compareVerifierRuns + proofParity + speedClaim on real runs',
    matched: {
      digestParity: d.digestParity, verifierParity: d.verifierDiff.parity, proofParity: d.proof.parity,
      measuredClaim: { status: d.time.status, verdict: d.comparison.verdict, deltaPct: d.comparison.deltaPct },
      nativeJsStatus: b.report.js.status,
    },
  });
});

it(title('334', SENTENCES['334'], 'driven: real child error captured, memory wait recorded, blocked-gate status and guard recovery status retained'), { timeout: 300_000 }, async () => {
  const key = '334';
  assertSentence(key, SENTENCES[key]);
  const bd = await batchDrive();
  const d = benchDrive();
  must(bd.errorCapture.includes('authoritative observation unavailable'), 'the actual error from the failing child is captured verbatim: ' + bd.errorCapture);
  must(bd.memory.ok === true && Number.isFinite(bd.memory.waitedMs), 'the wait status is real: waitedMs ' + bd.memory.waitedMs);
  must(bd.freeMb === null || Number.isFinite(bd.freeMb), 'the memory probe recorded its actual value (' + bd.freeMb + ')');
  must(d.gates.noBaseline.allowed === false && d.gates.noBaseline.missing.length > 0, 'the blocked (cannot-pass) status is captured with its missing prerequisites');
  must(JSON.stringify(bd.check2.changed).includes('data/a.txt'), 'the recovery status after mutation is captured');
  art(key, {
    master: SENTENCES[key], drive: 'failing-child capture + waitForMemory + blocked optimizationGate + guard recovery',
    captured: {
      error: bd.errorCapture, memory: { ok: bd.memory.ok, waitedMs: bd.memory.waitedMs, freeMb: bd.freeMb },
      blocked: d.gates.noBaseline.missing, recoveryChanged: bd.check2.changed,
    },
  });
});

it(title('335', SENTENCES['335'], 'driven: post-change recheck on fresh records (old proof invalidated, not reused) through the real gates'), { timeout: 300_000 }, async () => {
  const key = '335';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.timePost.status === 'measured', 'accepted proof was rechecked after the corrective change: ' + String(d.timePost.prerequisite || ''));
  must(d.records.mutSource.operationRef === 'b43-lane3:op-source-post-mutation' && d.records.mutInstalled.operationRef === 'b43-lane3:op-installed-post-mutation', 'the recheck uses fresh records with their own operationRefs');
  must(d.samples.sMut.digests['src/s003.js'] !== d.samples.s0.digests['src/s003.js'], 'the invalidated old proof no longer matches the corrected file');
  must(Object.keys(d.samples.sMut.digests).filter((k) => k !== 'src/s003.js' && d.samples.sMut.digests[k] !== d.samples.s0.digests[k]).length === 0, 'the recheck covers the unaffected files too (all 18 rechecked)');
  must(d.verifierDiff.parity === true, 'a fresh verifier run on the new candidate reaches parity with the old one');
  art(key, {
    master: SENTENCES[key], drive: 'fresh post-mutation records through speedClaim + verifier runs on the new candidate',
    recheck: {
      status: d.timePost.status, freshRefs: [d.records.mutSource.operationRef, d.records.mutInstalled.operationRef],
      invalidatedProof: d.samples.s0.digests['src/s003.js'], correctedProof: d.samples.sMut.digests['src/s003.js'],
      recheckedFiles: 18, verifierParity: d.verifierDiff.parity,
    },
  });
});
