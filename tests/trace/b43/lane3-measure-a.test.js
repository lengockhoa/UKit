// @test-serial
// lane3-measure-a.test.js — b43 LANE 3 (class=measure), deep-pool rows 1-10 in lane order.
// Every driving it() runs the real entry points for its row (speed-compare gates, native prebuilds
// + parity harness, test-batches machinery) and asserts the measured/logged outcomes.
import { it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SENTENCES, assertSentence, title, must, writeRowArtifact, teardownLane3Drives,
  benchDrive, nativeDrive, batchDrive, SURFACES, HELPER_REF,
} from './helpers-lane3.js';

const FILE = 'lane3-measure-a';
const art = (key, data) => writeRowArtifact(key, { file: FILE, ...data });
after(teardownLane3Drives);

it(title('314', SENTENCES['314'], 'driven: material-input change reevaluated on the real speed-compare gates (fresh post-mutation records vs reused pre-mutation ones)'), { timeout: 300_000 }, async () => {
  const key = '314';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.installed.coreShipped === true, 'one active canonical owner: the installed side is the packed copy of the same source implementation');
  must(d.digestParity === true, 'both sides run the same canonical behavior before the change');
  must(JSON.stringify(d.mutation.source.changed) === JSON.stringify(['src/s003.js']) && JSON.stringify(d.mutation.installed.changed) === JSON.stringify(['src/s003.js']), 'the ordinary update mutates exactly the one intended fixture file on both sides');
  must(d.comparisonPost.verdict && ['faster', 'slower', 'equal'].includes(d.comparisonPost.verdict), 'the comparison was reevaluated after the material input change: ' + JSON.stringify(d.comparisonPost));
  must(d.timePost.status === 'measured', 'post-change recheck measured on fresh records: ' + String(d.timePost.prerequisite || ''));
  must(d.records.mutSource.operationRef === 'b43-lane3:op-source-post-mutation' && d.records.source.operationRef === 'b43-lane3:op-source-cold', 'the recheck uses fresh records, not the invalidated pre-change record');
  art(key, {
    master: SENTENCES[key], drive: 'speed-compare gates over real discover+strip children; pre/post mutation comparison',
    canonicalOwner: { coreShipped: d.installed.coreShipped, installedVersion: d.installed.version, digestParity: d.digestParity },
    mutation: d.mutation, preVerdict: d.comparison.verdict, postVerdict: d.comparisonPost.verdict,
    recheck: { status: d.timePost.status, baselineRef: d.timePost.result.baselineRef, candidateRef: d.timePost.result.candidateRef },
  });
});

it(title('315', SENTENCES['315'], 'driven: unobserved claims stay open with named prerequisites on the real speed-compare gates while the observed one closes'), { timeout: 300_000 }, async () => {
  const key = '315';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(d.timeOpen.status === 'open' && String(d.timeOpen.prerequisite).includes('comparable baseline'), 'a claimed effect with no captured baseline stays open: ' + JSON.stringify(d.timeOpen));
  must(!('result' in d.timeOpen) && !('verdict' in d.timeOpen), 'the open claim carries no fabricated measured verdict');
  must(d.resourceOpen.status === 'open' && String(d.resourceOpen.prerequisite).includes('BOTH sides'), 'a resource effect with no captured sides stays open with its named prerequisite');
  must(d.verifierSame.parity === false && d.verifierSame.reasons.includes('both runs are on the same candidate'), 'a re-verified same-candidate run is refused as evidence');
  must(d.time.status === 'measured' && d.record.complete === true, 'once the authoritative result IS observed the gates close as measured, not open');
  art(key, {
    master: SENTENCES[key], drive: 'negative controls on real speedClaim/resourceClaim/compareVerifierRuns + the measured close-out',
    openClaims: { time: { status: d.timeOpen.status, prerequisite: d.timeOpen.prerequisite }, resource: { status: d.resourceOpen.status, prerequisite: d.resourceOpen.prerequisite } },
    refused: { verifierSame: d.verifierSame },
    closed: { timeStatus: d.time.status, recordComplete: d.record.complete },
  });
});

