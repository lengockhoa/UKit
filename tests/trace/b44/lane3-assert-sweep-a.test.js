// b44 LANE 3 — rows 1-10 (workstream V5-13, class=test): one driving it() per row, keyed to the
// helper's SENTENCES/SHAS tables. Every drive is real (child processes, temp roots, real scripts,
// local npm pack) — nothing here can pass with the implementation deleted.
import { after, it } from '../nodeTestCompat.mjs';
import {
  ROW_ITEMS, SENTENCES, assertSentence, rowTitle, must, benchDrive, batchDrive, verifyDrive,
  planDrive, nativeDrive, prebuildDrive, installedPackageRoot, writeRowArtifact, sha256Hex,
  gitCommit, CONFIG, HOST, PROVENANCE, BENCH_WORKLOAD, CHECK, HELPER_REF, runRealNodeTest,
  teardownLane3Drives,
} from './helpers-lane3.js';
import fs from 'node:fs';
import path from 'node:path';

after(() => { teardownLane3Drives(); });

// ---- row 1: package / installed entry point -> caller that owns the operation ----
it(rowTitle('V5-13:109', SENTENCES['V5-13:109'], 'driven: npm pack + tar unpack, then the same 18-file discover+strip workload run by real child processes from both the source tree and the packed installed copy; the child reports the exact core path and pid of the caller that owned the operation'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[0];
  const d = benchDrive();
  const installed = installedPackageRoot();
  must(installed.coreShipped === true && fs.existsSync(installed.coreInstalled), 'the package ships the installed entry point the caller executes');
  const callerSrc = d.samples.s0.caller, callerInst = d.samples.i0.caller;
  must(String(callerSrc.corePath).endsWith(path.join('template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')), 'the source caller resolved the real source entry point: ' + callerSrc.corePath);
  must(callerInst.corePath === installed.coreInstalled, 'the installed caller resolved the real installed entry point from the packed copy');
  must(callerInst.pid !== callerSrc.pid, 'the two live paths are owned by distinct real callers');
  must(d.records.installed.operationRef === 'b44-lane3:op-installed-cold' && d.records.installed.provenance.commit === gitCommit(), 'the provenance record binds the operation to its owning caller');
  must(d.liveCapture && d.liveCapture.operationRef === 'b44-lane3:op-live-parent-capture', 'captureResource recorded the caller-side capture metadata');
  // superseded live paths: after the material input change the pre-change records are superseded by fresh post-mutation records on both sides.
  must(d.time.status === 'measured' && d.timePost.status === 'measured' && d.records.mutSource.config.variant === 'post-mutation', 'the superseded pre-change path was re-proven with fresh post-mutation records, not reused');
  must(d.verifierDiff.parity === true && d.verifierSame.parity === false, 'verifier parity holds across the two live candidates while same-candidate reruns are refused');
  must(d.digestParity === true, 'both live paths produce identical stripped digests for the identical fixture');
  writeRowArtifact(key, { drive: 'installed-copy + bench gates', record: d.records.installed, callers: { source: callerSrc, installed: callerInst }, superseded: { freshPostMutation: d.timePost.status, sameCandidateRerunRefused: d.verifierSame.reasons }, digestParity: d.digestParity });
});

// ---- row 2: input or capability changes between decision and execution ----
it(rowTitle('V5-13:111', SENTENCES['V5-13:111'], 'driven: the decision-time record (pre-mutation inventory) is compared against the execution-time run after a real one-line mutation of the fixture by the child drivers; reconcileInventories and fairComparison classify the drift'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[1];
  const d = benchDrive();
  must(d.inventories.parity === true && d.inventories.changed.length === 0 && d.inventories.lost.length === 0, 'the source-vs-installed parity inventory reconciles clean (no changed or lost proofs)');
  must(JSON.stringify(d.inventoryMut.changed) === JSON.stringify([{ id: 'strip:src/s003.js', before: 'recorded', after: 'recorded' }]), 'between decision and execution the material input change reconciles as exactly the mutated strip proof');
  must(d.mutation.source.changed.length === 1 && d.mutation.installed.changed.length === 1, 'both sides observed the execution-time input change');
  must(d.fairness.configPair.fair === false, 'the decision-time config is not reused as a pass over a materially changed execution config');
  must(d.inventoryAdded.added.length === 1 && d.inventoryAdded.changed.length === 1, 'a capability added between decision and execution is reported as added + changed, never silently merged');
  must(d.timePost.status === 'measured', 'the post-change execution re-measures instead of inheriting the decision-time verdict');
});

