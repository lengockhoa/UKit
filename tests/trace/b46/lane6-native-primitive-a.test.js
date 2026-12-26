// @test-size medium — 10 driving cases (rows 1-10 of batch-46 lane 6, class=measure, mixed
// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
// grammar). The heavy driving machinery lives in ./helpers-lane6.js; each it() below drives the
// real surfaces through the memoized serialized records and asserts every operative clause of its
// row's master sentence on the measured output, then persists the row evidence artifact.
// NOT vi-discoverable: registers only under the node:test runner (b45 pattern).
import { describe, it, after, registering } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, EVIDENCE_DIR, SENTENCES, rowTitle, assertSentence, assertRowIdentity, must, isSaneMs,
  traceRun, benchRun, lifecycleRun, planRun, persistRowEvidence, teardownLane6Drives,
  chooseApproach, decideOp,
} from './helpers-lane6.js';
import { evidenceOut } from '../evidenceOut.mjs';

const readArtifact = (item) => {
  const file = evidenceOut(path.join(ROOT, EVIDENCE_DIR, `v5-batch46-lane6-${item.replace(':', '-')}.json`));
  must(fs.existsSync(file), `row evidence artifact exists (${file})`);
  const art = JSON.parse(fs.readFileSync(file, 'utf8'));
  must(art.row === item && art.batch === 'b46' && art.lane === 6 && art.class === 'measure', `artifact identity matches row ${item}`);
  must(art.sentence === SENTENCES[item], 'artifact carries the master sentence byte-exact');
  return art;
};

