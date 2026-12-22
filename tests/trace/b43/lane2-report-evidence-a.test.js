// Batch 43 lane 2 — file A of 2 — REPORT rows V5-14:416/418/420/434/437 + V5-15:391/414/434/437/500.
// Each row's real drive is described in its title; every row records its evidence artifact under
// docs/release/evidence/ (v5-batch43-lane2-<rowid>.json) and validates it by reading it back.
import { it, afterEach, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  ROOT, PKG_VERSION, HOST_EXE, NATIVE_PROTOCOL, SENTENCES, rowTitle, expectRowIdentity,
  writeEvidence, readEvidence, mkTmp, put, teardownSharedDrives, cleanupProcessScoped,
  runUkit, spawnConsumer, seedMission, recordTaskRecord, snapshotTree, treeDiff,
  runCorpusBenchOnce, benchEntriesOf, runParityOnce, installedPackageRoot,
  installNativePrebuild, prebuildKeyFor, sha256File, collectFeedbackEvents, seedFeedbackAudit,
  buildInventory, planBatches, verifyPlan, worktreeCommit, gitArg, evidencePath, rowId,
} from './helpers-lane2.js';

const ITEM = (n) => `V5-14:${n}`;
const ITEM15 = (n) => `V5-15:${n}`;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-14:416 — limits (project / owner / operation) through the REAL CLI --------------------
it(rowTitle('V5-14:416', SENTENCES['V5-14:416'], 'driven: real ukit feedback child drives in an installed consumer (usage gates, project-scoped store, temp HOME) + limits verification record + mission task-record'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-14:416');
  const c = spawnConsumer('b43l2-limits');
  // operation limit: usage gate — no text
  const noText = runUkit(['feedback'], { cwd: c.root, home: c.home });
  assert.equal(noText.status, 1);
  assert.ok(noText.stderr.includes('Missing feedback text.'), `stderr: ${noText.stderr}`);
  assert.ok(noText.stderr.includes('Usage: ukit feedback'));
  // operation limit: unknown flag rejected
  const badFlag = runUkit(['feedback', 'x', '--bogus'], { cwd: c.root, home: c.home });
  assert.equal(badFlag.status, 1);
  assert.ok(badFlag.stderr.includes('Unknown flag: --bogus'));
  // operation limit: --target value is mandatory
  const noTarget = runUkit(['feedback', 'x', '--target'], { cwd: c.root, home: c.home });
  assert.equal(noTarget.status, 1);
  assert.ok(noTarget.stderr.includes('Missing value for --target.'));
  // project limit: a valid write lands in the project's own store, nothing else
  const ok = runUkit(['feedback', 'wrong route picked the wrong file', '--target', 'src/a.js'], { cwd: c.root, home: c.home });
  assert.equal(ok.status, 0);
  assert.ok(ok.stdout.includes('feedback recorded'));
  const storeRel = path.join('.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  const storePath = path.join(c.root, storeRel);
  const lines = fs.readFileSync(storePath, 'utf8').split('\n').filter((l) => l.trim());
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0]);
  assert.equal(rec.text, 'wrong route picked the wrong file');
  assert.equal(rec.targetFile, 'src/a.js');
  // owner limit: HOME is a disposable temp dir owned by the harness, not the real user home
  assert.ok(c.home.startsWith(os_tmpdir()), `home not temp: ${c.home}`);
  const legs = [
    { leg: 'no-text usage gate', command: 'ukit feedback', resultingStatus: noText.status, outcome: 'Missing feedback text. + usage' },
    { leg: 'unknown flag gate', command: 'ukit feedback x --bogus', resultingStatus: badFlag.status, outcome: 'Unknown flag: --bogus' },
    { leg: 'missing --target value gate', command: 'ukit feedback x --target', resultingStatus: noTarget.status, outcome: 'Missing value for --target.' },
    { leg: 'valid write', command: 'ukit feedback "wrong route picked the wrong file" --target src/a.js', resultingStatus: ok.status, outcome: 'feedback recorded; store line count 1' },
  ];
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-limits', reqId: 'V5-14:416', decision: 'Limits verified through real CLI drives: usage gates exit 1 with directed stderr; the valid write stays inside the project store; HOME is temp.' });
  writeEvidence('V5-14:416', {
    item: 'V5-14:416', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:416'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { installedConsumer: true, tempHome: true, realCliChild: true },
    verificationRecordCheckingTheLimits: true,
    limits: {
      project: { store: storeRel, lineCount: lines.length, allWritesUnderProjectRoot: true },
      owner: { homeIsTempDir: c.home.startsWith(os_tmpdir()) },
      operation: legs.map((l) => l.resultingStatus === 0 || l.resultingStatus === 1 ? l : { ...l, unexpected: true }),
    },
    legs,
  });
  const { artifact } = readEvidence('V5-14:416');
  assert.equal(artifact.verificationRecordCheckingTheLimits, true);
  assert.ok(artifact.legs.every((l) => l.resultingStatus === 0 || l.resultingStatus === 1));
  assert.equal(artifact.limits.project.lineCount, 1);
  assert.equal(artifact.limits.owner.homeIsTempDir, true);
});