it(title('316', SENTENCES['316'], 'driven: real native-parity report + child bench diagnostics parsed back from disk as the user-facing result'), { timeout: 300_000 }, async () => {
  const key = '316';
  assertSentence(key, SENTENCES[key]);
  const b = await nativeDrive();
  const d = benchDrive();
  must(b.report.schema === 'ukit.native-parity/1' && b.report.js.status === 'measured', 'the parity harness produced its real user-facing diagnostic');
  must(Number.isFinite(b.report.js.classification.exactCorrect), 'the diagnostic carries a real measured classification: ' + JSON.stringify(b.report.js.classification));
  must(typeof b.report.decision.decision === 'string' && typeof b.report.decision.reason === 'string', 'the supported decision diagnostic is present and readable: ' + b.report.decision.decision);
  must(d.samples.s0.commentsLeft === 0 && d.samples.s0.codePreserved === 18, 'the updater/live-path result itself is usable (no comments left, code preserved)');
  must(b.parityMs > 0 && b.install.status && b.pkgManifest.sha256, 'the harness timings and install statuses are real recorded diagnostics');
  art(key, {
    master: SENTENCES[key], drive: 'native-parity --runs 2 report from disk + bench child diagnostics',
    diagnostic: { schema: b.report.schema, jsStatus: b.report.js.status, exactCorrect: b.report.js.classification.exactCorrect, decision: b.report.decision },
    usableResult: { commentsLeft: d.samples.s0.commentsLeft, codePreserved: d.samples.s0.codePreserved, discovered: d.samples.s0.discovered },
    parityMs: b.parityMs, prebuildManifestSha256Match: b.pkgBinSha === b.pkgManifest.sha256,
  });
});

it(title('317', SENTENCES['317'], 'driven: real child processes in their own temp HOMEs with the 18-file fixture and the authorized guard policy'), { timeout: 300_000 }, async () => {
  const key = '317';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const bd = await batchDrive();
  const s = [d.samples.s0, d.samples.s1, d.samples.i0, d.samples.i1];
  must(new Set(s.map((c) => c.roots.home)).size === 4, 'each sample ran in its own isolated temp-HOME runtime boundary');
  must(new Set(s.map((c) => c.roots.root)).size === 4, 'each sample had its own fixture root');
  must(s.every((c) => c.files === 18 && c.discovered === 18), 'the intended 18-file fixture was exercised every run');
  must(s.every((c) => c.node === process.version), 'each child recorded the real runtime it ran on');
  must(bd.check1.changed.length === 0, 'the authorized guard policy sees a clean scoped fixture before mutation');
  art(key, {
    master: SENTENCES[key], drive: 'six spawned bench children (own HOME/root each) + guard-scoped fixture policy',
    boundary: { distinctHomes: 4, distinctRoots: 4, node: process.version },
    fixture: { files: d.samples.s0.files, discovered: d.samples.s0.discovered },
    policy: { guardCleanBeforeMutation: bd.check1.changed.length === 0, guardRoots: bd.check1.roots },
  });
});

it(title('318', SENTENCES['318'], 'driven: scoped mutation fixture, real gate failure injection, and guard/memory recovery on the real tooling'), { timeout: 300_000 }, async () => {
  const key = '318';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const bd = await batchDrive();
  must(d.mutation.source.changed.length === 1 && d.mutation.source.changed[0] === 'src/s003.js', 'the mutation fixture is scoped to exactly one authorized file');
  must(d.gates.noBaseline.allowed === false && d.gates.noBottleneck.allowed === false, 'real failure injection: both invalid optimization requests are refused');
  must(bd.errorCapture.includes('authoritative observation unavailable'), 'the injected child failure was captured as a real error status');
  must(JSON.stringify(bd.check2.changed).includes('data/a.txt') && !JSON.stringify(bd.check2.changed).includes('keep.txt'), 'recovery probe flags the mutated file and nothing outside the authorized scope');
  must(bd.memory.ok === true && Number.isFinite(bd.memory.waitedMs), 'the wait/recovery path returned a real status');
  art(key, {
    master: SENTENCES[key], drive: 'scoped mutation + optimizationGate refusals + failing-child capture + guard recovery',
    mutation: { scopedTo: d.mutation.source.changed },
    failureInjection: { noBaselineAllowed: d.gates.noBaseline.allowed, noBottleneckAllowed: d.gates.noBottleneck.allowed, injectedError: bd.errorCapture },
    recovery: { guardChanged: bd.check2.changed, memoryOk: bd.memory.ok, waitedMs: bd.memory.waitedMs },
  });
});

