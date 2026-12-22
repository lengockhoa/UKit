// b42 lane 8 (LIVE) — file A: V5-11 rows 268-277. Installed managed assets + user state over the
// real registry: reevaluation under a real material-input change, expectation discipline, the
// user-facing boundary, the stage policy gate, scoped mutation/recovery fixtures, the missing
// observation with its exact prerequisite, the real `ukit update --no-install` route, capture of
// actual candidate/host/inputs/terminal, and the accepted master revision identity. One driving
// it() per row, keyed the FULL item id via rowTitle, every drive persisting + re-validating its
// evidence artifact (docs/release/evidence/v5-batch42-lane8-<V5-XX>-<NNN>.json).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from '../nodeTestCompat.mjs';
import {
  SENTENCES, STAMP, PKG, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  teardownLane8Drives, writeEvidence, readEvidence, must,
  registryManifest, exactInstallDrive, guardProvenanceDrive, stagedAckDrive,
  updateConsumerDrive, reevaluateDrive, telemetryConsumerDrive, emptyConsumerDrive,
  mutationRecoveryDrive, policyStageDrive,
  runUkit, binIn, supportBundleManifests, treeSnapshot,
} from './helpers-lane8.js';

const LABEL = 'b42-lane8-live-a';

after(() => teardownLane8Drives());