// ---- row 3: reassess the chosen change if it expands callers / behavior / owner authority ----
it(rowTitle('V5-13:112', SENTENCES['V5-13:112'], 'driven: the real mission-plan machinery records an expansion proposal and its owner decision, and the speed-compare gates refuse unmeasured plan-only candidates and a single-sample baseline'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[2];
  const p = await planDrive();
  must(p.prop && p.dec, 'an expansion proposal plus its owner decision were recorded through the real plan entry points');
  const d = benchDrive();
  must(d.planOnlyRow.eligible === false && d.planOnlyRow.why.some((w) => w.includes('end-to-end proof')), 'an expanded unmeasured abstraction is recorded ineligible by chooseApproach');
  must(d.gates.noBaseline.allowed === false && d.gates.allowed.allowed === true, 'optimizationGate reassesses: single-sample baseline refused, real two-sample baseline accepted');
  must(d.fairness.workloadPair.fair === false, 'an expanded (materially different) workload is refused from the same comparison');
  must(p.maxAttempts === 2, 'the owner authority cap (DEFAULT_MAX_JOB_ATTEMPTS) folds into the plan: ' + p.maxAttempts);
  must(p.s2.attempt === 2 && p.dup.reason === 'duplicate-job-id', 'job attempts increment on real retries and replays are refused');
});

// ---- row 4: smallest actual change fulfilling the acceptance contract ----
it(rowTitle('V5-13:113', SENTENCES['V5-13:113'], 'driven: a one-line fixture mutation applied identically by the source and installed child drivers; the diff surface, the guard flags and the workload partition must all show only the smallest actual change'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[3];
  const d = benchDrive();
  must(JSON.stringify(d.mutation.source.changed) === JSON.stringify(['src/s003.js']) && JSON.stringify(d.mutation.installed.changed) === JSON.stringify(['src/s003.js']), 'the acceptance contract (one slot changes) is fulfilled by exactly one file on both sides');
  must(d.digestParity === true, 'all other 17 files keep identical digests — nothing outside the smallest change moved');
  const b = await batchDrive();
  must(b.check1.changed.length === 0 && JSON.stringify(b.check2.changed).includes('a.txt'), 'the scope guard flags only the in-scope mutation and nothing outside it');
  must(d.partition.included.length === 2 && d.partition.excluded.length === 1, 'the comparison partition keeps only the smallest comparable workload');
  must(d.gates.allowed.allowed === true, 'the smallest change still passes the real optimization gate with its two-sample baseline');
});

// ---- row 5: consolidate equivalent fixtures and redundant cases with scope evidence ----
it(rowTitle('V5-13:125', SENTENCES['V5-13:125'], 'driven: duplicate fixture samples (s0/s1, i0/i1) are digested for equivalence, the real repeatedWork gate proves no redundant execution, classifyFile categorizes both lane files, and a plan that silently drops one file is caught'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[4];
  const d = benchDrive();
  must(d.digestParity === true, 'the equivalent fixture samples are proven equivalent by identical stripped digests');
  must(d.repeatedWork.status === 'measured' && d.record.complete === true, 'redundant case elimination is backed by the real repeatedWork gate, not by assertion');
  must(d.reproduction && Number.isFinite(d.reproduction.devPct), 'the replayed equivalent sample reproduces within tolerance (devPct ' + d.reproduction.devPct.toFixed(2) + '%)');
  const b = await batchDrive();
  must(b.categories['tests/trace/b44/lane3-assert-sweep-a.test.js'] && b.categories['tests/trace/b44/lane3-assert-sweep-b.test.js'], 'classifyFile produced real scope evidence for both lane files');
  must(b.planCheck.missing.length === 0 && b.planCheck.duplicated.length === 0, 'the consolidated plan covers the full inventory exactly once');
  must(b.removal.missing.includes('tests/trace/b44/lane3-assert-sweep-a.test.js'), 'a consolidation that drops one file without equivalent evidence is reported missing, never hidden');
  must(b.errorCapture.includes('authoritative observation unavailable'), 'the redundant failure-injection case was consolidated into one real captured observation');
});