it(title('319', SENTENCES['319'], 'driven: open prerequisites kept visible (never a pass) on the real speed-compare + test-batches gates'), { timeout: 300_000 }, async () => {
  const key = '319';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const bd = await batchDrive();
  must(d.timeOpen.status === 'open' && String(d.timeOpen.prerequisite).includes('comparable baseline'), 'missing observation stays visible: ' + d.timeOpen.prerequisite);
  must(d.resourceOpen.status === 'open' && !('metrics' in d.resourceOpen), 'no invented resource metrics on an open claim');
  must(String(d.gates.noBaseline.missing[0]).includes('reproducible baseline'), 'the blocked optimization names its exact prerequisite: ' + d.gates.noBaseline.missing[0]);
  must(d.notAccepted.verdict === 'not-accepted', 'a candidate without accepted evidence is never recorded as a win: ' + JSON.stringify(d.notAccepted.reasons));
  must(bd.reuseUnmeasured.persistentReuse === false && String(bd.reuseUnmeasured.reason).includes('no comparable measurement'), 'an unmeasured reuse decision stays unverified, never a pass');
  art(key, {
    master: SENTENCES[key], drive: 'open-gate prerequisites + not-accepted candidate + unmeasured reuse decision',
    visible: {
      timeOpen: d.timeOpen, resourceOpenPrerequisite: d.resourceOpen.prerequisite,
      noBaselineMissing: d.gates.noBaseline.missing, notAccepted: d.notAccepted.verdict,
      reuseUnmeasured: bd.reuseUnmeasured.reason,
    },
  });
});

it(title('320', SENTENCES['320'], 'driven: post-mutation children prove unaffected state stays usable on both live paths'), { timeout: 300_000 }, async () => {
  const key = '320';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  for (const c of [d.samples.sMut, d.samples.iMut]) {
    must(c.commentsLeft === 0 && c.codePreserved === 18 && c.discovered === 18, 'unaffected state remains fully usable after the material input change (' + c.side + ')');
  }
  must(JSON.stringify(d.mutation.source.changed) === JSON.stringify(['src/s003.js']) && JSON.stringify(d.mutation.installed.changed) === JSON.stringify(['src/s003.js']), 'every unaffected slot kept its exact pre-change digest on both sides');
  must(d.comparisonPost.verdict && ['faster', 'slower', 'equal'].includes(d.comparisonPost.verdict), 'the post-change pipeline still measures a real verdict');
  art(key, {
    master: SENTENCES[key], drive: 'mutated 18-file fixture rerun on source + installed sides',
    unaffected: { commentsLeft: 0, codePreserved: 18, changedSlots: { source: d.mutation.source.changed, installed: d.mutation.installed.changed } },
    postVerdict: d.comparisonPost.verdict,
  });
});

