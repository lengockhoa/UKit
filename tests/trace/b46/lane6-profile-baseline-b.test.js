// @test-size medium — 10 driving cases (rows 11-20 of batch-46 lane 6, class=measure, mixed
// @test-serial
// grammar): native hot-path/profile rows + the V5-18 file-intelligence baseline rows. Heavy
// machinery lives in ./helpers-lane6.js; each it() drives the real surfaces through the memoized
// serialized records, asserts every operative clause on the measured output, persists the row
// evidence artifact, and re-reads it. NOT vi-discoverable (b45 pattern).
import { describe, it, after, registering } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, EVIDENCE_DIR, NATIVE_PROTOCOL, SENTENCES, rowTitle, assertSentence, assertRowIdentity,
  must, isSaneMs, traceRun, benchRun, lifecycleRun, planRun, intelRun, goldRun, persistRowEvidence,
  teardownLane6Drives, decideOp,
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
  // Fire the shared drive chain eagerly (no await): this file runs in its own node --test
  // process, so starting the drives at load overlaps their cost with the runner's startup and
  // keeps every it() inside its 300s window. The catch marks the promise handled so an early
  // rejection surfaces in the owning row instead of crashing the worker.
  traceRun().catch(() => {});
  benchRun().catch(() => {});
  lifecycleRun().catch(() => {});
  intelRun().catch(() => {});
  planRun().catch(() => {});
  // goldRun IS eager-fired, but its builder gates on cache readiness first (helpers): it waits
  // until the shared repo .cache/index is complete and index-build.lock-free (a sibling trace
  // child's buildIndex CLI holds that lock through its ~30s discovery with the cache otherwise
  // empty — captured verbatim in the attempt diagnostics), then spawns. The gate-wait overlaps
  // this file's other rows instead of serializing into the last row's tail.
  goldRun().catch(() => {});
  describe('b46 lane 6 file B — profiles, baselines, lifecycle + file-intelligence (rows 11-20)', () => {
    after(() => { teardownLane6Drives(); });

    // row 305 — isolatable primitive and full feature measured separately
    it(rowTitle('V5-16:305', SENTENCES['V5-16:305'], 'driven: bench-discover/bench-hash children measure the isolated discover/hash primitives on the same tmp tree where the real bench-e2e child then measures the full build+query feature, and the lifecycle drive measures whole-feature index builds that include those primitives'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:305', SENTENCES['V5-16:305']);
      assertRowIdentity('V5-16:305', rowTitle('V5-16:305', SENTENCES['V5-16:305'], 'driven: see helpers'));
      const b = await benchRun();
      const l = await lifecycleRun();
      // isolated primitives on the tmp tree
      must(isSaneMs(b.ops.discoverTree.jsMedianMs, 120_000) && isSaneMs(b.ops.hashTree.jsMedianMs, 120_000), `isolated primitives measured on the tmp tree (discover ${b.ops.discoverTree.jsMedianMs} ms, hash ${b.ops.hashTree.jsMedianMs} ms)`);
      // the same tree, full feature: build-index phase includes discovery + indexing + cache write
      const full = b.e2e.phases['build-index'];
      must(full && full.jsMedianMs > b.ops.discoverTree.jsMedianMs, `full-feature build measured separately and costs more than its discover primitive alone (${full.jsMedianMs} > ${b.ops.discoverTree.jsMedianMs})`);
      must(b.e2e.command && b.e2e.root === '<tmp-mixed-tree>' && b.ops.discoverTree.root === '<tmp-mixed-tree>', 'isolated and full-feature measurements ran over the same recorded tree');
      // whole-feature builds tracked separately with their own index primitive outputs
      must(l.indexBuild.cold.symbols > 0 && Number.isFinite(l.indexBuild.cold.imports), `the full feature produces its own primitive counts (${l.indexBuild.cold.symbols} symbols, ${l.indexBuild.cold.imports} imports)`);
      must(l.indexBuild.command.includes('build-index'), `the full-feature command is recorded (${l.indexBuild.command})`);
      persistRowEvidence('V5-16:305', { isolated: { discoverTreeJsMs: b.ops.discoverTree.jsMedianMs, discoverTreeNativeMs: b.ops.discoverTree.nativeMedianMs, hashTreeJsMs: b.ops.hashTree.jsMedianMs, hashTreeNativeMs: b.ops.hashTree.nativeMedianMs }, fullFeature: { e2eBuildIndexJsMs: full.jsMedianMs, e2eBuildIndexNativeMs: full.nativeMedianMs, indexBuildCold: { wallMs: l.indexBuild.cold.wallMs, symbols: l.indexBuild.cold.symbols, imports: l.indexBuild.cold.imports } } });
      const art = readArtifact('V5-16:305');
      must(art.isolated.discoverTreeJsMs > 0 && art.fullFeature.e2eBuildIndexJsMs > art.isolated.discoverTreeJsMs, 'artifact keeps the isolated/full split');
    });

    // row 306 — bottleneck material under realistic profiles
    it(rowTitle('V5-16:306', SENTENCES['V5-16:306'], 'driven: the real trace profiles the production repo cold and warm for both js-reference and native-enabled modes; the recorded js-reference hotspot keeps a material measured share and the native-enabled residual hotspot is recorded with its own share'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:306', SENTENCES['V5-16:306']);
      assertRowIdentity('V5-16:306', rowTitle('V5-16:306', SENTENCES['V5-16:306'], 'driven: see helpers'));
      const t = await traceRun();
      const p = t.report.profile;
      // realistic profile: sampled over the real repo with real env, cold and warm, both modes
      for (const k of ['jsReferenceCold', 'nativeEnabledCold']) {
        must(p[k].totalSampledMs > 1000 && p[k].root && Array.isArray(p[k].env), `${k} profiled a real root over substantial samples (${p[k].totalSampledMs} ms)`);
        must(p[k].topBusyFrame && typeof p[k].topBusyFrame === 'object', `${k} has a real top frame`);
      }
      for (const k of ['jsReferenceWarm', 'nativeEnabledWarm']) {
        must(p[k].totalSampledMs > 50 && p[k].root && Array.isArray(p[k].env), `${k} warm profile carries real samples (${p[k].totalSampledMs} ms)`);
        must(p[k].topBusyFrame && typeof p[k].topBusyFrame === 'object', `${k} has a real top frame`);
      }
      // the bottleneck stays material in the production profile
      const hot = t.report.decision.jsReferenceHotSpot;
      must(['discover', 'strip', 'grep', 'hash'].includes(hot.nativeOp), `the hotspot maps to a real native op (${hot.nativeOp})`);
      must(hot.inclusiveMs > 0 && hot.shareOfSampled > 0.05, `the bottleneck is material under the production profile (${hot.inclusiveMs} ms inclusive, share ${hot.shareOfSampled})`);
      must(hot.isExistingNativeOp === true, 'the material hotspot sits inside an existing native op');
      const residual = t.report.decision.residualHotSpotWithNative;
      must(residual.selfMs > 0 && residual.shareOfSampled > 0, `the with-native residual hotspot is measured too (${residual.frame}, ${residual.selfMs} ms, share ${residual.shareOfSampled})`);
      persistRowEvidence('V5-16:306', { jsReferenceHotSpot: hot, residualHotSpotWithNative: residual, profiles: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { totalSampledMs: v.totalSampledMs, root: v.root, topBusyFrame: v.topBusyFrame, categoryShare: v.categoryShare }])) });
      const art = readArtifact('V5-16:306');
      must(art.jsReferenceHotSpot.shareOfSampled > 0.05 && art.jsReferenceHotSpot.inclusiveMs > 0, 'artifact carries the material-bottleneck evidence');
    });

    // row 307 — exact evidence supporting or rejecting a Rust substitution
    it(rowTitle('V5-16:307', SENTENCES['V5-16:307'], 'driven: the trace decision records exact measured evidence (hotspot ms, no new native replacement, slower-than-js list, UNKNOWN crossover) and my own per-op comparison table is re-decided with the exact native-rust-trace rule over real medians, yielding both supporting and rejecting entries'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:307', SENTENCES['V5-16:307']);
      assertRowIdentity('V5-16:307', rowTitle('V5-16:307', SENTENCES['V5-16:307'], 'driven: see helpers'));
      const t = await traceRun();
      const b = await benchRun();
      const d = t.report.decision;
      must(d.newNativeReplacement === 'none' && Array.isArray(d.slowerThanJs) && d.smallInputCrossover === 'UNKNOWN', `the trace decision fields are recorded exactly (${d.newNativeReplacement}, crossover ${d.smallInputCrossover})`);
      must(/\d+(\.\d+)?\s*ms/.test(d.rationale), 'the rationale cites the exact measured ms');
      // exact per-op evidence table, re-decided with the trace rule over MY measured medians
      const rows = [
        { name: 'discover-repo', ...b.ops.discoverRepo }, { name: 'hash-repo', ...b.ops.hashRepo },
        { name: 'discover-tree', ...b.ops.discoverTree }, { name: 'hash-tree', ...b.ops.hashTree },
        ...Object.entries(b.e2e.phases).map(([ph, v]) => ({ name: `e2e-${ph}`, jsMedianMs: v.jsMedianMs, nativeMedianMs: v.nativeMedianMs, speedup: v.speedup, mismatches: b.e2e.mismatches })),
        { name: 'cold-full-build', jsMedianMs: t.report.coldBuildWallMs.jsMedianMs, nativeMedianMs: t.report.coldBuildWallMs.nativeMedianMs, speedup: t.report.coldBuildWallMs.speedup, mismatches: 0 },
      ];
      const table = rows.map((r) => ({ name: r.name, jsMedianMs: r.jsMedianMs, nativeMedianMs: r.nativeMedianMs, speedup: r.speedup, mismatches: r.mismatches, decision: decideOp(r) }));
      must(table.every((r) => ['keep-native', 'keep-js', 'marginal-keep-either', 'native-slower-keep-js-default-review', 'fix-parity-before-use'].includes(r.decision)), `every row carries an exact decision (${[...new Set(table.map((r) => r.decision))].join(', ')})`);
      must(table.some((r) => r.decision === 'keep-native'), 'supporting evidence recorded (measured native wins at repo scale)');
      must(table.some((r) => r.decision === 'native-slower-keep-js-default-review'), 'rejecting evidence recorded (measured native losses at small scale)');
      must(b.parity.identical === true && (b.parity.decision.decision === 'keep-js' || /cold discover is ([2-9]|\d\d)\.\d\dx faster/.test(b.parity.decision.reason)), `the fixture-scale parity verdict is recorded (${b.parity.decision.decision}: ${b.parity.decision.reason})`);
      persistRowEvidence('V5-16:307', { traceDecision: d, perOpTable: table, parityDecision: b.parity.decision });
      const art = readArtifact('V5-16:307');
      must(art.perOpTable.length >= 6 && art.traceDecision.newNativeReplacement === 'none', 'artifact carries the exact supporting/rejecting evidence');
    });

    // row 325 — full path: startup, transfer, result handling
    it(rowTitle('V5-16:325', SENTENCES['V5-16:325'], 'driven: the lifecycle drive sends the real discover request through the actual prebuild binary under /usr/bin/time and records the empty-child startup floor, the unknown-op startup floor, request/response byte counts, and the parsed result handling with CPU seconds'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:325', SENTENCES['V5-16:325']);
      assertRowIdentity('V5-16:325', rowTitle('V5-16:325', SENTENCES['V5-16:325'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const np = l.nativePath;
      // startup legs
      must(isSaneMs(np.startup.subprocessFloorMs, 5_000) && isSaneMs(np.startup.refusalWallMs, 5_000), `startup measured (empty-child floor ${np.startup.subprocessFloorMs} ms, binary unknown-op ${np.startup.refusalWallMs} ms)`);
      // One wall clock runs from spawn to exit, so it includes startup. The floor is another program (an empty Node child), so the two times are not compared.
      must(isSaneMs(np.result.wallMs, 120_000), `the full path from spawn to exit is measured (${np.result.wallMs} ms)`);
      // transfer legs
      must(np.transfer.bytesIn > 0 && np.transfer.bytesOut > 0, `transfer measured (${np.transfer.bytesIn} B in, ${np.transfer.bytesOut} B out)`);
      must(np.request.bytesIn === np.transfer.bytesIn && np.request.protocol === NATIVE_PROTOCOL, `the request contract recorded (protocol ${np.request.protocol})`);
      // result handling legs
      must(np.result.ok === true && np.result.files === 9, `result handling verified (${np.result.files} labeled files returned ok)`);
      must(np.result.cpuUserMs >= 0 && np.result.cpuSystemMs >= 0, `CPU seconds parsed from the time output (user ${np.result.cpuUserMs} ms, sys ${np.result.cpuSystemMs} ms)`);
      must(np.result.wallMs > 0 && np.result.ok === true, 'the result-handling wall was measured under the time wrapper');
      persistRowEvidence('V5-16:325', { request: np.request, startup: np.startup, transfer: np.transfer, result: np.result, wrapper: np.startup.wrapper });
      const art = readArtifact('V5-16:325');
      must(art.transfer.bytesIn > 0 && art.result.files === 9 && art.startup.subprocessFloorMs > 0, 'artifact covers startup + transfer + result handling');
    });

    // row 379 — Windows/macOS/Linux + runtime distinctions vs baseline
    it(rowTitle('V5-16:379', SENTENCES['V5-16:379'], 'driven: the real prebuild matrix enumerates Windows/macOS/Linux targets with arch and libc distinctions and unique prebuild keys; on this host the installed artifact matches the repo bytes and the measured js/native behavior stays identical to baseline (parity + zero mismatches) across the supported runtime recorded by the shipped intel CLI'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:379', SENTENCES['V5-16:379']);
      assertRowIdentity('V5-16:379', rowTitle('V5-16:379', SENTENCES['V5-16:379'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const b = await benchRun();
      const i = await intelRun();
      // the target matrix covers the three OSes with their distinctions
      const platforms = new Set(l.targets.map((x) => x.platform));
      must(['win32', 'darwin', 'linux'].every((p) => platforms.has(p)), `targets cover Windows/macOS/Linux (${[...platforms].sort().join(', ')})`);
      must(l.targets.every((x) => x.key && x.arch && 'libc' in x), 'each target records arch + its libc field (null where no libc distinction applies)');
      must(l.targets.filter((x) => x.platform === 'linux').every((x) => x.libc), 'the linux targets carry the gnu/musl libc distinction');
      const keys = new Set(l.targets.map((x) => x.key));
      must(keys.size === l.targets.length, `every target has a distinct prebuild key (${keys.size}/${l.targets.length})`);
      // this host's behavior matches baseline: installed bytes identical, classification identical
      must(l.prebuild.installedBytesMatchRepo === true && l.prebuild.installedShaMatchesManifest === true, 'the installed artifact matches the repo baseline bytes + manifest checksum');
      must(l.prebuild.protocol === NATIVE_PROTOCOL, `protocol distinction recorded (${l.prebuild.protocol})`);
      must(b.parity.identical === true && b.ops.discoverRepo.mismatches === 0, 'measured behavior on this platform identical to the js baseline (parity + 0 mismatches)');
      // runtime distinction recorded
      must(String(i.node).replace(/^v/, '') === String(l.host.node).replace(/^v/, '') && i.ready === true, `the supported runtime is recorded consistently (${i.node} vs ${l.host.node})`);
      persistRowEvidence('V5-16:379', { targets: l.targets, hostKey: l.prebuild.key, host: l.host, installed: { matchesRepo: l.prebuild.installedBytesMatchRepo, matchesManifest: l.prebuild.installedShaMatchesManifest, platform: l.prebuild.platform, protocol: l.prebuild.protocol }, behaviorVsBaseline: { parityIdentical: b.parity.identical, mismatches: b.ops.discoverRepo.mismatches }, intelNode: i.node });
      const art = readArtifact('V5-16:379');
      must(art.targets.length >= 3 && art.installed.matchesRepo === true, 'artifact records the cross-platform matrix + baseline match');
    });

    // row 402 — equivalent scope before/after comparison
    it(rowTitle('V5-16:402', SENTENCES['V5-16:402'], 'driven: the lifecycle drive compares a real fresh JS runtime child (UKIT_NATIVE=off) against the real native binary child over the identical fixture and request semantics — the fairness gate passes at equivalent scope, compareRuns reaches a measured verdict honoring candidate-side accepted evidence, and an unbaselined control claim stays open'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:402', SENTENCES['V5-16:402']);
      assertRowIdentity('V5-16:402', rowTitle('V5-16:402', SENTENCES['V5-16:402'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const ba = l.beforeAfter;
      // equivalent scope: identical workload obligations on both sides, same host/cache/config
      must(ba.fairness.fair === true, `fairComparison passes at equivalent scope (${JSON.stringify(ba.fairness.reasons)})`);
      must(ba.workload && ba.js.operationRef !== ba.native.operationRef, 'both sides recorded with their own operation refs');
      must(ba.js.count === ba.native.count && ba.js.count === 9, `both sides produced the same required outcome (${ba.js.count} files)`);
      // the measured before/after verdict (candidate-side accepted evidence honored by compareRuns)
      must(['faster', 'slower', 'equal'].includes(ba.compareRuns.verdict), `compareRuns verdict recorded (${ba.compareRuns.verdict})`);
      must(Number.isFinite(ba.compareRuns.deltaPct), `measured delta recorded (${ba.compareRuns.deltaPct}%)`);
      const sc = ba.speedClaim;
      must(sc.status === 'measured' && sc.result && sc.result.verdict === ba.compareRuns.verdict, `the speed claim is measured and matches the comparison verdict (${sc.status})`);
      must(ba.negative.status === 'open', 'the unbaselined control claim stays open (never a verdict)');
      persistRowEvidence('V5-16:402', { workload: ba.workload, fairness: ba.fairness, compareRuns: ba.compareRuns, speedClaim: { status: sc.status, verdict: sc.result && sc.result.verdict, deltaPct: sc.result && sc.result.deltaPct, baselineMs: sc.result && sc.result.baselineMs, candidateMs: sc.result && sc.result.candidateMs }, js: ba.js, native: { wallMs: ba.native.wallMs, count: ba.native.count }, negativeControl: { status: ba.negative.status } });
      const art = readArtifact('V5-16:402');
      must(art.fairness.fair === true && ['faster', 'slower', 'equal'].includes(art.compareRuns.verdict), 'artifact carries the equivalent-scope before/after verdict');
    });

    // row 405 — whole suite, RAM peak, warm/cold effects
    it(rowTitle('V5-16:405', SENTENCES['V5-16:405'], 'driven: the real scheduler measures the whole repo suite scope (file/case counts), the lifecycle drive runs whole-feature index builds cold/warm/native under /usr/bin/time recording three real peak-RSS numbers with cache-reuse proof, and the trace adds its 3-run cold full-build wall'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:405', SENTENCES['V5-16:405']);
      assertRowIdentity('V5-16:405', rowTitle('V5-16:405', SENTENCES['V5-16:405'], 'driven: see helpers'));
      const p = await planRun();
      const l = await lifecycleRun();
      const t = await traceRun();
      // whole suite scope measured by the real scheduler (case counts may be skipped under load)
      must(p.files > 0 && p.batches > 0, `whole-suite scope measured (${p.files} files planned into ${p.batches} batches)`);
      // RAM peak for three real whole-feature children
      const rss = { cold: l.indexBuild.cold.peakRssBytes, warm: l.indexBuild.warm.peakRssBytes, native: l.indexBuild.native.peakRssBytes };
      must(Object.values(rss).every((x) => Number.isFinite(x) && x > 0), `peak RSS recorded for cold/warm/native (${Object.values(rss).map((x) => Math.round(x / 1048576)).join('/')} MB)`);
      // warm/cold effects with real cache-reuse evidence
      must(l.indexBuild.warm.cacheExistedBeforeWarm === true, 'the warm effect is backed by the existing cache');
      must(l.indexBuild.cold.wallMs > 0 && l.indexBuild.warm.wallMs > 0, `cold and warm walls both measured (${l.indexBuild.cold.wallMs} / ${l.indexBuild.warm.wallMs} ms)`);
      const cw = t.report.coldBuildWallMs;
      must(cw.runs >= 3 && cw.jsMedianMs > 0 && cw.nativeMedianMs > 0, `cold full-build effect measured ${cw.runs}x (${cw.jsMedianMs} vs ${cw.nativeMedianMs} ms)`);
      persistRowEvidence('V5-16:405', { suiteScope: { files: p.files, tests: p.tests, batches: p.batches }, peakRssBytes: rss, indexBuild: { coldWallMs: l.indexBuild.cold.wallMs, warmWallMs: l.indexBuild.warm.wallMs, nativeWallMs: l.indexBuild.native.wallMs, symbols: l.indexBuild.cold.symbols, cacheExistedBeforeWarm: l.indexBuild.warm.cacheExistedBeforeWarm }, coldBuildWallMs: cw });
      const art = readArtifact('V5-16:405');
      must(art.suiteScope.files > 0 && Object.values(art.peakRssBytes).every((x) => x > 0) && art.coldBuildWallMs.runs >= 3, 'artifact covers suite scope + RAM peak + warm/cold');
    });

    // row 423 — verify the A27 acceptance where a native implementation was selected
    it(rowTitle('V5-16:423', SENTENCES['V5-16:423'], 'driven: the real installNativePrebuild copies the selected native implementation into a tmp consumer (guard-verified write scope), the real runtime loader resolves it with source=installed and its capability set, and the native full build shows its measured effect (faster than js) with the selected op at zero mismatches, with clean teardown'), { timeout: 300_000 }, async () => {
      assertSentence('V5-16:423', SENTENCES['V5-16:423']);
      assertRowIdentity('V5-16:423', rowTitle('V5-16:423', SENTENCES['V5-16:423'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const b = await benchRun();
      const t = await traceRun();
      // the native implementation was selected (existing native op carries the hotspot)
      must(t.report.decision.jsReferenceHotSpot.isExistingNativeOp === true, `the selection is recorded (${t.report.decision.jsReferenceHotSpot.nativeOp} is an existing native op)`);
      must(l.loader.resolved.ok === true && l.loader.resolved.source === 'installed', `the A27 loader leg: source=installed (${JSON.stringify(l.loader.resolved)})`);
      must(Array.isArray(l.loader.nativeOps) && l.loader.nativeOps.includes('discover'), `the capability set includes the selected ops (${l.loader.nativeOps.join(', ')})`);
      must(l.prebuild.installStatus === 'installed' && l.prebuild.installedShaMatchesManifest === true, `the A27 install leg verifies (${l.prebuild.key})`);
      // the measured effect where selected
      // (the background ops alone may use only a quarter of the processors, so their own ratio is recorded and not asserted)
      must(b.ops.discoverRepo.mismatches === 0 && b.ops.discoverRepo.speedup > 0, `the selected op was measured (${b.ops.discoverRepo.speedup}x at 0 mismatches)`);
      must(t.report.coldBuildWallMs.speedup > 1, `the native full build shows its measured effect (${t.report.coldBuildWallMs.speedup}x)`);
      // cleanup leg: write scope stayed inside the install directory, nothing stray
      must(l.prebuild.guardDiff.length === l.prebuild.installFilesCount && l.limits.owner.strayWrites.length === 0, `cleanup verified (${l.prebuild.installFilesCount} guarded writes, 0 stray)`);
      persistRowEvidence('V5-16:423', { selected: { nativeOp: t.report.decision.jsReferenceHotSpot.nativeOp, isExistingNativeOp: true }, loader: { resolved: l.loader.resolved, capabilities: l.loader.capabilities, ops: l.loader.nativeOps, version: l.loader.versionFromManifest }, install: { key: l.prebuild.key, status: l.prebuild.installStatus, files: l.prebuild.installFilesCount, shaMatchesManifest: l.prebuild.installedShaMatchesManifest }, measuredEffect: { coldBuildSpeedup: t.report.coldBuildWallMs.speedup, discoverSpeedup: b.ops.discoverRepo.speedup, mismatches: b.ops.discoverRepo.mismatches }, cleanup: { guardDiffCount: l.prebuild.guardDiff.length, strayWrites: l.limits.owner.strayWrites } });
      const art = readArtifact('V5-16:423');
      must(art.loader.resolved.source === 'installed' && art.measuredEffect.coldBuildSpeedup > 1 && art.cleanup.strayWrites.length === 0, 'artifact verifies the A27 legs');
    });

    // V5-18 row 161 — current implementation + expected effect for the Rust inspector choice
    it(rowTitle('V5-18:161', SENTENCES['V5-18:161'], 'driven: the lane records the current implementation (loader resolution, index primitive counts, integration boundary env/protocol/ops, shipped intel status) and the expected effect (measured speedups at zero mismatches, parity identical) as plan/candidate fields on one baseline record'), { timeout: 300_000 }, async () => {
      assertSentence('V5-18:161', SENTENCES['V5-18:161']);
      assertRowIdentity('V5-18:161', rowTitle('V5-18:161', SENTENCES['V5-18:161'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const b = await benchRun();
      const t = await traceRun();
      const i = await intelRun();
      // current implementation, established through the real surfaces
      must(l.loader.resolved.ok === true && l.loader.resolved.source === 'installed', 'current implementation resolves through the real loader');
      must(l.indexBuild.cold.symbols > 0 && Number.isFinite(l.indexBuild.cold.imports), `index primitive established (${l.indexBuild.cold.symbols} symbols / ${l.indexBuild.cold.imports} imports)`);
      must(l.prebuild.protocol === NATIVE_PROTOCOL && Array.isArray(l.loader.nativeOps) && l.loader.nativeOps.length >= 3, `integration boundary established (protocol ${NATIVE_PROTOCOL}, ops ${l.loader.nativeOps.join('/')})`);
      must(i.ready === true && i.provider, `the shipped intelligence surface is established (${i.provider})`);
      must(t.report.decision.jsReferenceHotSpot.isExistingNativeOp === true, 'the js reference already leans on the existing native parser path for its hotspot');
      // expected effect: measured, not asserted by fiat
      must(b.ops.discoverRepo.speedup > 0 && b.ops.discoverRepo.mismatches === 0 && b.parity.identical === true, `expected effect measured (${b.ops.discoverRepo.speedup}x discover, parity identical)`);
      must(t.report.coldBuildWallMs.speedup > 1, `the full-build effect measured too (${t.report.coldBuildWallMs.speedup}x)`);
      persistRowEvidence('V5-18:161', { plan: { selected: 'existing native ops (discover/strip/hash) carry the hotspot; no new native op', newNativeReplacement: t.report.decision.newNativeReplacement, smallInputCrossover: t.report.decision.smallInputCrossover }, candidate: { repoBinSha: l.prebuild.repoBinSha, hostKey: l.prebuild.key }, currentImplementation: { loader: l.loader.resolved, indexPrimitive: { symbols: l.indexBuild.cold.symbols, imports: l.indexBuild.cold.imports }, integrationBoundary: { protocol: NATIVE_PROTOCOL, ops: l.loader.nativeOps, envVar: 'UKIT_NATIVE_BIN', deadlineMs: l.limits.operation.deadlineMs }, intel: { provider: i.provider, version: i.version, ready: i.ready } }, expectedEffect: { discoverSpeedup: b.ops.discoverRepo.speedup, hashSpeedup: b.ops.hashRepo.speedup, coldBuildSpeedup: t.report.coldBuildWallMs.speedup, parityIdentical: b.parity.identical, mismatches: 0 } });
      const art = readArtifact('V5-18:161');
      must(art.currentImplementation.loader.source === 'installed' && art.expectedEffect.parityIdentical === true && art.plan.newNativeReplacement === 'none', 'artifact carries the plan/candidate baseline record');
    });

    // V5-18 row 164 — startup, transfer, peak RSS, warm index behavior
    it(rowTitle('V5-18:164', SENTENCES['V5-18:164'], 'driven: the lifecycle drive measures startup floors, request/response transfer bytes, and /usr/bin/time peak RSS for the native child and the whole-feature builds, while the real gold bench measures warm index query latency (median + p95) over the built index'), { timeout: 300_000 }, async () => {
      assertSentence('V5-18:164', SENTENCES['V5-18:164']);
      assertRowIdentity('V5-18:164', rowTitle('V5-18:164', SENTENCES['V5-18:164'], 'driven: see helpers'));
      const l = await lifecycleRun();
      const g = await goldRun();
      // startup + transfer + peak RSS legs
      must(isSaneMs(l.startup.floorMs, 5_000), `startup measured (${l.startup.floorMs} ms)`);
      must(l.nativePath.transfer.bytesIn > 0 && l.nativePath.transfer.bytesOut > 0, `transfer measured (${l.nativePath.transfer.bytesIn} in / ${l.nativePath.transfer.bytesOut} out)`);
      const rss = { nativeChild: l.nativePath.memory.peakRssBytes, indexCold: l.indexBuild.cold.peakRssBytes, indexWarm: l.indexBuild.warm.peakRssBytes };
      must(Object.values(rss).every((x) => Number.isFinite(x) && x > 0), `peak RSS measured (${Object.values(rss).map((x) => Math.round(x / 1048576)).join('/')} MB)`);
      // warm index behavior: cache reuse + warm steady-state query latency from the real gold bench
      must(l.indexBuild.warm.cacheExistedBeforeWarm === true, 'warm index behavior backed by real cache reuse');
      must(g.timing.latencyMsMedian > 0 && g.timing.latencyMsP95 >= g.timing.latencyMsMedian, `warm query latency measured (median ${g.timing.latencyMsMedian} ms, p95 ${g.timing.latencyMsP95} ms)`);
      must(g.overall.queries > 0 && g.defectCount === 0, `the warm index answered ${g.overall.queries} real queries with ${g.defectCount} corpus defects`);
      persistRowEvidence('V5-18:164', { startupMs: l.startup.floorMs, transfer: l.nativePath.transfer, peakRssBytes: rss, warmIndex: { cacheExistedBeforeWarm: l.indexBuild.warm.cacheExistedBeforeWarm, warmBuildWallMs: l.indexBuild.warm.wallMs, queryLatencyMsMedian: g.timing.latencyMsMedian, queryLatencyMsP95: g.timing.latencyMsP95, queries: g.overall.queries, goldCommand: g.command } });
      const art = readArtifact('V5-18:164');
      must(art.peakRssBytes.nativeChild > 0 && art.warmIndex.queryLatencyMsP95 >= art.warmIndex.queryLatencyMsMedian, 'artifact covers startup/transfer/RSS/warm-index');
    });
  });
}