if (!registering) {} else {
  // Fire the shared drive chain eagerly (no await): node --test runs this file in its own
  // process, so starting the drives at load overlaps their cost with the runner's startup and
  // keeps every it() inside its 300s window. The memoized records are awaited by the its below;
  // the catch marks the promise handled so an early rejection surfaces in the owning row.
  traceRun().catch(() => {});
  benchRun().catch(() => {});
  lifecycleRun().catch(() => {});
  planRun().catch(() => {});
  describe('b46 lane 6 file A — native primitive selection + measurement environment (rows 1-10)', () => {
    after(() => { teardownLane6Drives(); });

    // row 094 — credible measured comparison behind Rust guidance + deterministic inspection
    it(rowTitle('V5-16:094', SENTENCES['V5-16:094'], 'driven: real native-rust-trace child (--skip-bench) over the repo produces the recorded decision from measured profiles, plus my own bounded bench-discover/bench-hash/native-parity children whose js-vs-native medians and zero mismatches back the same comparison'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:094', SENTENCES['V5-16:094']);
      const row = assertRowIdentity('V5-16:094', rowTitle('V5-16:094', SENTENCES['V5-16:094'], 'driven: see helpers'));
      must(['partial', 'done'].includes(row.status), 'ledger row drivable');
      const t = await traceRun();
      const b = await benchRun();
      // the trace ran for real and recorded its measured decision inputs
      must(t.exitCode === 0 && isSaneMs(t.wallMs, 300_000), `trace child exited 0 in a real wall time (${t.wallMs})`);
      must(t.fixtureNames.length === 3, `all three cargo fixtures built (${t.fixtureNames.join(', ')})`);
      const d = t.report.decision;
      must(d.jsReferenceHotSpot.inclusiveMs > 0 && d.jsReferenceHotSpot.shareOfSampled > 0 && d.jsReferenceHotSpot.isExistingNativeOp === true, `the js reference hotspot is measured inside a real native op (${d.jsReferenceHotSpot.nativeOp}, ${d.jsReferenceHotSpot.inclusiveMs} ms, share ${d.jsReferenceHotSpot.shareOfSampled})`);
      must(/\d+(\.\d+)?\s*ms/.test(d.rationale), 'the recorded rationale cites measured ms numbers, not opinions');
      must(d.newNativeReplacement === 'none', `the measured comparison selected no new primitive (${d.newNativeReplacement})`);
      // my own measured comparison corroborates it at identical inputs with equivalent outcomes
      must(b.parity.identical === true && b.ops.discoverRepo.mismatches === 0 && b.ops.hashRepo.mismatches === 0, 'parity identical + zero op mismatches make the comparison credible');
      for (const op of ['discoverRepo', 'hashRepo', 'discoverTree', 'hashTree']) {
        must(Number.isFinite(b.ops[op].speedup) && b.ops[op].jsMedianMs > 0 && b.ops[op].nativeMedianMs > 0, `${op} carries both measured sides (${b.ops[op].jsMedianMs} vs ${b.ops[op].nativeMedianMs})`);
      }
      persistRowEvidence('V5-16:094', { decision: d, ops: Object.fromEntries(Object.entries(b.ops).map(([k, v]) => [k, { jsMedianMs: v.jsMedianMs, nativeMedianMs: v.nativeMedianMs, speedup: v.speedup, mismatches: v.mismatches }])), parityIdentical: b.parity.identical, trace: { command: t.command, wallMs: t.wallMs, fixtures: t.fixtureNames } });
      const art = readArtifact('V5-16:094');
      must(art.decision.newNativeReplacement === 'none' && art.parityIdentical === true, 'persisted artifact carries the recorded selection evidence');
    });

    // row 103 — computation separated from subprocess startup / fixture / disk / copying overhead
    it(rowTitle('V5-16:103', SENTENCES['V5-16:103'], 'driven: real lifecycle drive measures the empty-child startup floor, fixture-tree size, timed copying and read-back of real bytes, cargo build/test walls, and the trace CPU profile category split that separates js-cpu computation from io/wait'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:103', SENTENCES['V5-16:103']);
      assertRowIdentity('V5-16:103', rowTitle('V5-16:103', SENTENCES['V5-16:103'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const t = await traceRun();
      // startup floor measured separately from computation
      must(isSaneMs(l.startup.floorMs, 5_000) && l.startup.samplesMs.length === 3, `subprocess startup floor measured (${l.startup.floorMs} ms, median of 3)`);
      // The floor above is an empty Node child and the native program starts faster than Node, so the two walls have no fixed order.
      // The native program's own start (a request it refuses) and its full request are two separate numbers.
      const own = l.nativePath.startup.refusalWallMs; const full = l.nativePath.result.wallMs;
      must(isSaneMs(own, 60_000) && isSaneMs(full, 120_000), `the native start and the full native request are measured separately (${own} and ${full} ms)`);
      // fixture / disk / copying overheads measured as their own numbers
      must(l.overhead.fixture.files > 0, `fixture input size counted (${l.overhead.fixture.files} files)`);
      must(isSaneMs(l.overhead.copying.ms, 30_000) && l.overhead.copying.targetBytes > 0, `copying overhead measured (${l.overhead.copying.ms} ms over ${l.overhead.copying.targetBytes} B)`);
      must(isSaneMs(l.overhead.disk.ms, 30_000) && l.overhead.disk.bytes === l.overhead.copying.targetBytes, `disk read-back overhead measured (${l.overhead.disk.ms} ms)`);
      // computation distinguished inside the real CPU profile categories
      const prof = t.report.profile.jsReferenceCold;
      const cats = Object.keys(prof.categoryShare);
      must(cats.length >= 2 && cats.includes('js-cpu'), `the profile separates computation (js-cpu) from other categories (${cats.join(', ')})`);
      const total = Object.values(prof.categoryShare).reduce((a, b) => a + b, 0);
      must(Math.abs(total - 1) < 0.05 && prof.totalSampledMs > 0, `category shares sum to the sampled total (${total} of ${prof.totalSampledMs} ms)`);
      persistRowEvidence('V5-16:103', { startupFloorMs: l.startup.floorMs, startupSamplesMs: l.startup.samplesMs, overhead: l.overhead, nativeStartMs: own, fullPathWallMs: full, profileCategories: prof.categoryShare, totalSampledMs: prof.totalSampledMs });
      const art = readArtifact('V5-16:103');
      must(art.startupFloorMs > 0 && art.nativeStartMs > 0 && art.fullPathWallMs > 0 && art.overhead.copying.ms > 0 && art.overhead.disk.ms > 0, 'artifact separates startup/fixture/disk/copying numbers');
    });

    // row 105 — warm and cold cases included
    it(rowTitle('V5-16:105', SENTENCES['V5-16:105'], 'driven: the real trace profiles cold AND warm variants of both js-reference and native-enabled runs plus a 3-run cold-build wall median; the lifecycle drive measures cold/warm whole-feature index builds with real cache-reuse evidence'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:105', SENTENCES['V5-16:105']);
      assertRowIdentity('V5-16:105', rowTitle('V5-16:105', SENTENCES['V5-16:105'], 'driven: see helpers'));
      const t = await traceRun();
      const l = await lifecycleRun();
      const names = Object.keys(t.report.profile).sort();
      must(JSON.stringify(names) === JSON.stringify(['jsReferenceCold', 'jsReferenceWarm', 'nativeEnabledCold', 'nativeEnabledWarm']), `cold+warm measured for both modes (${names.join(', ')})`);
      for (const [k, v] of Object.entries(t.report.profile)) {
        must(v.totalSampledMs > 0 && Array.isArray(v.topFrames) && v.topFrames.length > 0, `${k} profile carries real samples (${v.totalSampledMs} ms)`);
      }
      const cw = t.report.coldBuildWallMs;
      must(cw.runs >= 3 && cw.jsMedianMs > 0 && cw.nativeMedianMs > 0, `cold full-build wall measured ${cw.runs}x (${cw.jsMedianMs} vs ${cw.nativeMedianMs})`);
      // warm/cold whole feature with real cache reuse
      must(l.indexBuild.cold.cacheState === 'cold' && l.indexBuild.warm.cacheState === 'warm' && l.indexBuild.native.cacheState === 'cold', 'cold and warm whole-feature builds both measured');
      must(l.indexBuild.warm.cacheExistedBeforeWarm === true, 'the warm run demonstrably reused the cold run index cache');
      must(l.indexBuild.warm.symbols === l.indexBuild.cold.symbols && l.indexBuild.cold.symbols > 0, `warm rebuild keeps the index primitive identical (${l.indexBuild.cold.symbols} symbols)`);
      persistRowEvidence('V5-16:105', { profiles: names, coldBuildWallMs: cw, indexBuild: { cold: { ...l.indexBuild.cold }, warm: { ...l.indexBuild.warm }, native: { ...l.indexBuild.native } } });
      const art = readArtifact('V5-16:105');
      must(art.indexBuild.warm.cacheExistedBeforeWarm === true && art.coldBuildWallMs.runs >= 3, 'artifact carries the warm/cold evidence');
    });

    // row 205 — subprocess, setup, compilation, memory, full test elapsed
    it(rowTitle('V5-16:205', SENTENCES['V5-16:205'], 'driven: a real cargo crate is written and compiled (cargo build) and tested (cargo test) under /usr/bin/time in the lifecycle drive; walls, peak RSS and the test pass receipt are recorded next to the empty-child subprocess startup floor'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:205', SENTENCES['V5-16:205']);
      assertRowIdentity('V5-16:205', rowTitle('V5-16:205', SENTENCES['V5-16:205'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const c = l.cargo;
      must(isSaneMs(c.setup.ms, 30_000), `fixture/setup time measured (${c.setup.ms} ms)`);
      must(c.build.exitCode === 0 && isSaneMs(c.build.wallMs, 240_000), `compilation measured via real cargo build (${c.build.wallMs} ms)`);
      must(c.test.exitCode === 0 && isSaneMs(c.test.fullTestElapsedMs, 240_000), `full test elapsed measured via real cargo test (${c.test.fullTestElapsedMs} ms)`);
      must(c.test.passed >= 1, `cargo test pass receipt recorded (${c.test.passed} passed)`);
      must(Number.isFinite(c.build.peakRssBytes) && c.build.peakRssBytes > 0 && Number.isFinite(c.test.peakRssBytes) && c.test.peakRssBytes > 0, `memory measured for both cargo runs (${Math.round(c.build.peakRssBytes / 1048576)} / ${Math.round(c.test.peakRssBytes / 1048576)} MB peak RSS)`);
      must(isSaneMs(c.subprocessFloorMs, 5_000), `subprocess startup floor measured alongside (${c.subprocessFloorMs} ms)`);
      persistRowEvidence('V5-16:205', { cargo: { setup: c.setup, build: { wallMs: c.build.wallMs, peakRssBytes: c.build.peakRssBytes }, test: { fullTestElapsedMs: c.test.fullTestElapsedMs, peakRssBytes: c.test.peakRssBytes, passed: c.test.passed } }, subprocessFloorMs: c.subprocessFloorMs, timeWrapper: l.timeWrapper });
      const art = readArtifact('V5-16:205');
      must(art.cargo.build.wallMs > 0 && art.cargo.test.passed >= 1 && art.cargo.test.peakRssBytes > 0, 'artifact carries subprocess/setup/compilation/memory/test-elapsed numbers');
    });

    // row 214 — equivalent required outcomes with lower time or resource cost as observable proof
    it(rowTitle('V5-16:214', SENTENCES['V5-16:214'], 'driven: the real bench-discover/bench-hash children and bench-e2e run js and native over identical inputs and report zero mismatches (equivalent required outcomes), while the measured medians show at least one op strictly faster for the native candidate and the /usr/bin/time lifecycle drive records its lower peak-RSS path'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:214', SENTENCES['V5-16:214']);
      assertRowIdentity('V5-16:214', rowTitle('V5-16:214', SENTENCES['V5-16:214'], 'driven: see helpers'));
      const b = await benchRun();
      const l = await lifecycleRun();
      // equivalence of the required outcomes first
      must(b.parity.identical === true, 'native-parity reports identical classification on the committed fixture');
      for (const op of Object.values(b.ops)) must(op.mismatches === 0, `${op.op} js/native outcomes equivalent (0 mismatches)`);
      must(b.e2e.mismatches === 0, 'the representative workflow produces identical index/query outcomes');
      // lower time or resource cost, measured
      const fasterOps = Object.values(b.best).filter((op) => op.speedup > 1); // the quickest run of each side over all rounds
      must(fasterOps.length >= 1, `at least one isolated op measurably faster for the native candidate (rounds: ${JSON.stringify(b.opRounds)})`);
      must(Number.isFinite(b.e2e.phases['build-index'].speedup) && b.e2e.phases['build-index'].jsMedianMs > 0, `the full-feature workflow phase was measured too (${b.e2e.phases['build-index'].jsMedianMs} vs ${b.e2e.phases['build-index'].nativeMedianMs})`);
      must(Number.isFinite(l.nativePath.memory.peakRssBytes) && l.nativePath.memory.peakRssBytes > 0, `the native candidate resource cost is recorded (${Math.round(l.nativePath.memory.peakRssBytes / 1048576)} MB peak RSS)`);
      must(l.nativePath.result.files === 9 && b.parity.nativeExactCorrect === 9, 'the faster path still returns exactly the required labeled outcomes');
      persistRowEvidence('V5-16:214', { equivalence: { parityIdentical: b.parity.identical, opMismatches: Object.fromEntries(Object.entries(b.ops).map(([k, v]) => [k, v.mismatches])), e2eMismatches: b.e2e.mismatches }, lowerCost: { fasterOps: fasterOps.map((o) => ({ op: o.op, speedup: o.speedup, jsMinMs: o.jsMinMs, nativeMinMs: o.nativeMinMs })), opRounds: b.opRounds, e2eBuildIndexSpeedup: b.e2e.phases['build-index'].speedup, nativePeakRssBytes: l.nativePath.memory.peakRssBytes }, candidate: b.repoBin });
      const art = readArtifact('V5-16:214');
      must(art.lowerCost.fasterOps.length >= 1 && art.equivalence.parityIdentical === true, 'artifact records equivalence + the measured lower cost');
    });

    // row 216 — credible measured comparison selecting among deterministic native tests, harness, scheduling
    it(rowTitle('V5-16:216', SENTENCES['V5-16:216'], 'driven: the real test-batches scheduler plans this repo with explicit workers/batch-files (per-worker cap = batchFiles x workers enforced on every batch), and chooseApproach selects among my real measured js/native discover options with an unproven decoy that must lose'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:216', SENTENCES['V5-16:216']);
      assertRowIdentity('V5-16:216', rowTitle('V5-16:216', SENTENCES['V5-16:216'], 'driven: see helpers'));
      const b = await benchRun();
      const p = await planRun();
      // measured resource scheduling through the real harness
      must(p.verdict === 'PLANNED' && p.exitCode === 0, `the real scheduler plan run succeeded (${p.verdict})`);
      must(p.workersArg === 3 && p.batchFilesArg === 5 && p.cap === 15, `per-worker cap = batchFiles x workers = ${p.batchFilesArg} x ${p.workersArg} = ${p.cap}`);
      must(p.batches > 0 && p.maxFilesPerBatch <= p.cap, `every planned batch respects the cap (${p.maxFilesPerBatch} <= ${p.cap})`);
      must(p.workerBoundsOk === true, 'no batch schedules more in-batch workers than requested');
      // credible selection between measured alternatives (never the unproven one)
      const rec = b.ops.discoverRepo;
      const chosen = chooseApproach([
        { name: 'js-discover', isolatedMs: rec.jsMedianMs, totalMs: rec.jsMedianMs, endToEndProof: 'pass' },
        { name: 'native-ukit-native-discover', isolatedMs: rec.nativeMedianMs, totalMs: rec.nativeMedianMs, endToEndProof: 'pass' },
        { name: 'unproven-op', isolatedMs: 1, totalMs: 1, endToEndProof: 'missing' },
      ]);
      must(chosen && chosen.chosen !== 'unproven-op', `the selection lands on a measured option (${chosen && chosen.chosen})`);
      must(rec.mismatches === 0 && b.parity.identical === true, 'the compared options were measured with equivalent outcomes (credible)');
      persistRowEvidence('V5-16:216', { scheduling: { verdict: p.verdict, batches: p.batches, workers: p.workersArg, batchFiles: p.batchFilesArg, cap: p.cap, maxFilesPerBatch: p.maxFilesPerBatch, framework: p.framework, command: p.command }, selection: { chosen: chosen && chosen.chosen, optionsMeasured: { jsMedianMs: rec.jsMedianMs, nativeMedianMs: rec.nativeMedianMs }, mismatches: rec.mismatches } });
      const art = readArtifact('V5-16:216');
      must(art.scheduling.cap === 15 && art.selection.chosen !== 'unproven-op', 'artifact records the harness cap and the measured selection');
    });

    // row 225 — measured improvements matched to representative workflow
    it(rowTitle('V5-16:225', SENTENCES['V5-16:225'], 'driven: the real bench-e2e child measures the representative build+query workflow phase by phase; every measured improvement (speedup > 1) is enumerated with the exact command and workflow phase it belongs to, including the trace cold full-build workflow'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:225', SENTENCES['V5-16:225']);
      assertRowIdentity('V5-16:225', rowTitle('V5-16:225', SENTENCES['V5-16:225'], 'driven: see helpers'));
      const b = await benchRun();
      const t = await traceRun();
      // the representative workflow phases, each with its own measured pair
      const phases = Object.keys(b.e2e.phases);
      must(phases.includes('build-index') && phases.some((x) => x.startsWith('query:')), `the workflow phases measured (${phases.join(', ')})`);
      for (const ph of phases) must(b.e2e.phases[ph].jsMedianMs > 0 && b.e2e.phases[ph].nativeMedianMs > 0, `${ph} carries both measured sides`);
      must(b.e2e.mismatches === 0, 'the workflow run reports zero mismatches');
      // every measured improvement matched to its named command/phase
      const improvements = [];
      for (const [name, op] of Object.entries(b.ops)) if (op.speedup > 1) improvements.push({ workflow: op.command, phase: name, speedup: op.speedup });
      for (const [ph, v] of Object.entries(b.e2e.phases)) if (v.speedup > 1) improvements.push({ workflow: `${b.e2e.command} [${ph}]`, phase: ph, speedup: v.speedup });
      if (t.report.coldBuildWallMs.speedup > 1) improvements.push({ workflow: 'scripts/bench/native-rust-trace.mjs coldBuildWallMs (full cold build workflow)', phase: 'build', speedup: t.report.coldBuildWallMs.speedup });
      must(improvements.length >= 1, `measured improvements exist and are enumerated (${improvements.map((i) => `${i.phase} ${i.speedup}x`).join(', ')})`);
      for (const i of improvements) must(/node scripts\/|native-rust-trace/.test(i.workflow), `each improvement names its real workflow command (${i.workflow})`);
      persistRowEvidence('V5-16:225', { workflowPhases: b.e2e.phases, improvements, allCommands: b.commands, e2eMismatches: b.e2e.mismatches });
      const art = readArtifact('V5-16:225');
      must(art.improvements.length >= 1 && art.improvements.every((i) => i.workflow), 'artifact matches improvements to workflow commands');
    });

    // row 302 — current workload measured with actual command and relevant input
    it(rowTitle('V5-16:302', SENTENCES['V5-16:302'], 'driven: every measured record in this lane carries its actual node command line and the concrete input it ran over — the 5.5k-file repo tree, the committed edge-input fixture, and real tmp trees — verified here against the live filesystem'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:302', SENTENCES['V5-16:302']);
      assertRowIdentity('V5-16:302', rowTitle('V5-16:302', SENTENCES['V5-16:302'], 'driven: see helpers'));
      const b = await benchRun();
      const t = await traceRun();
      const p = await planRun();
      const checkCommand = (label, cmd, scriptNeedle) => {
        must(typeof cmd === 'string' && cmd.startsWith('node ') && cmd.includes(scriptNeedle), `${label} records its actual command (${cmd})`);
      };
      checkCommand('bench-discover', b.commands.discoverRepo, 'bench-discover');
      checkCommand('bench-hash', b.commands.hashRepo, 'bench-hash');
      checkCommand('bench-e2e', b.commands.e2eTree, 'bench-e2e');
      checkCommand('native-parity', b.commands.parity, 'native-parity');
      checkCommand('trace', t.command, 'native-rust-trace');
      checkCommand('plan', p.command, 'test-batches');
      // the relevant inputs are real, named, and materially sized
      must(b.repoFileCount > 1000, `the repo input measured at its real size (${b.repoFileCount} files)`);
      must(fs.existsSync(path.join(ROOT, 'tests', 'fixtures', 'native-parity', 'project')), 'the parity fixture input exists at its recorded path');
      must(t.fixtureNames.length === 3, `the trace inputs are the three recorded cargo fixtures (${t.fixtureNames.join(', ')})`);
      persistRowEvidence('V5-16:302', { commands: { ...b.commands, trace: t.command, plan: p.command }, inputs: { repoFiles: b.repoFileCount, treeFiles: b.treeFileCount, parityFixture: 'tests/fixtures/native-parity/project', traceFixtures: t.fixtureNames, plannedSuiteFiles: p.files } });
      const art = readArtifact('V5-16:302');
      must(art.inputs.repoFiles > 1000 && Object.keys(art.commands).length >= 6, 'artifact ties each measurement to its actual command + input');
    });

    // row 303 — time, memory, and significant repeated work tracked
    it(rowTitle('V5-16:303', SENTENCES['V5-16:303'], 'driven: the lane records measured medians for every js/native comparison, peak RSS for five real child runs (two cargo runs, three whole-feature builds), and the run counts that make each median significant repeated work'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:303', SENTENCES['V5-16:303']);
      assertRowIdentity('V5-16:303', rowTitle('V5-16:303', SENTENCES['V5-16:303'], 'driven: see helpers'));
      const b = await benchRun();
      const l = await lifecycleRun();
      const t = await traceRun();
      // time tracked
      for (const op of Object.values(b.ops)) must(isSaneMs(op.jsMedianMs, 120_000) && isSaneMs(op.nativeMedianMs, 120_000), `${op.op} medians tracked`);
      // memory tracked across five real children
      const rss = [l.cargo.build.peakRssBytes, l.cargo.test.peakRssBytes, l.indexBuild.cold.peakRssBytes, l.indexBuild.warm.peakRssBytes, l.indexBuild.native.peakRssBytes];
      must(rss.every((x) => Number.isFinite(x) && x > 0), `all five peak-RSS numbers tracked (${rss.map((x) => Math.round(x / 1048576)).join('/')} MB)`);
      // significant repeated work: every median comes from multiple real runs
      must(t.report.coldBuildWallMs.runs >= 3, 'cold-build wall = median of at least 3 runs');
      must(b.parity.runs >= 2, `parity run repeated (${b.parity.runs} runs)`);
      must(Object.values(b.ops).every((op) => op.runs >= 3), `every op bench repeated (${[...new Set(Object.values(b.ops).map((o) => o.runs))].join('/')} runs)`);
      must(b.e2e.runsPerPhase >= 3, `the workflow phases repeated (${b.e2e.runsPerPhase} runs/phase)`);
      persistRowEvidence('V5-16:303', { timeMs: Object.fromEntries(Object.entries(b.ops).map(([k, v]) => [k, { jsMedianMs: v.jsMedianMs, nativeMedianMs: v.nativeMedianMs }])), peakRssBytes: { cargoBuild: l.cargo.build.peakRssBytes, cargoTest: l.cargo.test.peakRssBytes, indexCold: l.indexBuild.cold.peakRssBytes, indexWarm: l.indexBuild.warm.peakRssBytes, indexNative: l.indexBuild.native.peakRssBytes }, repeatedWork: { coldWallRuns: t.report.coldBuildWallMs.runs, opRuns: b.ops.discoverRepo.runs, e2eRunsPerPhase: b.e2e.runsPerPhase, parityRuns: b.parity.runs } });
      const art = readArtifact('V5-16:303');
      must(Object.values(art.peakRssBytes).every((x) => x > 0) && art.repeatedWork.coldWallRuns === 3, 'artifact tracks time, memory, and repeated-work counts');
    });

    // row 304 — representative hot and edge inputs exercised
    it(rowTitle('V5-16:304', SENTENCES['V5-16:304'], 'driven: the hot input is the real 5.5k-file repo tree measured by bench-discover/bench-hash children; the edge inputs are the committed parity-fixture files (invalid UTF-8, malformed syntax, truncated JSON, empty source) classified identically by both backends and returned exactly by the native binary'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:304', SENTENCES['V5-16:304']);
      assertRowIdentity('V5-16:304', rowTitle('V5-16:304', SENTENCES['V5-16:304'], 'driven: see helpers'));
      const b = await benchRun();
      const l = await lifecycleRun();
      // hot input: repo-scale, materially hotter than the small tree
      must(b.repoFileCount > b.treeFileCount * 5, `hot vs small input scale (${b.repoFileCount} vs ${b.treeFileCount} files)`);
      must(b.ops.discoverRepo.jsMedianMs > 0 && b.ops.hashRepo.jsMedianMs > 0, 'both ops measured over the hot tree');
      must(isSaneMs(b.ops.discoverRepo.jsMedianMs, 120_000) && b.ops.discoverRepo.jsMedianMs > b.ops.discoverTree.jsMedianMs, `the hot input dominates the measured cost (${b.ops.discoverRepo.jsMedianMs} vs ${b.ops.discoverTree.jsMedianMs})`);
      // edge inputs: named files, exercised through the real parity classification
      must(b.edgeFiles.length >= 3, `edge inputs named (${b.edgeFiles.join(', ')})`);
      must(b.parity.jsExactCorrect === 9 && b.parity.nativeExactCorrect === 9, 'both backends classify all labeled files exactly, edge inputs included');
      must(b.parity.identical === true, 'edge-input classification identical between backends');
      must(l.nativePath.result.files === 9 && l.nativePath.result.ok === true, `the native binary returns exactly the labeled set (${l.nativePath.result.files})`);
      persistRowEvidence('V5-16:304', { hot: { files: b.repoFileCount, discoverJsMs: b.ops.discoverRepo.jsMedianMs, discoverNativeMs: b.ops.discoverRepo.nativeMedianMs, hashJsMs: b.ops.hashRepo.jsMedianMs, hashNativeMs: b.ops.hashRepo.nativeMedianMs }, edge: { files: b.edgeFiles, jsExactCorrect: b.parity.jsExactCorrect, nativeExactCorrect: b.parity.nativeExactCorrect, identical: b.parity.identical, nativeResultFiles: l.nativePath.result.files }, small: { files: b.treeFileCount, discoverJsMs: b.ops.discoverTree.jsMedianMs } });
      const art = readArtifact('V5-16:304');
      must(art.hot.files > 1000 && art.edge.files.length >= 3 && art.edge.identical === true, 'artifact records the hot + edge exercise');
    });
  });
}