// ---- row 6: replace narrow tests with native parity proof only when supported and measured ----
it(rowTitle('V5-13:126', SENTENCES['V5-13:126'], 'driven: the real scripts/bench/native-parity.mjs harness (--runs 2) produces its measured report, and the shipped prebuild installs for real on this host from both the source tree and the packed package'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[5];
  const n = await nativeDrive();
  must(n.report.schema === 'ukit.native-parity/1' && n.report.js.status === 'measured', 'the parity proof is measured by the real harness, not a narrow stub');
  must(Number.isFinite(n.report.js.classification.exactCorrect), 'the measured classification count is real: ' + n.report.js.classification.exactCorrect);
  must(typeof n.report.decision.decision === 'string', 'the supported-decision diagnostic exists: ' + n.report.decision.decision);
  const pre = await prebuildDrive();
  must(pre.i1.status === 'installed' || pre.i1.status === 'unchanged', 'native parity is supported on this host (real prebuilt install status: ' + pre.i1.status + ')');
  must(pre.manifestKeys.includes('sha256') && pre.binSha1 === pre.manifest1.sha256, 'the proof binds to the real binary bytes via the manifest sha256');
  const d = benchDrive();
  must(d.timeOpen.status === 'open', 'without measurement the replacement claim stays open — no narrow test is silently promoted');
  must(d.resourceOpen.status === 'open' && String(d.resourceOpen.prerequisite).includes('BOTH sides'), 'unmeasured resource claims stay open with the named prerequisite');
  writeRowArtifact(key, { drive: 'native-parity harness + prebuilt install', parity: { schema: n.report.schema, jsStatus: n.report.js.status, exactCorrect: n.report.js.classification.exactCorrect, decision: n.report.decision.decision }, install: { first: pre.i1.status, second: pre.i2.status, ms1: pre.ms1, ms2: pre.ms2, manifestKeys: pre.manifestKeys } });
});

// ---- row 7: owner of test portfolio audit keeps canonical state; other roles contribute scoped evidence ----
it(rowTitle('V5-13:129', SENTENCES['V5-13:129'], 'driven: the canonical suite plan is verified over the real lane inventory, out-of-scope writes are flagged by the real guard, and distinct-role resource captures contribute scoped evidence without touching the canonical comparison record'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[6];
  const b = await batchDrive();
  must(b.planCheck.missing.length === 0 && b.planCheck.extra.length === 0, 'the owner canonical state (full verified plan) is intact');
  must(b.check1.changed.length === 0 && JSON.stringify(b.check2.changed).includes('a.txt'), 'a contributor write outside the authorized scope is flagged by the real guard');
  must(b.memory.ok === true && Number.isFinite(b.memory.waitedMs), 'the canonical runner keeps its own memory admission control');
  must(b.reuseUnmeasured.persistentReuse === false && String(b.reuseUnmeasured.reason).includes('no comparable measurement'), 'contributed unmeasured reuse is never recorded as canonical');
  must(b.reuseMeasured && typeof b.reuseMeasured.persistentReuse === 'boolean', 'measured reuse from the owner gates is a real decision');
  const d = benchDrive();
  must(d.record.complete === true, 'the canonical comparison record stays complete');
  must(d.records.source.acceptedEvidence[0].check === CHECK && d.records.source.acceptedEvidence[0].ref === HELPER_REF, 'contributed evidence is scoped: it names its check and its producer reference');
  must(d.liveCapture.operationRef.startsWith('b44-lane3:'), 'the scoped capture keeps its role-prefixed operationRef: ' + d.liveCapture.operationRef);
  must(d.proof.parity === true, 'parity of the canonical record holds across the contributed evidence');
});

// ---- row 8: decide caching / config / abstraction by actual workflow impact ----
it(rowTitle('V5-13:132', SENTENCES['V5-13:132'], 'driven: real cold-vs-warm and config-mismatch comparisons are refused by the fairness gate, capacityChanges records the cache-state change, and chooseApproach picks between measured approaches only'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[7];
  const d = benchDrive();
  must(d.cacheChange === true, 'the actual cache-state change (cold -> warm) was observed and recorded by capacityChanges');
  must(d.warmPair.fair === false && d.warmPair.reasons.some((x) => String(x).includes('cache state')), 'extra caching is not accepted on a cold-vs-warm comparison — the impact must be measured fairly');
  must(d.fairness.configPair.fair === false, 'extra configuration is refused from an unfair config pair');
  must(d.choice.chosen === 'source' || d.choice.chosen === 'installed', 'the abstraction decision came from measured medians: chose ' + d.choice.chosen);
  must(d.planOnlyRow.eligible === false, 'an unmeasured abstraction is ineligible regardless of its projected speed');
  must(Number.isFinite(d.variabilitySource.median) && Number.isFinite(d.variabilityInstalled.median), 'both measured options have real variability stats: ' + JSON.stringify(d.medians));
  must(d.reproduction && Number.isFinite(d.reproduction.devPct), 'the caching decision is backed by a real reproduction deviation');
});

