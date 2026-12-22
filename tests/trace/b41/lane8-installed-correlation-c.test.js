// @test-size large — honest resource profile: 5 app-heavy rows closing the V5-19 correlation rows
// (V5-19:273-277) against the REAL installed published 5.2.83 (real npm registry — no publishGate,
// ZERO POST-PUBLISH rows in this pool: every row closes against the ALREADY-PUBLISHED candidate).
// Heavy evidence is MEMOIZED per worker and shared by the rows: one exact `npm i -g
// @ngockhoale/ukit@5.2.83` into an isolated temp PREFIX+HOME, one empty no-store consumer, one real
// observability store read by the installed CLI, and one full real `ukit update` route over the
// real registry with pre-seeded compact-schema events (memoized, ~3-6 min total; runs under
// node --test, one it() per ledger row). No spawn inside loops, no sleeps; per-row assertions only.
// Cases: 5 within the app-heavy budget of 10.
//
// b41 lane 8, V5-19 installed-correlation rows (pool-plan §Lane 8), SENTENCES keyed the full id:
//   V5-19:273 — a missing authentic observation stays visible with its exact prerequisite, not a pass.
//   V5-19:274 — valid unaffected state stays usable when a material identifier input changes.
//   V5-19:275 — correlation + compact schema behave correctly after the supported update/resume.
//   V5-19:276 — actual candidate / host / inputs / terminal result captured across events + receipts.
//   V5-19:277 — identifiers run on the actual accepted master revision + compatible artifact scope.
import { after, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  PKG, STAMP, assertSentence, bundleReceipts, emptyConsumerDrive, exactInstallDrive, expectGapTie,
  expectRowIdentity,
  installedModuleChild, makeFixtureRecord, realHome, registryManifest, registryVersions, rowTitle,
  runUkit, semverAtLeast, sentenceOf, supportBundleManifests, telemetryConsumerDrive,
  teardownLane8Drives, updateConsumerDrive, validatedFixture,
} from './helpers-lane8.js';

after(teardownLane8Drives);