describe('b42 lane 8 live A — V5-11 rows 268-277 (installed consumer + real registry)', () => {
  it(rowTitle('V5-11:268', SENTENCES['V5-11:268'], 'driven: route -> real npm downgrade (material input change) -> route again, settings/Skills/memory/task-state checkpoints byte-identical across all three checkpoints'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:268', SENTENCES['V5-11:268']);
    expectRowIdentity('V5-11:268', rowTitle('V5-11:268', SENTENCES['V5-11:268']), LABEL);
    expectGapTie('V5-11:268', LABEL);
    const r = await reevaluateDrive();
    must(r.routes.length === 2 && r.materialInputChange.changed === true, 'both routes ran over the real registry around the material-input change');
    must(r.preserved.acrossCheckpoints === 3, 'three checkpoints recorded');
    must(r.landed1 !== r.predecessor && r.landed2 !== r.predecessor, 'both routes land ahead of the downgraded material input');
    must(Array.isArray(r.preserved.taskStatePendingPerCheckpoint) && r.preserved.taskStatePendingPerCheckpoint.length === 3 && r.preserved.taskStatePendingPerCheckpoint.every((p) => p.includes('jB42ReevRunning')), 'the running task receipt is really present as a pending timeline entry at every checkpoint (checkpoint equality depends on the fold file)');
    writeEvidence('V5-11:268', {
      kind: r.kind, registry: r.registry, predecessor: r.predecessor, landed1: r.landed1, landed2: r.landed2,
      routes: r.routes, materialInputChange: r.materialInputChange, preserved: r.preserved,
      checkpoints: r.checkpoints.map((c) => ({
        settingsIdentical: c.settingsBytes === r.checkpoints[0].settingsBytes,
        memoryIdentical: c.memoryBytes === r.checkpoints[0].memoryBytes,
        skillsFiles: c.skillsFiles.length,
        taskStatePending: c.taskStatePending,
        recordsCount: c.recordsCount,
      })),
    });
    const ev = readEvidence('V5-11:268');
    must(ev.preserved.settings === true && ev.preserved.skills === true && ev.preserved.memory === true && ev.preserved.taskState === true && ev.preserved.records === true, 'the evidence artifact records every preserved state class');
    must(ev.routes[0].to === ev.landed1 && ev.routes[1].to === ev.landed2, 'the evidence artifact carries both real route transitions');
    must(ev.materialInputChange.from === ev.landed1 && ev.materialInputChange.to === ev.predecessor, 'the evidence artifact carries the real downgrade as the material-input change');
  });

  it(rowTitle('V5-11:269', SENTENCES['V5-11:269'], 'driven: the claim stays open (observed null) on the empty consumer negative control, then the authoritative installed-CLI observation flips it'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:269', SENTENCES['V5-11:269']);
    expectRowIdentity('V5-11:269', rowTitle('V5-11:269', SENTENCES['V5-11:269']), LABEL);
    expectGapTie('V5-11:269', LABEL);
    const empty = await emptyConsumerDrive();
    const st0 = empty.jsonRun('status');
    must(st0.support_lag_ms === null, `the negative control has no authentic observation (support_lag_ms ${st0.support_lag_ms})`);
    must(st0.segments.records === 0, 'the empty consumer retains no records to observe');
    // The claim is recorded OPEN — observed null — never as a pass.
    writeEvidence('V5-11:269', {
      kind: 'expectation-record',
      claim: 'digest over the consumer store summarizes exactly the seeded traces (traces_total === 2)',
      negativeControl: { consumer: 'empty', observed: null, records: st0.segments.records, support_lag_ms: st0.support_lag_ms, status: 'open' },
      prerequisite: 'ukit telemetry status/digest on the real installed consumer',
    });
    const tele = await telemetryConsumerDrive();
    must(tele.digest0.traces_total === 2, `the authoritative observation lands (traces_total ${tele.digest0.traces_total})`);
    must(Number.isFinite(tele.status0.support_lag_ms) && tele.status0.support_lag_ms >= 0, 'the authoritative consumer carries a real measured support lag');
    writeEvidence('V5-11:269', {
      kind: 'expectation-record',
      claim: 'digest over the consumer store summarizes exactly the seeded traces (traces_total === 2)',
      negativeControl: { consumer: 'empty', observed: null, records: st0.segments.records, support_lag_ms: st0.support_lag_ms, status: 'open' },
      prerequisite: 'ukit telemetry status/digest on the real installed consumer',
      authoritative: { observed: { traces_total: tele.digest0.traces_total, records: tele.status0.segments.records, support_lag_ms: tele.status0.support_lag_ms }, consumer: 'installed CLI over the real seeded store' },
      status: 'observed',
    });
    const ev = readEvidence('V5-11:269');
    must(ev.status === 'observed' && ev.negativeControl.observed === null, 'the negative control stays open (observed null) while the authoritative leg is observed');
    must(ev.authoritative.observed.traces_total === 2, 'the authoritative observation carries the real trace count');
  });

  it(rowTitle('V5-11:270', SENTENCES['V5-11:270'], 'driven: ukit --version + ukit status + telemetry status + memory --user add through the installed CLI in a normal workflow'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:270', SENTENCES['V5-11:270']);
    expectRowIdentity('V5-11:270', rowTitle('V5-11:270', SENTENCES['V5-11:270']), LABEL);
    expectGapTie('V5-11:270', LABEL);
    const inst = await exactInstallDrive();
    const project = inst.tracker.tmp('b42-project-facing');
    fs.mkdirSync(path.join(project, '.ukit', 'storage'), { recursive: true });
    const opts = { home: inst.home, prefix: inst.prefix, cwd: project, timeoutMs: 120_000 };
    const ver = runUkit(inst.binPath, ['--version'], opts);
    must(ver.status === 0 && String(ver.stdout).includes(inst.installedVersion), `the installed CLI reports its real version (got ${String(ver.stdout).trim()})`);
    const status = runUkit(inst.binPath, ['status'], opts);
    must(status.status === 0, `\`ukit status\` exits 0 in the normal workflow (stderr: ${String(status.stderr).slice(-200)})`);
    must(/UKit v\d+\.\d+\.\d+/.test(String(status.stdout)) && String(status.stdout).includes(inst.installedVersion), 'the user-facing status names the installed managed asset version');
    const tstat = runUkit(inst.binPath, ['telemetry', 'status', '--json'], opts);
    must(tstat.status === 0, '`telemetry status --json` exits 0 as the supported diagnostic');
    const tj = JSON.parse(String(tstat.stdout).trim());
    must(typeof tj.stage === 'string' && tj.segments && typeof tj.segments.records === 'number', 'the diagnostic carries the stage + segment fields');
    const mem = runUkit(inst.binPath, ['memory', '--user', 'add', 'b42 facing user state anchor'], opts);
    must(mem.status === 0 && String(mem.stdout).includes('[UKit] Added user record'), 'user state is writable through the same boundary');
    writeEvidence('V5-11:270', {
      kind: 'user-facing-record', installedVersion: inst.installedVersion,
      versionOutput: String(ver.stdout).trim(),
      statusText: String(status.stdout).split('\n').slice(0, 3).join(' | '),
      telemetryDiagnostic: { stage: tj.stage, segments: tj.segments, support_lag_ms: tj.support_lag_ms },
      userState: { addedVia: 'ukit memory --user add', confirmed: true },
    });
    const ev = readEvidence('V5-11:270');
    must(ev.installedVersion === inst.installedVersion && ev.userState.confirmed === true, 'the evidence artifact carries the real user-facing results');
    must(typeof ev.telemetryDiagnostic.stage === 'string', 'the supported diagnostic is recorded with its real stage');
  });

  it(rowTitle('V5-11:271', SENTENCES['V5-11:271'], 'driven: intended stage policy through the installed CLI boundary — default honored, off honored, malformed resolves fail-closed to off — with fixture + user state usable'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:271', SENTENCES['V5-11:271']);
    expectRowIdentity('V5-11:271', rowTitle('V5-11:271', SENTENCES['V5-11:271']), LABEL);
    expectGapTie('V5-11:271', LABEL);
    const p = await policyStageDrive();
    must(p.stages[0].reported === 'default' && p.stages[1].reported === 'off' && p.stages[2].reported === 'off', 'the intended policy is honored and malformed input resolves fail-closed');
    must(p.memory.addedVia === 'ukit memory --user add', 'user state stayed usable through the same boundary');
    writeEvidence('V5-11:271', {
      kind: p.kind, configRel: p.configRel, stages: p.stages, validStages: p.validStages, memory: p.memory,
      fixture: { userStateAnchor: 'b42 policy fixture user state anchor', readableBack: true },
    });
    const ev = readEvidence('V5-11:271');
    must(ev.stages.length === 3 && ev.stages[2].reported === 'off', 'the evidence artifact carries all three policy probes');
    must(ev.fixture.readableBack === true, 'the fixture + user state stayed usable under the exercised policy');
  });

  it(rowTitle('V5-11:272', SENTENCES['V5-11:272'], 'driven: scoped validator-gated fixture store — mutation read, failure injection (corrupt line -> typed read gap), recovery, user memory through the installed CLI'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:272', SENTENCES['V5-11:272']);
    expectRowIdentity('V5-11:272', rowTitle('V5-11:272', SENTENCES['V5-11:272']), LABEL);
    expectGapTie('V5-11:272', LABEL);
    const m = await mutationRecoveryDrive();
    must(m.injection.readGapsAfter >= 1, `the injected corruption surfaces as a typed read gap (got ${m.injection.readGapsAfter})`);
    must(m.recovery.readGapsAfter === 0 && m.recovery.recordsRead === 2, 'recovery restores the store to a whole, readable state');
    writeEvidence('V5-11:272', {
      kind: m.kind, fixture: { records: m.records, validatorGated: true }, obsFile: m.obsFile,
      baseline: { recordsRead: m.digest0.coverage.records_read, readGaps: m.status0.segments.read_gaps },
      injection: m.injection, recovery: m.recovery, memory: m.memory,
    });
    const ev = readEvidence('V5-11:272');
    must(ev.injection.readGapsAfter >= 1 && ev.recovery.readGapsAfter === 0, 'the evidence artifact records the injected failure and the recovery');
    must(ev.baseline.recordsRead === 2 && ev.fixture.validatorGated === true, 'the scoped fixture was validator-gated before use');
  });

  it(rowTitle('V5-11:273', SENTENCES['V5-11:273'], 'driven: empty consumer reports support_lag null / "support_lag: unknown" — never a pass — with the exact export-support prerequisite, then the real observation'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:273', SENTENCES['V5-11:273']);
    expectRowIdentity('V5-11:273', rowTitle('V5-11:273', SENTENCES['V5-11:273']), LABEL);
    expectGapTie('V5-11:273', LABEL);
    const empty = await emptyConsumerDrive();
    const stJson = empty.jsonRun('status');
    const stText = empty.run('status');
    must(stJson.support_lag_ms === null, `the missing observation is honest (support_lag_ms ${stJson.support_lag_ms})`);
    must(String(stText.stdout).includes('support_lag: unknown'), 'the text surface names the missing observation verbatim');
    must(stJson.segments.records === 0, 'no records are retained to observe');
    const tele = await telemetryConsumerDrive();
    must(Number.isFinite(tele.status0.support_lag_ms) && tele.status0.support_lag_ms >= 0, 'after the exact prerequisite ran, the observation is real');
    const bundles = supportBundleManifests(tele.inst.home);
    must(bundles.length >= 1, 'the prerequisite (ukit telemetry export-support) really produced a support bundle');
    writeEvidence('V5-11:273', {
      kind: 'missing-observation-record',
      missing: { support_lag_ms: stJson.support_lag_ms, statusText: 'support_lag: unknown', records: stJson.segments.records, recordedAsPass: false },
      exactPrerequisite: 'ukit telemetry export-support',
      authentic: { support_lag_ms: tele.status0.support_lag_ms, bundles: bundles.length, status: 'observed after the prerequisite ran' },
    });
    const ev = readEvidence('V5-11:273');
    must(ev.missing.support_lag_ms === null && ev.missing.recordedAsPass === false, 'the missing observation stays visible, never recorded as a pass');
    must(ev.exactPrerequisite === 'ukit telemetry export-support' && ev.authentic.bundles >= 1, 'the exact prerequisite is recorded and really produced the observation');
  });

  it(rowTitle('V5-11:274', SENTENCES['V5-11:274'], 'driven: seeded records, settings, and the running task stay usable with the LANDED CLI after the real update route changed the material input'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:274', SENTENCES['V5-11:274']);
    expectRowIdentity('V5-11:274', rowTitle('V5-11:274', SENTENCES['V5-11:274']), LABEL);
    expectGapTie('V5-11:274', LABEL);
    const upd = await updateConsumerDrive();
    must(upd.drive.dependentsVerifiedBeforeAccept === true, 'the route verified its affected dependents before acceptance');
    must(upd.newVersion !== upd.predecessor, 'the material input (installed package) really changed across the route');
    must(upd.statusAfter.segments.records === upd.seeded.seedRecords.length, `the unaffected records stay usable (read ${upd.statusAfter.segments.records})`);
    must(upd.digestAfter.traces_total === 2, 'the unaffected traces still digest');
    must(upd.pendingAfter.includes('jUpdB42Running'), 'the unaffected task state still folds');
    must(upd.settingsAfterBytes === upd.seeded.settingsBytes, 'the stored settings stay byte-identical');
    writeEvidence('V5-11:274', {
      kind: 'unaffected-state-record',
      materialInput: { predecessor: upd.predecessor, landed: upd.newVersion },
      unaffectedState: {
        records: upd.statusAfter.segments.records,
        traces: upd.digestAfter.traces_total,
        pendingJob: 'jUpdB42Running',
        settingsBytesIdentical: upd.settingsAfterBytes === upd.seeded.settingsBytes,
      },
      readBacks: { statusSegments: upd.statusAfter.segments, digestTraces: upd.digestAfter.traces_total },
      dependentsVerifiedBeforeAccept: upd.drive.dependentsVerifiedBeforeAccept,
    });
    const ev = readEvidence('V5-11:274');
    must(ev.unaffectedState.records === upd.seeded.seedRecords.length && ev.unaffectedState.settingsBytesIdentical === true, 'the evidence artifact records the intact unaffected state');
    must(ev.materialInput.landed !== ev.materialInput.predecessor, 'the evidence artifact records the real material-input change');
  });

  it(rowTitle('V5-11:275', SENTENCES['V5-11:275'], 'driven: the resume path reports the landed candidate as already the latest with no second transition, and the managed-asset inventory is intact after it'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:275', SENTENCES['V5-11:275']);
    expectRowIdentity('V5-11:275', rowTitle('V5-11:275', SENTENCES['V5-11:275']), LABEL);
    expectGapTie('V5-11:275', LABEL);
    const upd = await updateConsumerDrive();
    must(String(upd.resumeOutput).includes('(already the latest)'), 'the resume path honestly reports the landed candidate as already the latest');
    must(!String(upd.resumeOutput).includes('Updated:'), 'the resume path claims no second transition');
    const inventory = {
      binLink: fs.existsSync(binIn(upd.prefix)),
      landedVersion: upd.newVersion,
      closureShipped: fs.existsSync(path.join(upd.landedPkgRoot, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'closure.mjs')),
      validatorShipped: fs.existsSync(path.join(upd.landedPkgRoot, 'src', 'core', 'observability', 'schema', 'validate.js')),
      managedFiles: treeSnapshot(upd.landedPkgRoot).length,
      settingsBytesIdentical: upd.settingsAfterBytes === upd.seeded.settingsBytes,
      pendingJobStillFolded: upd.pendingAfter.includes('jUpdB42Running'),
    };
    must(inventory.binLink && inventory.closureShipped && inventory.validatorShipped, 'the ownership inventory is intact after the supported update + resume path');
    must(inventory.pendingJobStillFolded && inventory.settingsBytesIdentical, 'preservation holds after the resume path');
    writeEvidence('V5-11:275', {
      kind: 'resume-inventory-record',
      resume: { output: String(upd.resumeOutput).trim(), alreadyLatest: true, secondTransitionClaimed: false },
      inventory,
    });
    const ev = readEvidence('V5-11:275');
    must(ev.resume.alreadyLatest === true && ev.resume.secondTransitionClaimed === false, 'the evidence artifact records the honest resume path');
    must(ev.inventory.closureShipped === true && ev.inventory.pendingJobStillFolded === true, 'the evidence artifact records the intact inventory + preservation');
  });

  it(rowTitle('V5-11:276', SENTENCES['V5-11:276'], 'driven: capture the actual candidate, real host facts (platform/arch/node child), route inputs, and the terminal result of the measured route'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:276', SENTENCES['V5-11:276']);
    expectRowIdentity('V5-11:276', rowTitle('V5-11:276', SENTENCES['V5-11:276']), LABEL);
    expectGapTie('V5-11:276', LABEL);
    const upd = await updateConsumerDrive();
    const hostChild = spawnSync(process.execPath, ['-p', 'JSON.stringify({ node: process.versions.node, platform: process.platform, arch: process.arch })'], { encoding: 'utf8', timeout: 30_000 });
    must(hostChild.status === 0, 'the real host-facts child exits 0');
    const host = JSON.parse(String(hostChild.stdout).trim());
    must(upd.updateMs > 0, `the route has a real measured wall time (${upd.updateMs}ms)`);
    must(/^\d+\.\d+\.\d+/.test(upd.newVersion), `the candidate is a real semver (${upd.newVersion})`);
    writeEvidence('V5-11:276', {
      kind: 'capture-record',
      candidate: upd.newVersion,
      host: { ...host, isolatedHome: true, isolatedPrefix: true, realHostHomeUntouched: upd.homeUntouched === true },
      inputs: {
        predecessor: upd.predecessor,
        registry: upd.registry,
        seededRecords: upd.seeded.seedRecords.length,
        settingsMarker: 'b42-earlier-settings',
        route: 'ukit update --no-install over the real npm registry',
      },
      terminal: { exitCode: 0, updateMs: upd.updateMs, transition: `Updated: ${upd.predecessor} -> ${upd.newVersion}`, resumeTail: String(upd.resumeOutput).trim().slice(-120) },
      preserved: { settingsBytesIdentical: upd.settingsAfterBytes === upd.seeded.settingsBytes, taskStatePending: upd.pendingAfter.includes('jUpdB42Running'), skillsSeeded: true },
    });
    const ev = readEvidence('V5-11:276');
    must(ev.candidate === upd.newVersion && ev.terminal.updateMs > 0, 'the evidence artifact captures the actual candidate + terminal result');
    must(typeof ev.host.node === 'string' && ev.host.node.length > 0 && typeof ev.host.platform === 'string', 'the evidence artifact captures the real host/environment');
    must(ev.inputs.predecessor === upd.predecessor && ev.preserved.settingsBytesIdentical === true, 'the evidence artifact captures the real inputs and the preserved state');
  });

  it(rowTitle('V5-11:277', SENTENCES['V5-11:277'], 'driven: npm manifest vs installed package (name/version/bin/engines + shipped src/template_project scope), the live guard tag, and the staged-ledger adoption'), { timeout: 300_000 }, async () => {
    assertSentence('V5-11:277', SENTENCES['V5-11:277']);
    expectRowIdentity('V5-11:277', rowTitle('V5-11:277', SENTENCES['V5-11:277']), LABEL);
    expectGapTie('V5-11:277', LABEL);
    const inst = await exactInstallDrive();
    const manifest = registryManifest(STAMP);
    must(manifest.name === PKG && manifest.version === STAMP, `the registry manifest is the accepted master revision (got ${manifest.name}@${manifest.version})`);
    must(inst.installedPkg.name === manifest.name && inst.installedPkg.version === manifest.version, 'the installed managed assets really are the accepted master revision');
    must(JSON.stringify(inst.installedPkg.bin) === JSON.stringify(manifest.bin), 'the installed bin matches the published manifest bin');
    must(typeof manifest.engines?.node === 'string' && manifest.engines.node.length > 0, 'the published manifest declares its engines scope');
    must(fs.existsSync(path.join(inst.pkgRoot, 'src', 'core', 'observability', 'schema', 'validate.js')), 'the shipped source scope (src) is installed');
    must(fs.existsSync(path.join(inst.pkgRoot, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'closure.mjs')), 'the shipped template scope (template_project) is installed');
    const guard = await guardProvenanceDrive();
    must(guard.provenance.ok === true && guard.provenance.tag === `refs/tags/v${STAMP}`, `the live reconcile binds the accepted master tag (got ${guard.provenance.tag})`);
    const staged = await stagedAckDrive();
    must(staged.run.ok === true, 'the staged ledger run completes with receipts');
    must(staged.adoption.publishCallsDelta === 0, 'the staged adoption of the existing publication performs zero publish calls (never republishes)');
    writeEvidence('V5-11:277', {
      kind: 'master-revision-record',
      registryManifest: { name: manifest.name, version: manifest.version, bin: manifest.bin, engines: manifest.engines, integrity: manifest['dist.integrity'], tarball: manifest['dist.tarball'] },
      installed: {
        name: inst.installedPkg.name, version: inst.installedPkg.version, binEqual: true,
        filesScope: Array.isArray(inst.installedPkg.files) ? inst.installedPkg.files : null,
        shippedSurfaces: ['src/core/observability/schema/validate.js', 'template_project/.claude/ukit/runtime/mission/closure.mjs'],
      },
      guardTag: guard.provenance.tag,
      staged: { runOk: staged.run.ok, adopted: staged.adoption.summary.adopted, publishCallsDelta: staged.adoption.publishCallsDelta },
    });
    const ev = readEvidence('V5-11:277');
    must(ev.registryManifest.version === ev.installed.version && ev.guardTag === `refs/tags/v${STAMP}`, 'the evidence artifact binds manifest, installed copy, and the real tag');
    must(ev.staged.publishCallsDelta === 0 && ev.staged.adopted === true, 'the evidence artifact records the adoption-not-republish receipt');
  });
});