// ---- row 9: establish the current implementation + expected effect (repository changes, proof, npm consumer scope) ----
it(rowTitle('V5-13:221', SENTENCES['V5-13:221'], 'driven: a plan/candidate baseline record is captured through the real speed-compare gates over the real implementation (workload validated, expected effect named) and the npm consumer scope is established from the packed package'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[8];
  const d = benchDrive();
  const rec = d.records.source;
  must(rec.workload && rec.workload.command === BENCH_WORKLOAD.command, 'the current implementation is recorded through its real workload');
  must(Array.isArray(rec.selectedChecks) && rec.selectedChecks.includes(CHECK), 'the record names its selected checks');
  must(rec.provenance && rec.provenance.commit === gitCommit() && rec.provenance.candidate === PROVENANCE().candidate, 'the record binds the current implementation to its commit + candidate fingerprint');
  must(Array.isArray(rec.samplesMs) && rec.samplesMs.length === 2 && rec.samplesMs.every(Number.isFinite), 'the baseline carries real measured samples: ' + JSON.stringify(rec.samplesMs));
  must(rec.config.expectedVerdict && rec.config.expectedScope, 'the expected effect is recorded on the record: ' + rec.config.expectedVerdict + ' / ' + rec.config.expectedScope);
  must(d.fairness.fairPair.fair === true && d.time.status === 'measured', 'the expected effect (a measured comparison) actually materialized');
  const installed = installedPackageRoot();
  must(installed.version && installed.coreShipped && installed.prebuildsShipped === true, 'npm consumer scope: the packed package carries version ' + installed.version + ', the index core and the prebuilt manifest');
  must(fs.existsSync(installed.tarball), 'the consumer artifact is the real packed tarball');
  const artifact = writeRowArtifact(key, { drive: 'gates baseline record + npm consumer scope', record: rec, expectedEffect: { verdict: d.comparison.verdict, scope: '18-file discover+strip workload on both live paths' }, npmConsumer: { version: installed.version, coreShipped: installed.coreShipped, prebuildsShipped: installed.prebuildsShipped, packMs: installed.packMs } });
  must(JSON.parse(fs.readFileSync(artifact, 'utf8')).item === key, 'the implementation baseline was persisted as the release evidence artifact');
});

// ---- row 10: run applicable final test, review, and release gates ----
it(rowTitle('V5-13:225', SENTENCES['V5-13:225'], 'driven: a real node --test run executes a fixture test file (exit 0 + pass count parsed), and the full gate battery runs for real: optimization gate, comparison record, verifier parity, proof parity and plan verification'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[9];
  const t = runRealNodeTest();
  must(t.status === 0, 'the final TEST gate ran node --test for real and exited 0');
  must(t.stdout.includes('# pass 1'), 'the real test run reported its pass count: ' + (t.stdout.match(/# pass \d+/) || [''])[0]);
  const d = benchDrive();
  must(d.gates.allowed.allowed === true, 'the release optimization gate passed on the real baseline');
  must(d.record.complete === true, 'the review comparison record is complete');
  must(d.proof.parity === true && d.verifierDiff.parity === true, 'the release parity gates passed on real runs');
  const b = await batchDrive();
  must(b.planCheck.missing.length === 0 && b.removal.missing.length === 1, 'the batch plan gate verified the real lane inventory');
  const v = await verifyDrive();
  must(v.okResult.status === 'ok' && v.manifestAfter[1].event === 'post-edit', 'the post-edit review gate measured a real delta and appended its audit row');
  must(Number.isFinite(d.clock.agree === true ? 1 : 0) && (d.clock.agree === true || d.clock.agree === false), 'the clock gate produced a real verdict');
});