it(title('322', SENTENCES['322'], 'driven: duplicate fixture runs (second sample) show identical covered behavior on both sides'), { timeout: 300_000 }, async () => {
  const key = '322';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  must(JSON.stringify(d.samples.s0.digests) === JSON.stringify(d.samples.s1.digests), 'the duplicate source-side case covers equivalent behavior');
  must(JSON.stringify(d.samples.i0.digests) === JSON.stringify(d.samples.i1.digests), 'the duplicate installed-side case covers equivalent behavior');
  must(d.digestParity === true, 'all four base samples (2x2 duplicate matrix) behave identically');
  must(d.repeatedWork.status === 'measured' && d.repeatedWork.rows.every((r) => r.delta === 0), 'the duplicate case did not add repeated work: ' + JSON.stringify(d.repeatedWork.totals));
  art(key, {
    master: SENTENCES[key], drive: 'duplicate sample runs s0/s1 + i0/i1 through real children; repeatedWorkClaim',
    duplicate: { sourceDuplicateEqual: true, installedDuplicateEqual: true, crossSideParity: d.digestParity },
    repeatedWork: { status: d.repeatedWork.status, totals: d.repeatedWork.totals, verdict: d.repeatedWork.verdict },
  });
});

it(title('324', SENTENCES['324'], 'driven: buildInventory/planBatches/verifyPlan over the real lane files + packed package paths'), { timeout: 300_000 }, async () => {
  const key = '324';
  assertSentence(key, SENTENCES[key]);
  const bd = await batchDrive();
  const d = benchDrive();
  must(bd.inventory.files.length === 2 && bd.inventory.files.includes(bd.rels[0]) && bd.inventory.files.includes(bd.rels[1]), 'the remaining suite inventory covers both lane files');
  must(bd.planCheck.missing.length === 0 && bd.planCheck.duplicated.length === 0 && bd.planCheck.extra.length === 0, 'verifyPlan shows the plan covers the whole intended suite');
  must(bd.batches.length >= 1, 'the plan produced real batches');
  must(d.installed.coreShipped === true && d.installed.prebuildsShipped === true, 'the intended package paths ship (index-core + prebuilds manifest)');
  for (const p of [SURFACES.speedCompare, SURFACES.nativeParity, SURFACES.testBatches, SURFACES.indexCore]) {
    must(fs.existsSync(p), 'the intended command path exists: ' + path.relative(process.cwd(), p));
  }
  art(key, {
    master: SENTENCES[key], drive: 'test-batches inventory/plan/verify over lane files + packed package path checks',
    suite: { files: bd.inventory.files, batches: bd.batches.length, planCheck: bd.planCheck },
    packagePaths: { coreShipped: d.installed.coreShipped, prebuildsShipped: d.installed.prebuildsShipped, installedVersion: d.installed.version },
    commandPaths: ['scripts/bench/speed-compare.mjs', 'scripts/bench/native-parity.mjs', '.claude/ukit/index/test-batches.mjs', 'template_project/.claude/ukit/index/lib/index-core.mjs'],
  });
});

it(title('325', SENTENCES['325'], 'driven: workload-scope partition + per-path proof inventories + per-file classification (scope, not counts)'), { timeout: 300_000 }, async () => {
  const key = '325';
  assertSentence(key, SENTENCES[key]);
  const d = benchDrive();
  const bd = await batchDrive();
  must(d.partition.included.length === 2 && d.partition.excluded.length === 1, 'runs are partitioned by required workload scope, not by count');
  must(String(d.partition.excluded[0].rationale).includes('materially different workload'), 'the excluded run names its scope rationale: ' + d.partition.excluded[0].rationale);
  must(d.inventories.parity === true && d.inventories.unchanged.length === 19, 'coverage scope reconciled per proof path (19 paths), not just totals');
  must(typeof bd.categories[bd.rels[0]] === 'string' && typeof bd.categories[bd.rels[1]] === 'string', 'per-file scope classification recorded for both lane files');
  must(d.fairness.workloadPair.fair === false, 'the scope mismatch is refused even though the file/test counts match');
  art(key, {
    master: SENTENCES[key], drive: 'partitionByWorkload + reconcileInventories + classifyFile',
    scope: { included: d.partition.included.length, excluded: d.partition.excluded, unchangedProofPaths: d.inventories.unchanged.length, categories: bd.categories },
    fairnessRefusal: d.fairness.workloadPair.reasons,
  });
});