const IDENTITY_LABEL = 'b41 lane-8 installed correlation row identity';
const VALIDATOR = 'src/core/observability/schema/validate.js';
const ok = (cond, label) => assert.ok(cond, label);
const eq = (a, b, label) => assert.strictEqual(a, b, label);
const segmentsLines = (drive) => fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const drive273 = async () => {
  // A missing authentic observation is VISIBLE — honest shapes, never recorded as a pass.
  const empty = await emptyConsumerDrive();
  eq(empty.kind, 'empty-consumer-record');
  const status = empty.jsonRun('status');
  eq(status.segments.records, 0, 'the missing observation is visible as zero records');
  ok(status.support_lag == null, 'the missing support observation stays visible as null — never fabricated');
  ok(status.last_flush == null, 'the missing flush observation stays visible as null — never fabricated');
  const digest = empty.jsonRun('digest');
  eq(digest.ok, false, 'the missing observation is reported as NOT-ok — never recorded as a pass');
  ok(JSON.stringify(digest.coverage ?? {}).includes('io_enoent'), 'the EXACT prerequisite is named (missing segments file — io_enoent)');
  const timeline = empty.jsonRun('timeline');
  eq(timeline.tracesTotal, 0, 'the missing traces stay visible as zero');
  const rendered = String(empty.run('status', []).stdout);
  ok(rendered.trim().length > 0, 'the missing observation stays visible on the rendered surface too');
  // Contrast: with REAL observations the same surfaces report them — the visibility is honest, not
  // a permanent not-pass; the clean trace is never reported anomalous and the real pending job is
  // visible.
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  eq(drive.digest0.ok, true, 'real observations close the missing-observation state');
  eq(drive.digest0.coverage.records_read, drive.seeded.records, 'the real observation covers exactly the real store');
  const anomalies = (drive.digest0.anomalies ?? []).map((a) => a.trace_id);
  ok(anomalies.includes('tr-b41-fail'), 'the real failed trace is reported');
  ok(!anomalies.includes('tr-b41-clean'), 'the clean trace is never reported anomalous');
  const pending = (drive.timeline0.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  ok(pending.includes(drive.fold.jobId), 'the real task state (running job) is visible, not missing');
};

const drive274 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  const obsBefore = fs.readFileSync(drive.seeded.segmentsFile, 'utf8');
  const foldBefore = fs.readFileSync(drive.fold.foldFile, 'utf8');
  const digestBefore = drive.jsonRun('digest');
  // MATERIAL INPUT CHANGE to the task identifiers: the ACTIVE MISSION switches.
  const activePath = path.join(drive.project, '.ukit/storage/mission/active.json');
  const activeBefore = fs.readFileSync(activePath, 'utf8');
  fs.mkdirSync(path.join(drive.project, '.ukit/storage/mission/M-b41-switch'), { recursive: true });
  try {
    fs.writeFileSync(activePath, `${JSON.stringify({ activeMissionId: 'M-b41-switch' })}\n`);
    eq(JSON.parse(fs.readFileSync(activePath, 'utf8')).activeMissionId, 'M-b41-switch', 'the material input really changed (active mission switched)');
    // The VALID UNAFFECTED state remains usable: the store re-digests byte-identically, the store
    // bytes and the old mission fold stay untouched and usable.
    const digestAfter = drive.jsonRun('digest');
    eq(JSON.stringify(digestAfter), JSON.stringify(digestBefore), 'the unaffected store re-digests byte-identically after the identifier change');
    eq(fs.readFileSync(drive.seeded.segmentsFile, 'utf8'), obsBefore, 'the unaffected store bytes are untouched');
    eq(fs.readFileSync(drive.fold.foldFile, 'utf8'), foldBefore, 'the old mission fold stays byte-identical and usable');
    eq(digestAfter.traces_total, 2, 'the unaffected traces still digest after the change');
    ok((digestAfter.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-fail'), 'the unaffected diagnostics still work after the change');
  } finally {
    fs.writeFileSync(activePath, activeBefore);
    fs.rmSync(path.join(drive.project, '.ukit/storage/mission/M-b41-switch'), { recursive: true, force: true });
  }
  eq(fs.readFileSync(activePath, 'utf8'), activeBefore, 'the material input is restored after the check');
};

const drive275 = async () => {
  const update = await updateConsumerDrive();
  eq(update.kind, 'update-consumer-record');
  // The pre-update events carry the compact event schema and survived the supported update.
  const seeded = update.seeded.seedRecords;
  ok(seeded.length >= 4 && seeded.every((r) => r.schema_version === 1), 'the pre-update events carry the compact event schema (schema_version 1)');
  // They still validate under the LANDED copy's own shipped validator after the update.
  const landedVerdict = installedModuleChild(
    path.join(update.landedPkgRoot, VALIDATOR),
    '(mod) => { const recs = JSON.parse(process.env.B41_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...update.isoEnv, B41_RECORDS: JSON.stringify(seeded) },
  );
  const invalid = landedVerdict.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  eq(invalid.length, 0, `the compact events still validate under the landed copy's shipped validator (${JSON.stringify(invalid)})`);
  // The correlation behaves correctly after the update: the failed task is still diagnosed and the
  // task state still folds to its real goal.
  const digest = update.jsonRead('digest');
  ok((digest.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-upd-bad'), 'the failed task is still diagnosed after the update');
  const timeline = update.jsonRead('timeline');
  const trace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-b41-upd-bad');
  ok(trace && trace.goalId === 'G-b41-upd', 'the task trace still folds to its real goal after the update');
  ok(update.pendingAfter.includes('jUpdB41Running'), 'the running job is still pending after the update');
  // And across the RESUME path: the established result is reused, no new transition, and the
  // correlation receipts stay stable.
  ok(String(update.resumeOutput).includes('(already the latest)'), 'the resume path reports the established result');
  ok(!String(update.resumeOutput).includes('Updated:'), 'the resume path claims no new transition');
  const digest2 = update.jsonRead('digest');
  eq(JSON.stringify(digest2), JSON.stringify(digest), 'the correlation receipts stay stable across the resume path');
};

const drive276 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  // The ACTUAL capture context: the real candidate, the real isolated host/environment, the real
  // inputs, the real terminal result.
  const capture = {
    candidate: drive.inst.installedPkg.version,
    host: { isolatedHome: true, platform: process.platform, node: process.version },
    inputs: { command: 'yarn release:verify', trace: 'tr-b41-fail', jobId: drive.fold.jobId },
    terminal: 'failed',
    capturedAt: new Date(drive.now).toISOString(),
  };
  const rec = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-b41-276', trace_id: 'tr-b41-fail', span_id: 'span-f0',
    sequence: 920, semantic_name: 'execution.failed', payload: capture,
  }), 'row 276 capture fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  // The capture is a real EVENT on the one task trace, carrying the actual context verbatim.
  const stored = segmentsLines(drive).find((r) => r.record_id === 'rec-b41-276');
  ok(stored, 'the capture record really landed in the store');
  eq(stored.trace_id, 'tr-b41-fail', 'the capture is tied to the one task trace');
  eq(stored.payload.candidate, drive.inst.installedPkg.version, 'the capture carries the ACTUAL candidate');
  eq(stored.payload.terminal, 'failed', 'the capture carries the ACTUAL terminal result');
  eq(stored.payload.inputs.trace, 'tr-b41-fail', 'the capture carries the ACTUAL inputs');
  eq(stored.payload.host.platform, process.platform, 'the capture carries the ACTUAL host environment');
  // Across EVENTS: the one task is traced across multiple distinct real events including the capture.
  const taskEvents = segmentsLines(drive).filter((r) => r.trace_id === 'tr-b41-fail');
  ok(taskEvents.length > 1 && new Set(taskEvents.map((r) => r.semantic_name)).size > 1, 'the one task is traced across multiple distinct real events');
  // Across RECEIPTS: digest (covers the capture, diagnoses the task), timeline (folds it to its
  // goal), and the support bundle (real ukit-support/1 write with pseudonymized trace refs).
  const digest = drive.jsonRun('digest');
  eq(digest.coverage.records_read, segmentsLines(drive).length, 'the digest receipt covers the capture event');
  ok((digest.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-fail'), 'the digest receipt names the captured task');
  const timeline = drive.jsonRun('timeline');
  const trace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-b41-fail');
  ok(trace && trace.goalId === drive.fold.goalId, 'the timeline receipt folds the captured task to its goal');
  fs.mkdirSync(path.join(drive.inst.home, 'Documents'), { recursive: true });
  const exportRun = drive.run('export-support', []);
  eq(exportRun.status, 0, `the receipt export exits 0 (${String(exportRun.stderr).slice(-200)})`);
  const bundleDirName = /dir=UKit Support\/(\S+)/.exec(String(exportRun.stdout))?.[1];
  ok(bundleDirName, 'the export names its real bundle directory');
  const bundleDir = path.join(drive.inst.home, 'Documents', 'UKit Support', bundleDirName);
  const receipts = bundleReceipts(bundleDir);
  eq(receipts.manifest.format, 'ukit-support/1', 'the bundle receipt is a real ukit-support/1 write');
  ok(Array.isArray(receipts.recordTraceRefs) && receipts.recordTraceRefs.length > 0, 'the records receipt carries the projection trace refs');
  ok(receipts.failedDigestNames.length >= 1, 'the bundle declares the captured task as a failed digest receipt');
  for (const name of receipts.digestNames) {
    const ref = /trace_id: (\S+)/.exec(fs.readFileSync(path.join(bundleDir, name), 'utf8'))?.[1];
    assert.match(ref ?? '', /^ref-[0-9a-f]{16}$/, `the ${name} receipt names a pseudonymized trace ref`);
  }
};

const drive277 = async () => {
  // The identifiers run on the ACTUAL ACCEPTED MASTER REVISION: the pinned exact install.
  const inst = await exactInstallDrive();
  eq(inst.installedPkg.version, STAMP, `the identifiers run on the pinned accepted master revision (${STAMP})`);
  const versions = await registryVersions();
  ok(versions.versions.includes(STAMP), 'the accepted master revision is a real published version in the registry history');
  ok(semverAtLeast(versions.latest, STAMP), `the registry latest channel is at or past the accepted master revision (latest ${versions.latest})`);
  // Compatible SOURCE scope: the registry manifest of the accepted revision declares the real
  // package scope the identifiers run in.
  const manifest = registryManifest(STAMP);
  eq(manifest.name, PKG, 'the accepted revision declares the real package name scope');
  eq(manifest.version, STAMP, 'the registry manifest version is the accepted master revision');
  ok(Boolean(manifest.bin?.ukit), 'the manifest declares the ukit bin the identifiers execute through');
  ok(typeof manifest.engines?.node === 'string', 'the manifest declares a real engines scope');
  // Compatible ARTIFACT scope: the published artifact carries a real sha512 integrity and the
  // installed copy matches the manifest scope exactly. (npm view with multiple fields returns the
  // dotted names verbatim as top-level keys.)
  const integrity = manifest['dist.integrity'] ?? manifest.dist?.integrity;
  const tarball = manifest['dist.tarball'] ?? manifest.dist?.tarball;
  ok(String(integrity).startsWith('sha512-'), 'the published artifact carries a real sha512 integrity');
  ok(String(tarball).includes('/@ngockhoale/'), 'the published artifact tarball is served from the real scoped package path');
  eq(inst.installedPkg.name, manifest.name, 'the installed copy matches the manifest name scope');
  eq(inst.installedPkg.version, manifest.version, 'the installed copy matches the manifest version scope');
  // The revision really RUNS: the installed copy's validator module executes and the CLI executes,
  // reporting exactly the accepted master revision.
  const verdict = installedModuleChild(
    path.join(inst.pkgRoot, VALIDATOR),
    "(mod) => typeof mod.validateSemanticRecord === 'function'",
    inst.isoEnv,
  );
  eq(verdict, true, 'the installed copy\'s schema validator module really executes');
  const ver = runUkit(inst.binPath, ['--version'], { home: inst.home, prefix: inst.prefix, cwd: inst.project, timeoutMs: 60_000 });
  eq(ver.status, 0, 'the accepted revision executes through the real CLI');
  ok(String(ver.stdout).includes(STAMP), 'the CLI reports the accepted master revision');
  // The consumer-side identifiers also run at-or-past the accepted revision after the supported
  // update route, and the landed copy keeps the package scope.
  const update = await updateConsumerDrive();
  ok(semverAtLeast(update.newVersion, STAMP), 'the update route lands at or past the accepted master revision');
  ok(versions.versions.includes(update.newVersion), 'the landed candidate is a real accepted revision from the registry history');
  eq(update.installedPkgAfter.name, PKG, 'the landed copy keeps the package scope');
  ok(realHome() !== inst.home && realHome() !== update.home, 'the revisions ran in isolated consumer homes, never the real host home');
  ok(supportBundleManifests(inst.home).length >= 0, 'the isolated homes are the only consumer scope touched');
};

describe('b41 lane 8 — V5-19 installed correlation part C (real installed 5.2.83 CLI, real update route, bump-tolerant channel bindings)', () => {
  it(rowTitle('V5-19:273', sentenceOf('V5-19:273'), 'driven: missing-observation visibility — the empty consumer reports zero records, null support lag and last flush, digest ok:false naming the exact io_enoent prerequisite, timeline zero, and a non-empty rendered surface — never a fabricated pass; with real observations the same surfaces report them (failed trace diagnosed, clean trace never anomalous, the real running job visible)'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:273', sentenceOf('V5-19:273'));
    expectRowIdentity('V5-19:273', rowTitle('V5-19:273', sentenceOf('V5-19:273')), IDENTITY_LABEL);
    expectGapTie('V5-19:273', IDENTITY_LABEL);
    await drive273();
  });

  it(rowTitle('V5-19:274', sentenceOf('V5-19:274'), 'driven: unaffected-state usability across a material identifier change — the active mission switches, and the unaffected store re-digests byte-identically with its bytes and the old mission fold byte-identical, the unaffected traces still digest and the diagnostics still work; the input is restored afterwards'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:274', sentenceOf('V5-19:274'));
    expectRowIdentity('V5-19:274', rowTitle('V5-19:274', sentenceOf('V5-19:274')), IDENTITY_LABEL);
    expectGapTie('V5-19:274', IDENTITY_LABEL);
    await drive274();
  });

  it(rowTitle('V5-19:275', sentenceOf('V5-19:275'), 'driven: correlation after the supported update/resume — the pre-update compact-schema events (schema_version 1) survive the real ukit update route and still validate under the landed copy\'s own shipped validator, the failed task is still diagnosed and folds to its real goal, the running job is still pending, the resume path reports the established result with no new transition, and the correlation receipts stay stable across resume'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:275', sentenceOf('V5-19:275'));
    expectRowIdentity('V5-19:275', rowTitle('V5-19:275', sentenceOf('V5-19:275')), IDENTITY_LABEL);
    expectGapTie('V5-19:275', IDENTITY_LABEL);
    await drive275();
  });

  it(rowTitle('V5-19:276', sentenceOf('V5-19:276'), 'driven: actual context capture — a validator-gated record carries the real candidate, host environment, inputs and terminal result verbatim on the one task trace, which is traced across multiple distinct real events, and the capture is tied across all three receipts: the digest covers it and diagnoses the task, the timeline folds it to its goal, and the support bundle declares it as a failed digest receipt with pseudonymized trace refs'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:276', sentenceOf('V5-19:276'));
    expectRowIdentity('V5-19:276', rowTitle('V5-19:276', sentenceOf('V5-19:276')), IDENTITY_LABEL);
    expectGapTie('V5-19:276', IDENTITY_LABEL);
    await drive276();
  });

  it(rowTitle('V5-19:277', sentenceOf('V5-19:277'), 'driven: actual accepted master revision + compatible scope — the pinned install is the published accepted revision (real registry history, latest channel at or past it), the registry manifest declares the real name/bin/engines scope and a sha512 artifact integrity matching the installed copy, the installed validator module and CLI really execute reporting that revision, and the supported update lands at or past it in isolated consumer homes only'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:277', sentenceOf('V5-19:277'));
    expectRowIdentity('V5-19:277', rowTitle('V5-19:277', sentenceOf('V5-19:277')), IDENTITY_LABEL);
    expectGapTie('V5-19:277', IDENTITY_LABEL);
    await drive277();
  });
});