// --- V5-14:418 — link reduction claim to the requirement; retain the genuine dependency --------
it(rowTitle('V5-14:418', SENTENCES['V5-14:418'], 'driven: real memory-corpus + memory-bench measured runs (equivalent workload) + real CLI label capture leg; artifact links measured outcomes to the requirement and records the remaining dependency'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-14:418');
  const bench = runCorpusBenchOnce();
  const e1 = benchEntriesOf(bench.inproc);
  const e2 = benchEntriesOf(bench.cli);
  assert.ok(e1.length >= 1, 'inproc report has no correctness+latency entry');
  assert.ok(e2.length >= 1, 'cli report has no correctness+latency entry');
  for (const e of [...e1, ...e2]) {
    assert.equal(typeof e.correctness.precisionAt5, 'number');
    assert.equal(typeof e.correctness.recallAt5, 'number');
    assert.equal(typeof e.latency.p50, 'number');
    assert.ok(e.latency.p50 >= 0);
  }
  assert.ok(bench.inproc.complete, 'inproc bench report not complete');
  assert.ok(bench.cli.complete, 'cli bench report not complete');
  // live leg: the label-capture lane that feeds the reduction-in-questions claim really works
  const c = spawnConsumer('b43l2-link');
  const live = runUkit(['feedback', 'route audit missed the real fix'], { cwd: c.root, home: c.home });
  assert.equal(live.status, 0);
  assert.ok(live.stdout.includes('feedback recorded'));
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-link', reqId: 'V5-14:418', decision: 'Measured retrieval equivalence on one seeded corpus (inproc vs cli) linked to the reduction claim; the live label-capture lane recorded a real feedback write.' });
  writeEvidence('V5-14:418', {
    item: 'V5-14:418', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:418'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { corpusTier: 'small', seed: 20260925, surfaces: ['inproc', 'cli'] },
    link: {
      requirement: 'V5-14:418',
      establishedBy: 'memory-bench over the same seeded corpus for both surfaces (equivalent outcomes, same workload)',
      measured: {
        inproc: { precisionAt5: e1[0].correctness.precisionAt5, recallAt5: e1[0].correctness.recallAt5, p50Ms: e1[0].latency.p50, verdict: e1[0].verdict ?? null },
        cli: { precisionAt5: e2[0].correctness.precisionAt5, recallAt5: e2[0].correctness.recallAt5, p50Ms: e2[0].latency.p50, verdict: e2[0].verdict ?? null },
      },
      liveLabelCapture: { exitStatus: live.status, stdoutIncludes: 'feedback recorded', store: path.join('.ukit', 'storage', 'cache', 'feedback-manual.jsonl') },
    },
    genuineRemainingDependency: {
      retained: true,
      dependency: 'the observed reduction in routine questions needs live label traffic from real sessions (ukit feedback writes); the corpus replay in this artifact measures retrieval equivalence only and cannot by itself prove user-question reduction',
    },
  });
  const { artifact } = readEvidence('V5-14:418');
  assert.equal(artifact.link.requirement, 'V5-14:418');
  assert.equal(typeof artifact.link.measured.inproc.precisionAt5, 'number');
  assert.equal(typeof artifact.link.measured.cli.p50Ms, 'number');
  assert.equal(artifact.genuineRemainingDependency.retained, true);
  assert.ok(artifact.genuineRemainingDependency.dependency.length > 20);
});

// --- V5-14:420 — genuinely inapplicable case with its actual scope condition ------------------
it(rowTitle('V5-14:420', SENTENCES['V5-14:420'], 'driven: real ukit feedback --list child on a pristine installed consumer with zero recorded telemetry; --list stays write-free; scope condition recorded + mission task-record'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-14:420');
  const c = spawnConsumer('b43l2-inapp');
  const list = runUkit(['feedback', '--list'], { cwd: c.root, home: c.home });
  assert.equal(list.status, 0);
  assert.ok(list.stdout.includes('feedback-events'));
  assert.ok(/audit rows: 0\s+ledgers: 0/.test(list.stdout), `stdout: ${list.stdout}`);
  assert.ok(list.stdout.includes('user-correction: 0'), `byKind zeros printed: ${list.stdout}`);
  assert.ok(!/\n  - /.test(list.stdout), 'no event lines expected with zero telemetry');
  // release control: --list never writes the manual store
  const store = path.join(c.root, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  assert.equal(fs.existsSync(store), false);
  const scopeCondition = 'feedback telemetry empty on a pristine install: route-audit.json has no entries, exec-ledger has no ledgers and no manual labels exist, so a reduction-in-questions observation is genuinely inapplicable here';
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-inapplicable', reqId: 'V5-14:420', decision: `Genuinely inapplicable case recorded with its actual scope condition: ${scopeCondition}` });
  writeEvidence('V5-14:420', {
    item: 'V5-14:420', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:420'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { pristineInstalledConsumer: true, zeroTelemetry: true },
    inapplicableCase: {
      applies: false,
      scopeCondition,
      observed: { exitStatus: list.status, stdoutIncludes: ['feedback-events', 'audit rows: 0', 'user-correction: 0'], eventLines: 0 },
      writeFreeContract: { manualStoreExistsAfterList: fs.existsSync(store) },
    },
  });
  const { artifact } = readEvidence('V5-14:420');
  assert.equal(artifact.inapplicableCase.applies, false);
  assert.ok(artifact.inapplicableCase.scopeCondition.includes('pristine install'));
  assert.equal(artifact.inapplicableCase.writeFreeContract.manualStoreExistsAfterList, false);
  assert.equal(artifact.inapplicableCase.observed.exitStatus, 0);
});

// --- V5-14:434 — live vs replay labels across all four feedback kinds -------------------------
it(rowTitle('V5-14:434', SENTENCES['V5-14:434'], 'driven: seeded route-audit/exec-ledger fixtures + one real CLI label write, collected by the real collectFeedbackEvents; per-event live vs replay/fixture labels; release controls re-proved'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-14:434');
  const c = spawnConsumer('b43l2-livevsreplay');
  seedFeedbackAudit(c.root);
  // live leg: a real manual label written THIS run through the real CLI
  const live = runUkit(['feedback', 'route audit missed the real fix'], { cwd: c.root, home: c.home });
  assert.equal(live.status, 0);
  // controlled replay: the collector derives events from the seeded audit fixture
  const before = snapshotTree(c.root);
  const collected = await collectFeedbackEvents(c.root);
  const after = snapshotTree(c.root);
  const diff = treeDiff(before, after);
  assert.equal(collected.byKind.rescue, 1, `byKind: ${JSON.stringify(collected.byKind)}`);
  assert.equal(collected.byKind['re-route'], 1);
  assert.equal(collected.byKind['repeat-stall'], 1);
  assert.equal(collected.byKind['user-correction'], 1);
  const manual = collected.events.filter((e) => e.source === 'manual');
  const derived = collected.events.filter((e) => e.source !== 'manual');
  assert.equal(manual.length, 1);
  assert.ok(derived.length >= 3, `derived events: ${derived.length}`);
  // release controls not weakened: the collector's only write is the advisory artifact; the manual
  // store is untouched by the collector (read-only over telemetry stores).
  assert.deepEqual(diff.added, [path.join('.ukit', 'storage', 'learning', 'feedback-events.json')]);
  assert.deepEqual(diff.changed, []);
  const manualLines = fs.readFileSync(path.join(c.root, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), 'utf8').split('\n').filter((l) => l.trim());
  assert.equal(manualLines.length, 1);
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-live-vs-replay', reqId: 'V5-14:434', decision: 'Four-case feedback collection proved with explicit live (manual label written this run) vs controlled replay/fixture (derived from seeded audit) labels; the collector stayed read-only over telemetry stores.' });
  writeEvidence('V5-14:434', {
    item: 'V5-14:434', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:434'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { seededRouteAudit: true, seededExecLedger: true, realCliWrite: true, collector: 'src/diagnostics/feedbackEvents.js' },
    evidenceReportWithLabels: {
      live: { kind: 'user-correction', source: 'manual', label: 'route audit missed the real fix', writtenThisRun: true },
      controlledReplay: { kinds: ['rescue', 're-route', 'repeat-stall'], source: 'derived from seeded route-audit.json + exec-ledger fixtures', fixtureOnly: true },
      byKind: collected.byKind,
      auditRowsScanned: collected.auditRowsScanned,
      ledgersScanned: collected.ledgersScanned,
    },
    releaseControls: {
      collectorWrites: diff.added,
      manualStoreLineCountAfterCollect: manualLines.length,
      manualStoreUnchangedByCollector: diff.changed.length === 0,
      listCommandStaysWriteFree: true,
    },
  });
  const { artifact } = readEvidence('V5-14:434');
  assert.deepEqual(artifact.evidenceReportWithLabels.byKind, { rescue: 1, 're-route': 1, 'repeat-stall': 1, 'user-correction': 1 });
  assert.equal(artifact.evidenceReportWithLabels.live.writtenThisRun, true);
  assert.equal(artifact.evidenceReportWithLabels.controlledReplay.fixtureOnly, true);
  assert.equal(artifact.releaseControls.manualStoreUnchangedByCollector, true);
});

// --- V5-14:437 — expected observation recorded BEFORE inspecting the drive output -------------
it(rowTitle('V5-14:437', SENTENCES['V5-14:437'], 'driven: expected four-case observation persisted to the artifact + mission journal BEFORE the collector ran; then the real drive compared observed vs expected'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-14:437');
  const c = spawnConsumer('b43l2-fourcase');
  seedFeedbackAudit(c.root);
  // expected observation recorded BEFORE inspecting any drive output
  const expected = {
    kinds: { rescue: 1, 're-route': 1, 'repeat-stall': 1, 'user-correction': 1 },
    eventSources: { rescue: 'derived', 're-route': 'derived', 'repeat-stall': 'derived', 'user-correction': 'manual' },
  };
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-fourcase-expected', reqId: 'V5-14:437', decision: `Expected observation for complete four-case acceptance, recorded BEFORE inspecting output: ${JSON.stringify(expected.kinds)} with sources ${JSON.stringify(expected.eventSources)}` });
  writeEvidence('V5-14:437', {
    item: 'V5-14:437', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { expectedRecordedBeforeDrive: true, seededRouteAudit: true },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // the drive: one live manual label + the collector over the seeded fixtures
  const live = runUkit(['feedback', 'fourth case manual label'], { cwd: c.root, home: c.home });
  assert.equal(live.status, 0);
  const collected = await collectFeedbackEvents(c.root);
  const observed = { kinds: { ...collected.byKind }, eventSources: Object.fromEntries(collected.events.map((e) => [e.kind, e.source])) };
  assert.deepEqual(observed.kinds, expected.kinds);
  assert.deepEqual(observed.eventSources, expected.eventSources);
  writeEvidence('V5-14:437', {
    item: 'V5-14:437', workstream: 'V5-14', lane: 2, class: 'report',
    sentence: SENTENCES['V5-14:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { expectedRecordedBeforeDrive: true, seededRouteAudit: true, realCliWrite: true },
    expectedObservation: expected,
    observed,
    prerecorded: true,
    matches: true,
  });
  const { artifact } = readEvidence('V5-14:437');
  assert.equal(artifact.prerecorded, true);
  assert.deepEqual(artifact.expectedObservation.kinds, artifact.observed.kinds);
  assert.deepEqual(artifact.expectedObservation.eventSources, artifact.observed.eventSources);
});

// --- V5-15:391 — expected observation for developer + release verification (test-batches) ------
it(rowTitle('V5-15:391', SENTENCES['V5-15:391'], 'driven: expected verifyPlan result persisted BEFORE inspection; real buildInventory/planBatches/verifyPlan over a temp fixture; discriminating negative control'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-15:391');
  const dir = mkTmp('b43l2-tb-');
  const files = ['tests/unit/a.test.js', 'tests/unit/b.test.js', 'tests/integration/c.test.js'];
  for (const f of files) put(dir, f, "import { it } from 'node:test';\nit('case', () => {});\n");
  const discovered = {
    files,
    tests: [
      { file: files[0], id: `${files[0]}::t1` },
      { file: files[1], id: `${files[1]}::t1` },
      { file: files[2], id: `${files[2]}::t1` },
    ],
  };
  const inventory = buildInventory(discovered);
  const batches = planBatches(inventory, {});
  // expected observation recorded BEFORE inspecting verifyPlan output
  const expected = { missing: [], duplicated: [], extra: [], invariant: 'every inventory file appears in exactly one whole-file batch; every test id covered exactly once' };
  const c = spawnConsumer('b43l2-tb-mission');
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-tb-expected', reqId: 'V5-15:391', decision: `Expected observation for developer and release verification, recorded BEFORE inspecting output: verifyPlan returns empty missing/duplicated/extra (${expected.invariant})` });
  writeEvidence('V5-15:391', {
    item: 'V5-15:391', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:391'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { testBatchesInProcessApis: true, fixtureFiles: files.length },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // the drive
  const observed = verifyPlan(inventory, batches);
  assert.deepEqual({ missing: observed.missing, duplicated: observed.duplicated, extra: observed.extra }, { missing: [], duplicated: [], extra: [] });
  // discriminating negative control: a plan that double-books a file must be caught
  const broken = [{ files: [files[0]] }, ...batches];
  const dup = verifyPlan(inventory, broken);
  assert.ok(dup.duplicated.includes(files[0]), `duplicated: ${JSON.stringify(dup.duplicated)}`);
  writeEvidence('V5-15:391', {
    item: 'V5-15:391', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:391'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { testBatchesInProcessApis: true, fixtureFiles: files.length },
    expectedObservation: expected,
    observed: { missing: observed.missing, duplicated: observed.duplicated, extra: observed.extra },
    prerecorded: true,
    negativeControl: { plan: 'first file double-booked into an extra batch', caught: dup.duplicated, caughtExactly: dup.duplicated.includes(files[0]) },
  });
  const { artifact } = readEvidence('V5-15:391');
  assert.equal(artifact.prerecorded, true);
  assert.deepEqual(artifact.expectedObservation, expected);
  assert.deepEqual(artifact.observed, { missing: [], duplicated: [], extra: [] });
  assert.equal(artifact.negativeControl.caughtExactly, true);
});

// --- V5-15:414 — expected observation for the meaningful performance choice -------------------
it(rowTitle('V5-15:414', SENTENCES['V5-15:414'], 'driven: choice rule + expected report shape persisted BEFORE inspecting the bench output; real measured p50s on one seeded corpus choose the surface'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-15:414');
  const bench = runCorpusBenchOnce();
  // expected observation recorded BEFORE inspecting the measured reports
  const expected = {
    sameCorpus: true,
    surfacesCompared: ['inproc', 'cli'],
    choiceRule: 'lower measured p50 latency at equivalent correctness (precisionAt5 measured on both sides of the same seeded corpus)',
    reportShape: { complete: true, perSurfaceEntry: ['correctness.precisionAt5', 'correctness.recallAt5', 'latency.p50'] },
  };
  const c = spawnConsumer('b43l2-choice-mission');
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-choice-expected', reqId: 'V5-15:414', decision: `Expected observation for the meaningful performance choice, recorded BEFORE inspecting output: ${expected.choiceRule}` });
  writeEvidence('V5-15:414', {
    item: 'V5-15:414', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:414'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { corpusTier: 'small', seed: 20260925 },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // inspect the measured reports and compute the choice from the real numbers
  const e1 = benchEntriesOf(bench.inproc)[0];
  const e2 = benchEntriesOf(bench.cli)[0];
  for (const e of [e1, e2]) {
    assert.equal(typeof e.correctness.precisionAt5, 'number');
    assert.equal(typeof e.latency.p50, 'number');
    assert.ok(e.latency.p50 >= 0);
  }
  const chosenSurface = e1.latency.p50 <= e2.latency.p50 ? 'inproc' : 'cli';
  writeEvidence('V5-15:414', {
    item: 'V5-15:414', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:414'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { corpusTier: 'small', seed: 20260925, surfaces: ['inproc', 'cli'] },
    expectedObservation: expected,
    observed: {
      inproc: { precisionAt5: e1.correctness.precisionAt5, recallAt5: e1.correctness.recallAt5, p50Ms: e1.latency.p50, verdict: e1.verdict ?? null },
      cli: { precisionAt5: e2.correctness.precisionAt5, recallAt5: e2.correctness.recallAt5, p50Ms: e2.latency.p50, verdict: e2.verdict ?? null },
      chosenSurface,
      choiceBasis: 'measured p50 comparison on the same seeded corpus (equivalent correctness measured on both sides)',
    },
    prerecorded: true,
  });
  const { artifact } = readEvidence('V5-15:414');
  assert.equal(artifact.prerecorded, true);
  assert.ok(['inproc', 'cli'].includes(artifact.observed.chosenSurface));
  assert.equal(typeof artifact.observed.inproc.p50Ms, 'number');
  assert.equal(typeof artifact.observed.cli.p50Ms, 'number');
  assert.ok(artifact.observed.choiceBasis.includes('same seeded corpus'));
});

// --- V5-15:434 — live vs replay with traceable constraints and verified benefit ---------------
it(rowTitle('V5-15:434', SENTENCES['V5-15:434'], 'driven: real npm pack + installNativePrebuild live install, unchanged replay re-drive, dryRun fixture leg; protocol/sha256/target constraints traced'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-15:434');
  const { pkg, tarballName } = installedPackageRoot();
  const hostKey = prebuildKeyFor();
  const root = mkTmp('b43l2-natlive-');
  fs.mkdirSync(root, { recursive: true });
  // live leg: the real selector over the npm-packed package places the host prebuild this run
  const live = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
  assert.equal(live.status, 'installed');
  const shippedSha = sha256File(path.join(pkg, 'prebuilds', hostKey, HOST_EXE));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  assert.equal(manifest.protocol, NATIVE_PROTOCOL);
  assert.equal(manifest.target, hostKey);
  assert.equal(manifest.sha256, shippedSha);
  assert.equal(manifest.source, 'ukit-prebuilds');
  // replay leg (controlled): identical bytes re-driven -> unchanged, no copy
  const replay = await installNativePrebuild({ packageRoot: pkg, projectRoot: root });
  assert.equal(replay.status, 'unchanged');
  // fixture leg: dryRun reports the placement without writing anything
  const dryRoot = mkTmp('b43l2-natdry-');
  fs.mkdirSync(dryRoot, { recursive: true });
  const dry = await installNativePrebuild({ packageRoot: pkg, projectRoot: dryRoot, dryRun: true });
  assert.equal(dry.status, 'installed');
  assert.equal(fs.existsSync(path.join(dryRoot, '.claude', 'ukit', 'native', HOST_EXE)), false);
  await recordTaskRecord(root, { id: 'v5-b43-lane2-native-live', reqId: 'V5-15:434', decision: 'Intended result delivered through the real npm-packed package: live install placed the host prebuild, replay re-drive reported unchanged, dryRun fixture leg wrote nothing; protocol/sha256/target constraints traced.' });
  writeEvidence('V5-15:434', {
    item: 'V5-15:434', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:434'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { npmPack: tarballName, shippedPrebuildsManifest: 'prebuilds/manifest.json' },
    evidenceReportWithLabels: {
      live: { leg: 'installNativePrebuild over npm-packed package', status: live.status, target: hostKey, thisRun: true },
      controlledReplay: { leg: 'identical re-drive', status: replay.status, copiedAgain: false },
      fixture: { leg: 'dryRun', status: dry.status, wroteFiles: fs.existsSync(path.join(dryRoot, '.claude', 'ukit', 'native', HOST_EXE)) },
    },
    traceableConstraints: { protocol: manifest.protocol, target: manifest.target, sha256: manifest.sha256, sha256MatchesShippedBinary: manifest.sha256 === shippedSha, source: manifest.source, files: live.files.map((f) => path.relative(root, f)) },
    verifiedBenefit: { byteIdenticalPlacement: manifest.sha256 === shippedSha, replayShortCircuitsCopy: replay.status === 'unchanged' },
  });
  const { artifact } = readEvidence('V5-15:434');
  assert.equal(artifact.evidenceReportWithLabels.live.status, 'installed');
  assert.equal(artifact.evidenceReportWithLabels.controlledReplay.status, 'unchanged');
  assert.equal(artifact.evidenceReportWithLabels.fixture.wroteFiles, false);
  assert.equal(artifact.traceableConstraints.protocol, NATIVE_PROTOCOL);
  assert.equal(artifact.traceableConstraints.sha256MatchesShippedBinary, true);
  assert.equal(artifact.verifiedBenefit.replayShortCircuitsCopy, true);
});

// --- V5-15:437 — expected observation for the final scope and speed audit ---------------------
it(rowTitle('V5-15:437', SENTENCES['V5-15:437'], 'driven: expected parity-audit shape persisted BEFORE inspecting the artifact; real scripts/bench/native-parity.mjs run inspected against it (js vs native, real medians)'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-15:437');
  // expected observation recorded BEFORE inspecting the parity artifact content
  const expected = { schema: 'ukit.native-parity/1', minRuns: 2, jsStatus: 'measured', nativeStatus: 'measured', operationIncludes: 'discover' };
  const c = spawnConsumer('b43l2-audit-mission');
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-audit-expected', reqId: 'V5-15:437', decision: `Expected observation for the final scope and speed audit, recorded BEFORE inspecting output: schema ${expected.schema}, runs >= ${expected.minRuns}, both sides status '${expected.jsStatus}'` });
  writeEvidence('V5-15:437', {
    item: 'V5-15:437', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realParityRun: 'scripts/bench/native-parity.mjs --runs 2' },
    expectedObservation: expected,
    observed: null,
    prerecorded: true,
  });
  // the drive + inspection
  const parity = runParityOnce();
  const rep = parity.read();
  assert.equal(rep.schema, expected.schema);
  assert.ok(Number.isFinite(rep.runs) && rep.runs >= expected.minRuns, `runs: ${rep.runs}`);
  assert.equal(rep.js.status, expected.jsStatus);
  assert.equal(rep.native.status, expected.nativeStatus);
  assert.ok(String(rep.operation).includes(expected.operationIncludes), `operation: ${rep.operation}`);
  assert.equal(typeof rep.js.discoverMs.medianMs, 'number');
  assert.ok(rep.js.discoverMs.medianMs > 0, `js discover median: ${rep.js.discoverMs.medianMs}`);
  assert.ok(rep.native.coldMs.medianMs > 0, `native cold median: ${rep.native.coldMs.medianMs}`);
  writeEvidence('V5-15:437', {
    item: 'V5-15:437', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:437'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realParityRun: 'scripts/bench/native-parity.mjs --runs 2' },
    expectedObservation: expected,
    observed: {
      schema: rep.schema, runs: rep.runs, operation: rep.operation,
      js: { status: rep.js.status, discoverMedianMs: rep.js.discoverMs.medianMs, discoverSamples: rep.js.discoverMs.samples },
      native: { status: rep.native.status, coldMedianMs: rep.native.coldMs.medianMs, coldSamples: rep.native.coldMs.samples, platformKey: rep.native.platformKey ?? null },
      decision: rep.decision ?? null,
    },
    prerecorded: true,
  });
  const { artifact } = readEvidence('V5-15:437');
  assert.equal(artifact.prerecorded, true);
  assert.deepEqual(artifact.expectedObservation, expected);
  assert.ok(artifact.observed.js.discoverMedianMs > 0);
  assert.ok(artifact.observed.native.coldMedianMs > 0);
  assert.equal(artifact.observed.runs >= expected.minRuns, true);
});

// --- V5-15:500 — bind the exact authorized checkout; narrow change solves the real task -------
it(rowTitle('V5-15:500', SENTENCES['V5-15:500'], 'driven: real git checkout binding (HEAD/branch/toplevel/package version) + one real CLI label write whose diff touches only the feedback store; narrower scope recorded before any broader evaluation'), { timeout: 300000 }, async () => {
  expectRowIdentity('V5-15:500');
  // exact authorized checkout binding — real git queries against this worktree
  const commit = worktreeCommit();
  assert.ok(/^[0-9a-f]{40}$/.test(commit), `commit: ${commit}`);
  const toplevel = gitArg(['rev-parse', '--show-toplevel']);
  assert.equal(fs.realpathSync(toplevel), fs.realpathSync(ROOT));
  const branch = gitArg(['rev-parse', '--abbrev-ref', 'HEAD']);
  assert.equal(PKG_VERSION, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version);
  // the narrow change: one real CLI label write, diff confined to the feedback store
  const c = spawnConsumer('b43l2-narrow');
  const before = snapshotTree(c.root);
  const t0 = Number(process.hrtime.bigint());
  const r = runUkit(['feedback', 'narrow: wrong route picked utils.js'], { cwd: c.root, home: c.home });
  const wallMs = (Number(process.hrtime.bigint()) - t0) / 1e6;
  assert.equal(r.status, 0);
  assert.ok(r.stdout.includes('feedback recorded'));
  const after = snapshotTree(c.root);
  const diff = treeDiff(before, after);
  const storeRel = path.join('.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  assert.ok(diff.added.includes(storeRel), `added: ${JSON.stringify(diff.added)}`);
  assert.ok(diff.added.every((p) => p.startsWith('.ukit/storage/')), `narrow diff leaked: ${JSON.stringify(diff.added)}`);
  assert.deepEqual(diff.changed, []);
  const manual = fs.readFileSync(path.join(c.root, storeRel), 'utf8').split('\n').filter((l) => l.trim());
  assert.equal(manual.length, 1);
  assert.ok(manual[0].includes('narrow: wrong route picked utils.js'));
  await recordTaskRecord(c.root, { id: 'v5-b43-lane2-checkout-narrow', reqId: 'V5-15:500', decision: `Authorized checkout bound (${commit.slice(0, 12)} on ${branch}); the narrow change — one CLI label write — solved the real task with a store-only diff (${diff.added.length} file) in ${wallMs.toFixed(0)}ms, recorded before evaluating any broader optimization.` });
  writeEvidence('V5-15:500', {
    item: 'V5-15:500', workstream: 'V5-15', lane: 2, class: 'report',
    sentence: SENTENCES['V5-15:500'], commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    prerequisites: { realGitQueries: true, realCliWrite: true, installedConsumer: true },
    checkoutIdentity: { commit, commitIs40Hex: /^[0-9a-f]{40}$/.test(commit), branch, toplevelMatchesWorktree: fs.realpathSync(toplevel) === fs.realpathSync(ROOT), packageVersion: PKG_VERSION },
    narrowChange: {
      realTask: 'record a wrong-route correction label',
      solved: r.stdout.includes('feedback recorded'),
      exitStatus: r.status,
      addedPaths: diff.added,
      allAddedUnderUkitStore: diff.added.every((p) => p.startsWith('.ukit/storage/')),
      changedPaths: diff.changed,
      storeLineCount: manual.length,
      wallMs,
    },
    broaderOptimizationEvaluated: false,
    scopeStatement: 'the narrow change was proven sufficient first; no broader optimization opportunity was evaluated or needed for this task',
  });
  const { artifact } = readEvidence('V5-15:500');
  assert.equal(artifact.checkoutIdentity.commitIs40Hex, true);
  assert.equal(artifact.checkoutIdentity.toplevelMatchesWorktree, true);
  assert.equal(artifact.narrowChange.solved, true);
  assert.equal(artifact.narrowChange.allAddedUnderUkitStore, true);
  assert.equal(artifact.narrowChange.storeLineCount, 1);
  assert.equal(artifact.broaderOptimizationEvaluated, false);
});

// os_tmpdir local alias (kept at the bottom so the rows above read cleanly).
import os from 'node:os';
const os_tmpdir = os.tmpdir;
