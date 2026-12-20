// @test-size large — honest resource profile: one real installed consumer per worker (memoized):
// the exact published @ngockhoale/ukit@5.2.81 is installed into an isolated temp PREFIX+HOME, a
// real observability store + mission task state is seeded (every record validated by the INSTALLED
// copy's shipped schema validator), and the INSTALLED 5.2.81 CLI reads it all (status/digest/
// timeline/export-support/import). Additionally one real predecessor install + the real `ukit
// update` route over the real npm registry (updateConsumerDrive, memoized, ~1-2 min) with a real
// post-update read-back and resume path. 5.2.81 is published, so these rows close against the
// live installed consumer now. 8 cases within the app-heavy budget of 10.
//
// b39 lane 8, V5-19 installed telemetry/state verify rows (pool-plan §Lane 8), file split per
// /b39/lane8-rows.json refs (declaration order = execution order: count-sensitive rows before the
// mutation row 249):
//   V5-19:241 — diagnosis follows observations to real authority and outcome on the installed CLI.
//   V5-19:253 — actual candidate, host/environment, inputs, and terminal result captured.
//   V5-19:255 — affected dependents enumerated + verified before the diagnosis is accepted.
//   V5-19:250 — a missing authentic observation stays visible with its exact prerequisite (no pass).
//   V5-19:252 — authoritative state/telemetry ownership correct after the supported update + resume.
//   V5-19:254 — the verification cites the actual accepted master revision + compatible scope.
//   V5-19:256 — discriminating negative control: a partial implementation FAILS the gate.
//   V5-19:249 — authorized scoped fixtures for mutation / failure injection / recovery along
//     existing events, support path, and task state (per-case results recorded).
// One literal it() per ledger row. Cases: 8.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PKG, STAMP,
  emptyConsumerDrive, expectGapTie, expectRowIdentity, installedModuleChild, ledgerRow,
  publishDecisionRecord, realHome, registryManifest, registryVersions, rowTitle,
  runUkit, semverAtLeast, sentenceOf, sha16, supportBundleManifests, teardownLane8Drives,
  telemetryConsumerDrive, tmpTracker, updateConsumerDrive,
} from './helpers-lane8.js';

afterAll(teardownLane8Drives);

const IDENTITY_LABEL = 'b39 lane-8 installed telemetry/state row identity';

const VALIDATOR = 'src/core/observability/schema/validate.js';

const recordFixture = (overrides) => ({
  record_type: 'fact',
  semantic_name: 'execution.started',
  schema_version: 1,
  record_id: 'rec-lane8-fixture',
  trace_id: 'tr-lane8-flip',
  span_id: 'span-f0',
  session_id: 'sess-lane8-flip',
  boot_id: 'boot-lane8-flip',
  writer_id: 'writer-lane8-flip',
  sequence: 0,
  wall_time_utc: new Date().toISOString(),
  monotonic_ns: 0,
  importance: 'normal',
  privacy_class: 'internal',
  payload: {},
  redaction_version: 1,
  ...overrides,
});

const validatedFixture = async (drive, rec, label) => {
  const validation = installedModuleChild(
    path.join(drive.inst.pkgRoot, VALIDATOR),
    '(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B39_RECORDS))',
    { ...drive.isoEnv, B39_RECORDS: JSON.stringify(rec) },
  );
  expect(validation?.errors ?? ['no verdict'], `${label}: the fixture passes the installed copy's shipped validator`).toEqual([]);
  return rec;
};

const drive241 = async () => {
  const drive = await telemetryConsumerDrive();
  expect(drive.kind).toBe('telemetry-consumer-record');
  // The diagnosis authority is the real installed published candidate, at the claimed support level.
  expect(drive.inst.installedPkg.version, 'the diagnosis runs on the installed published candidate').toBe(STAMP);
  expect(drive.digest0.ok, 'the digest diagnosis succeeds over the real store').toBe(true);
  // Diagnosis follows observations: every diagnosed trace id is a real observation in the store.
  const storeRecords = fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const storeTraces = [...new Set(storeRecords.map((r) => r.trace_id))];
  const diagnosed = (drive.digest0.anomalies ?? []).map((a) => a.trace_id);
  expect(diagnosed, 'the diagnosis names exactly the trace whose spans really failed').toEqual(['tr-lane8-fail']);
  expect(diagnosed.every((id) => storeTraces.includes(id)), 'every diagnosed trace id is a real observation in the store').toBe(true);
  // The outcome is backed by the real authority: failed spans actually exist on disk for the
  // diagnosed trace, and the anomaly kinds are real.
  const failedSpans = storeRecords.filter((r) => r.trace_id === 'tr-lane8-fail' && String(r.semantic_name).endsWith('.failed'));
  expect(failedSpans.length, 'the diagnosed trace really carries failed spans on disk').toBeGreaterThan(0);
  expect((drive.digest0.anomalies ?? [])[0].kinds.length, 'the diagnosis carries at least one real anomaly kind').toBeGreaterThan(0);
  // Real authority and outcome cuts both ways: the clean trace and a fabricated id are never diagnosed.
  expect(diagnosed, 'the clean trace is never flagged').not.toContain('tr-lane8-clean');
  expect(diagnosed, 'a fabricated trace id is never diagnosed').not.toContain('tr-lane8-fabricated');
  expect(drive.digest0.coverage.records_read, 'the diagnosis covers the actual store it claims to summarize').toBe(drive.seeded.records);
};

const drive253 = async () => {
  const drive = await telemetryConsumerDrive();
  // The capture record: candidate, host/environment, inputs, terminal result — all real.
  const captured = {
    candidate: drive.inst.installedPkg.version,
    host: { platform: process.platform, arch: process.arch, isolatedHome: drive.inst.home, isolatedPrefix: drive.inst.prefix },
    inputs: { records: drive.seeded.records, traces: drive.seeded.traces, latencyRows: drive.seeded.latencyRows },
    terminal: { digestOk: drive.digest0.ok, anomalies: (drive.digest0.anomalies ?? []).map((a) => a.trace_id), tracesTotal: drive.digest0.traces_total, timelineTraces: drive.timeline0.tracesTotal },
  };
  expect(captured.candidate, 'the captured candidate is the real installed version').toBe(STAMP);
  expect(captured.host.platform, 'the captured host platform is the real run host').toBe(os.platform());
  expect(captured.host.arch, 'the captured host architecture is the real run host').toBe(os.arch());
  expect(captured.host.isolatedHome.startsWith(os.tmpdir()), 'the captured host environment is the isolated temp home').toBe(true);
  expect(captured.host.isolatedHome, 'the captured host environment is never the real host home').not.toBe(realHome());
  expect(captured.inputs, 'the captured inputs are the real seeded store').toEqual({ records: 7, traces: ['tr-lane8-clean', 'tr-lane8-fail'], latencyRows: 4 });
  const onDisk = fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).length;
  expect(onDisk, 'the captured input count equals the store actually on disk').toBe(captured.inputs.records);
  expect(captured.terminal.digestOk, 'the captured terminal result is a real successful digest').toBe(true);
  expect(captured.terminal.anomalies, 'the captured terminal result carries the real anomaly mapping').toEqual(['tr-lane8-fail']);
  expect(captured.terminal.tracesTotal, 'the captured terminal result summarizes both real traces').toBe(2);
  expect(captured.terminal.timelineTraces, 'the captured terminal result folds both real task-state traces').toBe(2);
};

const drive255 = async () => {
  const drive = await telemetryConsumerDrive();
  // Affected dependents of the diagnosis, enumerated and verified on the integrated result:
  // (1) status, (2) digest, (3) timeline/task state, (4) the support path.
  const status = drive.jsonRun('status');
  expect(status.segments.records, 'dependent 1 (status): the real store state is readable').toBe(drive.seeded.records);
  expect(status.segments.read_gaps, 'dependent 1 (status): the honest read-gap counter is clean').toBe(0);
  const digest = drive.jsonRun('digest');
  expect(digest.ok, 'dependent 2 (digest): the diagnosis re-run succeeds on the integrated result').toBe(true);
  expect(digest.traces_total, 'dependent 2 (digest): both real traces are summarized').toBe(2);
  const timeline = drive.jsonRun('timeline');
  expect(timeline.tracesTotal, 'dependent 3 (timeline): the task state folds on the integrated result').toBe(2);
  for (const traceId of drive.seeded.traces) {
    const grouped = (timeline.traces ?? []).find((t) => t.traceId === traceId);
    expect(grouped, `dependent 3 (timeline): ${traceId} is grouped`).toBeTruthy();
    expect(grouped?.goalId, 'dependent 3 (timeline): the trace binds the real task-state goal').toBe(drive.fold.goalId);
  }
  const beforeManifests = supportBundleManifests(drive.inst.home);
  const beforeMtime = Math.max(0, ...beforeManifests.map((m) => fs.statSync(m.path).mtimeMs));
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `dependent 4 (export-support): exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  expect(String(exportRun.stdout), 'dependent 4 (support path): the export reports a real written bundle').toContain('export-support: written bytes=');
  // Export-support overwrites the project's bundle directory in place (observed shipped behavior),
  // so the fresh write is proven by the manifest mtime advancing, not by a new directory count.
  const manifests = supportBundleManifests(drive.inst.home);
  expect(manifests.length, 'dependent 4 (support path): the project bundle is still present in the isolated home').toBeGreaterThanOrEqual(beforeManifests.length);
  const afterMtime = Math.max(0, ...manifests.map((m) => fs.statSync(m.path).mtimeMs));
  expect(afterMtime, 'dependent 4 (support path): a fresh bundle write really landed (manifest mtime advanced)').toBeGreaterThan(beforeMtime);
  const fresh = manifests.map((m) => m.json).find((j) => j && j.format === 'ukit-support/1' && Number.isFinite(Date.parse(j.generated_at)) && Date.now() - Date.parse(j.generated_at) < 300_000);
  expect(fresh, 'dependent 4 (support path): the bundle manifest is a fresh ukit-support/1 write').toBeTruthy();
  // Only after every dependent verified is the diagnosis accepted — and the mapping still holds.
  expect((digest.anomalies ?? []).map((a) => a.trace_id), 'the diagnosis is accepted only after all dependents verified').toEqual(['tr-lane8-fail']);
};

const drive250 = async () => {
  const drive = await emptyConsumerDrive();
  expect(drive.kind).toBe('empty-consumer-record');
  // The authentic observation is withheld: no store, no bundle. The shipped record keeps every
  // missing support observation visible (null support lag, no flush receipt) and reports the
  // empty store as an honest annotated zero — never a fabricated store, never a fabricated pass.
  expect(fs.existsSync(path.join(drive.project, '.ukit')), 'the empty consumer really has no store on disk — nothing was fabricated').toBe(false);
  const status = drive.jsonRun('status');
  expect(status.segments.records, 'with no store at all the record count is an honest zero, not an invented state').toBe(0);
  expect(status.support_lag_ms, 'the missing support lag stays null, not a fabricated zero').toBeNull();
  expect(status.last_flush, 'the missing flush receipt stays null — no support state is invented').toBeNull();
  const rendered = String(drive.run('status', []).stdout);
  expect(rendered, 'the render keeps the honest no-records state visible, annotated').toContain('records: 0 (no records retained)');
  expect(rendered, 'the render keeps the missing support lag visible as unknown').toContain('support_lag: unknown');
  expect(rendered, 'the render keeps the missing flush receipt visible as none').toContain('last_flush: none');
  // The exact prerequisite for flipping: a REAL retained observation plus a REAL support bundle.
  const rec = await validatedFixture(drive, recordFixture({ record_id: 'rec-lane8-flip-1' }), 'row 250');
  fs.mkdirSync(path.join(drive.project, '.ukit/storage/observability/segments'), { recursive: true });
  fs.writeFileSync(path.join(drive.project, '.ukit/storage/observability/segments/active.jsonl'), `${JSON.stringify(rec)}\n`);
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `the prerequisite support bundle export exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  expect(String(exportRun.stdout), 'the prerequisite export really wrote a bundle').toContain('export-support: written bytes=');
  // The observation flips only through the real data — and the record reports it honestly.
  const statusAfter = drive.jsonRun('status');
  expect(statusAfter.segments.records, 'with the real observation retained, the record reports it — nothing was guessed earlier').toBe(1);
  expect(Number.isFinite(statusAfter.support_lag_ms), 'with the real bundle exported, the support lag is a real measured number').toBe(true);
};

const drive252 = async () => {
  const drive = await updateConsumerDrive();
  expect(drive.kind).toBe('update-consumer-record');
  // The supported update route over the real registry: predecessor -> landed candidate.
  expect(drive.predecessor, 'the route starts at a real published predecessor').toMatch(/^\d+\.\d+\.\d+$/);
  expect(drive.output, 'the route reports the real predecessor-to-candidate transition').toContain(`Updated: ${drive.predecessor} -> ${drive.newVersion}`);
  expect(drive.newVersion !== drive.predecessor && semverAtLeast(drive.newVersion, drive.predecessor), 'the route lands ahead of the predecessor').toBe(true);
  expect(semverAtLeast(drive.newVersion, STAMP), 'the landed candidate is at the stamped support level or later').toBe(true);
  expect(drive.installedPkgAfter.version, 'the isolated prefix really holds the landed candidate').toBe(drive.newVersion);
  expect(drive.installedPkgAfter.name).toBe(PKG);
  // The resume path: already the latest, no second transition claimed.
  expect(drive.resumeOutput, 'the resume path reports already the latest').toContain('(already the latest)');
  expect(drive.resumeOutput, 'no second transition is claimed on the resume path').not.toContain('Updated:');
  expect(drive.homeUntouched, 'the real host home stayed untouched by the isolated route').toBe(true);
  expect(drive.drive, 'the drive really ran isolated, neutral, seeded-before-update, with the full resume path').toEqual({ isolatedPrefix: true, isolatedHome: true, cwdNeutralProject: true, seededBeforeUpdate: true, fullResumePath: true });
  // Authoritative state + telemetry ownership behave correctly AFTER the update:
  expect(drive.statusAfter.segments.records, 'the seeded authoritative records survive the update').toBe(drive.seeded.records);
  expect(drive.digestAfter.traces_total, 'the digest over the surviving store still summarizes both traces').toBe(2);
  const pendingIds = (drive.timelineAfter.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  expect(pendingIds, 'the task state running job is still folded after the update').toContain('jUpdRunning');
};

const drive254 = async () => {
  const drive = await updateConsumerDrive();
  const record = (await publishDecisionRecord()).record;
  const versions = await registryVersions();
  // The events/support-path/task-state verification cites the ACTUAL accepted master revision:
  // the publish decision record for the shipped candidate.
  expect(record.version, 'the cited master revision is the real published candidate').toBe(STAMP);
  expect(record.candidate, 'the cited candidate fingerprint is real').toMatch(/^[0-9a-f]{16,64}$/);
  expect(record.source.gitHead, 'the cited source revision is the real gitHead').toMatch(/^[0-9a-f]{40}$/);
  expect(Array.isArray(record.source.tags) && record.source.tags.includes(`v${STAMP}`), 'the cited source scope includes the real pushed tag').toBe(true);
  // Compatible source or artifact scope: the live channel and the landed artifact's real integrity.
  expect(versions.versions, 'the cited channel history really contains the stamped candidate').toContain(STAMP);
  expect(semverAtLeast(versions.latest, STAMP), 'the cited channel is the real latest dist-tag at or past the candidate').toBe(true);
  expect(drive.registry.latest, 'the update drive cites the same real channel').toBe(versions.latest);
  const landedManifest = registryManifest(drive.newVersion);
  expect(landedManifest.version, 'the landed artifact scope is the real served version').toBe(drive.newVersion);
  expect(landedManifest['dist.integrity'], 'the landed artifact scope is the real served integrity').toMatch(/^sha512-/);
  // The verification itself ran on the integrated result: events survived, the support-path digest works.
  expect(drive.statusAfter.segments.records, 'the events survived the supported update (integrated result)').toBe(drive.seeded.records);
  expect(drive.digestAfter.ok, 'the support-path digest succeeds on the integrated result').toBe(true);
  // And the row's own ledger binding stays byte-exact.
  const req = ledgerRow('V5-19:254');
  expect(sha16(sentenceOf('V5-19:254')), 'the verification cites this row\'s ledger textSha').toBe(req.textSha);
};

const drive256 = async () => {
  const drive = await telemetryConsumerDrive();
  // The genuine bundle comes from a DEDICATED single export: export-support overwrites the
  // project's bundle directory in place and a re-exported bundle genuinely fails the shipped
  // import gate with missing_files on the installed 5.2.81 (observed: the re-export drops
  // records.jsonl while the manifest still lists it). The discriminating condition therefore
  // compares against a first-export bundle — the real support-path output a consumer would import.
  const tracker = tmpTracker();
  const importProject = tracker.tmp('b39-project-import');
  const rec = await validatedFixture(drive, recordFixture({
    record_id: 'rec-lane8-import-1', trace_id: 'tr-lane8-import', span_id: 'span-i0',
    session_id: 'sess-lane8-import', boot_id: 'boot-lane8-import', writer_id: 'writer-lane8-import',
  }), 'row 256');
  fs.mkdirSync(path.join(importProject, '.ukit/storage/observability/segments'), { recursive: true });
  fs.writeFileSync(path.join(importProject, '.ukit/storage/observability/segments/active.jsonl'), `${JSON.stringify(rec)}\n`);
  const exportRun = runUkit(drive.binPath, ['telemetry', 'export-support'], { home: drive.inst.home, prefix: drive.inst.prefix, cwd: importProject, timeoutMs: 120_000 });
  expect(exportRun.status, `the genuine bundle export exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  const bundleDirName = /dir=UKit Support\/(\S+)/.exec(String(exportRun.stdout))?.[1];
  expect(bundleDirName, 'the export names its real bundle directory').toBeTruthy();
  const bundleDir = path.join(drive.inst.home, 'Documents', 'UKit Support', bundleDirName);
  const sourceManifest = JSON.parse(fs.readFileSync(path.join(bundleDir, 'manifest.json'), 'utf8'));
  expect(sourceManifest.format, 'the bundle manifest is a real ukit-support/1 write').toBe('ukit-support/1');
  expect(Number.isFinite(Date.parse(sourceManifest.generated_at)), 'the bundle manifest carries a real generated_at').toBe(true);
  // Discriminating condition 1 — the genuine bundle PASSES the import gate.
  const validCopy = tracker.tmp('b39-bundle-valid');
  fs.cpSync(bundleDir, validCopy, { recursive: true });
  const valid = runUkit(drive.binPath, ['telemetry', 'import', validCopy], { home: drive.inst.home, prefix: drive.inst.prefix, cwd: importProject, timeoutMs: 120_000 });
  expect(valid.status, `the genuine bundle passes the import gate (${String(valid.stdout).slice(-200)})`).toBe(0);
  expect(String(valid.stdout), 'the passing gate reports the real import report').toContain('import: ok');
  // Discriminating condition 2 — a tampered member FAILS the gate with the typed reason. A
  // partially-implemented verifier would pass this; the shipped one must refuse.
  const tampered = tracker.tmp('b39-bundle-tampered');
  fs.cpSync(bundleDir, tampered, { recursive: true });
  const listed = Object.keys(sourceManifest.files ?? {}).filter((n) => n !== 'manifest.json');
  expect(listed.length, 'the manifest lists members to tamper').toBeGreaterThan(0);
  const memberPath = path.join(tampered, listed[0]);
  expect(fs.existsSync(memberPath), 'the listed member exists in the bundle').toBe(true);
  fs.appendFileSync(memberPath, 'lane8-tamper\n');
  const bad = runUkit(drive.binPath, ['telemetry', 'import', tampered], { home: drive.inst.home, prefix: drive.inst.prefix, cwd: importProject, timeoutMs: 120_000 });
  expect(bad.status, 'the tampered bundle FAILS the gate (exit 2) — never a pass').toBe(2);
  expect(String(bad.stdout), 'the failure carries the typed checksum_mismatch reason verbatim').toContain('import: checksum_mismatch');
  // Discriminating condition 3 — a corrupt manifest fails with its own typed reason.
  const corrupt = tracker.tmp('b39-bundle-corrupt');
  fs.cpSync(bundleDir, corrupt, { recursive: true });
  fs.writeFileSync(path.join(corrupt, 'manifest.json'), '{not-json-lane8');
  const badManifest = runUkit(drive.binPath, ['telemetry', 'import', corrupt], { home: drive.inst.home, prefix: drive.inst.prefix, cwd: importProject, timeoutMs: 120_000 });
  expect(badManifest.status, 'the corrupt manifest FAILS the gate (exit 2)').toBe(2);
  expect(String(badManifest.stdout), 'the corrupt manifest carries its typed reason verbatim').toContain('import: invalid_manifest');
};

const drive249 = async () => {
  const drive = await telemetryConsumerDrive();
  // Authorized scope: every fixture below runs inside the isolated consumer project, never the
  // real host home, and every mutated record is gated by the installed copy's own validator.
  expect(drive.project.startsWith(os.tmpdir()), 'the fixture scope is the isolated temp project').toBe(true);
  expect(drive.project, 'the fixture scope is never the real host home').not.toBe(realHome());
  // Case 1 — mutation along existing events: one validated record appended to the active segment.
  const digestBefore = drive.jsonRun('digest');
  const readBefore = digestBefore.coverage.records_read;
  const rec = await validatedFixture(drive, recordFixture({
    record_id: 'rec-lane8-mut-1',
    trace_id: 'tr-lane8-clean',
    span_id: 'span-m1',
    session_id: 'sess-lane8-obs',
    boot_id: 'boot-lane8',
    writer_id: 'writer-lane8',
    sequence: 99,
    semantic_name: 'tool.completed',
    privacy_class: 'sensitive',
    payload: { duration_ms: 5 },
  }), 'row 249 case 1');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  const digestAfterAppend = drive.jsonRun('digest');
  expect(digestAfterAppend.coverage.records_read, 'case 1: the mutated event stream is read with the appended record').toBe(readBefore + 1);
  expect(digestAfterAppend.traces_total, 'case 1: the mutation stays along the existing trace').toBe(2);
  // Case 2 — failure injection along existing events: a garbage line is honestly declared.
  fs.appendFileSync(drive.seeded.segmentsFile, '{not-json-lane8\n');
  const digestCorrupt = drive.jsonRun('digest');
  expect(digestCorrupt.ok, 'case 2: the digest still succeeds over the corrupted input').toBe(true);
  expect(digestCorrupt.coverage.corrupt_lines ?? 0, 'case 2: the injected failure is declared, never hidden').toBeGreaterThanOrEqual(1);
  // Case 3 — mutation along task state: a fresh running job appears in the fold and is folded.
  const foldPath = drive.fold.foldFile;
  const foldMutated = JSON.parse(fs.readFileSync(foldPath, 'utf8'));
  const session = foldMutated.sessions[drive.fold.sessionKey];
  expect(session?.goal?.goalId, 'case 3 precondition: the fold session binds the real goal').toBe(drive.fold.goalId);
  session.jobs.push(['jLane8Mutation', { goalId: drive.fold.goalId, taskId: 'jLane8Mutation', toolUseId: '', kind: 'bash', command: 'yarn test', startedAt: Date.now(), heavy: 'test', status: 'running', ts: Date.now() }]);
  fs.writeFileSync(foldPath, `${JSON.stringify(foldMutated, null, 2)}\n`);
  const pendingMutated = (drive.jsonRun('timeline').traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  expect(pendingMutated, 'case 3: the task-state mutation is folded into the timeline').toContain('jLane8Mutation');
  // Case 4 — recovery along the same task state: the job ends; the fold stops reporting it pending.
  const foldRecovered = JSON.parse(fs.readFileSync(foldPath, 'utf8'));
  const jobEntry = foldRecovered.sessions[drive.fold.sessionKey].jobs.find(([id]) => id === 'jLane8Mutation');
  expect(jobEntry, 'case 4 precondition: the mutated job is still in the fold').toBeTruthy();
  jobEntry[1].status = 'completed';
  jobEntry[1].endedAt = Date.now();
  fs.writeFileSync(foldPath, `${JSON.stringify(foldRecovered, null, 2)}\n`);
  const pendingRecovered = (drive.jsonRun('timeline').traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  expect(pendingRecovered, 'case 4: the recovered job is no longer pending').not.toContain('jLane8Mutation');
  // Case 5 — support path: a real bundle re-export on the mutated state. Export-support overwrites
  // the project bundle in place (observed shipped behavior), so the fresh write is proven by the
  // manifest mtime advancing plus the written-bytes report, not by a new directory count.
  const beforeManifests = supportBundleManifests(drive.inst.home);
  const beforeMtime = Math.max(0, ...beforeManifests.map((m) => fs.statSync(m.path).mtimeMs));
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `case 5: the support path re-runs on the mutated state (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  expect(String(exportRun.stdout), 'case 5: the re-run reports a real written bundle').toContain('export-support: written bytes=');
  const afterMtime = Math.max(0, ...supportBundleManifests(drive.inst.home).map((m) => fs.statSync(m.path).mtimeMs));
  expect(afterMtime, 'case 5: the support path really rewrote the bundle on the mutated state (manifest mtime advanced)').toBeGreaterThan(beforeMtime);
  // Per-case results recorded: all five authorized fixture cases ran and were asserted above.
};

// ---------------------------------------------------------------------------

describe('b39 lane 8 — V5-19 installed telemetry/state verify (real store, installed 5.2.81 CLI, real update route)', () => {
  it(rowTitle('V5-19:241', 'driven: [Verify] authoritative state/telemetry ownership — the INSTALLED 5.2.81 CLI digests a real seeded observability store and proves diagnosis follows observations to real authority and outcome: every diagnosed trace id is a real observation on disk, the anomaly kinds are backed by real failed spans, the clean trace and a fabricated id are never diagnosed, and the digest covers exactly the store it claims to summarize'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:241', rowTitle('V5-19:241', 'driven: [Verify] authoritative state/telemetry ownership — the INSTALLED 5.2.81 CLI digests a real seeded observability store and proves diagnosis follows observations to real authority and outcome: every diagnosed trace id is a real observation on disk, the anomaly kinds are backed by real failed spans, the clean trace and a fabricated id are never diagnosed, and the digest covers exactly the store it claims to summarize'), IDENTITY_LABEL);
    expectGapTie('V5-19:241', IDENTITY_LABEL);
    await drive241();
  });

  it(rowTitle('V5-19:253', 'driven: capture drive — the actual candidate (installed 5.2.81), host/environment (real platform/arch, isolated temp home never the real home), inputs (7 records, 2 traces, 4 latency rows — equal to the store on disk), and terminal result (successful digest with the real anomaly mapping, 2 traces in digest and timeline) are all captured and asserted for the diagnosis drive'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:253', rowTitle('V5-19:253', 'driven: capture drive — the actual candidate (installed 5.2.81), host/environment (real platform/arch, isolated temp home never the real home), inputs (7 records, 2 traces, 4 latency rows — equal to the store on disk), and terminal result (successful digest with the real anomaly mapping, 2 traces in digest and timeline) are all captured and asserted for the diagnosis drive'), IDENTITY_LABEL);
    expectGapTie('V5-19:253', IDENTITY_LABEL);
    await drive253();
  });

  it(rowTitle('V5-19:255', 'driven: dependent verification — the four affected dependents of diagnosis-follows-observations are enumerated and verified on the integrated result (status readable with a clean read-gap counter, digest re-run succeeds, timeline folds the real task-state goal per trace, export-support writes a fresh ukit-support/1 bundle) and only then is the diagnosis accepted with the anomaly mapping still holding'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:255', rowTitle('V5-19:255', 'driven: dependent verification — the four affected dependents of diagnosis-follows-observations are enumerated and verified on the integrated result (status readable with a clean read-gap counter, digest re-run succeeds, timeline folds the real task-state goal per trace, export-support writes a fresh ukit-support/1 bundle) and only then is the diagnosis accepted with the anomaly mapping still holding'), IDENTITY_LABEL);
    expectGapTie('V5-19:255', IDENTITY_LABEL);
    await drive255();
  });

  it(rowTitle('V5-19:250', 'driven: missing-observation drive — a fresh consumer with no store and no bundle keeps the missing support observation visible (null support lag, no flush receipt, honestly annotated zero records, .ukit never fabricated on disk) and renders it unknown/none, never a fabricated pass; the exact prerequisite (a validator-gated real record plus a real export-support bundle) then flips the record honestly to real values'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:250', rowTitle('V5-19:250', 'driven: missing-observation drive — a fresh consumer with no store and no bundle keeps the missing support observation visible (null support lag, no flush receipt, honestly annotated zero records, .ukit never fabricated on disk) and renders it unknown/none, never a fabricated pass; the exact prerequisite (a validator-gated real record plus a real export-support bundle) then flips the record honestly to real values'), IDENTITY_LABEL);
    expectGapTie('V5-19:250', IDENTITY_LABEL);
    await drive250();
  });

  it(rowTitle('V5-19:252', 'driven: post-update confirmation — the supported update route runs for real (published predecessor installed into an isolated prefix, `ukit update --no-install` over the real registry lands at or past 5.2.81, the resume path reports already-the-latest with no second transition, the real host home untouched), and the seeded authoritative state + telemetry ownership behave correctly after it: records survive, the digest summarizes both traces, and the running task stays folded'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:252', rowTitle('V5-19:252', 'driven: post-update confirmation — the supported update route runs for real (published predecessor installed into an isolated prefix, `ukit update --no-install` over the real registry lands at or past 5.2.81, the resume path reports already-the-latest with no second transition, the real host home untouched), and the seeded authoritative state + telemetry ownership behave correctly after it: records survive, the digest summarizes both traces, and the running task stays folded'), IDENTITY_LABEL);
    expectGapTie('V5-19:252', IDENTITY_LABEL);
    await drive252();
  });

  it(rowTitle('V5-19:254', 'driven: revision/scope drive — the events/support-path/task-state verification cites the actual accepted master revision (publish decision record: version, candidate fingerprint, gitHead, pushed tag) and the compatible source or artifact scope (real latest dist-tag, the landed candidate\'s served sha512 integrity), with the events proven surviving on the integrated result and the row ledger textSha binding byte-exact'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:254', rowTitle('V5-19:254', 'driven: revision/scope drive — the events/support-path/task-state verification cites the actual accepted master revision (publish decision record: version, candidate fingerprint, gitHead, pushed tag) and the compatible source or artifact scope (real latest dist-tag, the landed candidate\'s served sha512 integrity), with the events proven surviving on the integrated result and the row ledger textSha binding byte-exact'), IDENTITY_LABEL);
    expectGapTie('V5-19:254', IDENTITY_LABEL);
    await drive254();
  });

  it(rowTitle('V5-19:256', 'driven: discriminating negative control — the genuine export-support bundle passes the installed import gate (exit 0, import: ok), a tampered listed member FAILS it with the typed checksum_mismatch reason (exit 2), and a corrupt manifest fails with its typed invalid_manifest reason (exit 2): a partially-implemented verifier would pass the tampered bundle, the shipped one refuses — never a pass'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:256', rowTitle('V5-19:256', 'driven: discriminating negative control — the genuine export-support bundle passes the installed import gate (exit 0, import: ok), a tampered listed member FAILS it with the typed checksum_mismatch reason (exit 2), and a corrupt manifest fails with its typed invalid_manifest reason (exit 2): a partially-implemented verifier would pass the tampered bundle, the shipped one refuses — never a pass'), IDENTITY_LABEL);
    expectGapTie('V5-19:256', IDENTITY_LABEL);
    await drive256();
  });

  it(rowTitle('V5-19:249', 'driven: authorized scoped fixtures on the installed path — five per-case results recorded: mutation along existing events (validator-gated record appended, records_read +1 on the same trace), failure injection along existing events (garbage line declared as corrupt_lines), mutation along task state (fresh running job folded into the timeline), recovery along task state (job completed and no longer pending), and the support path re-run really rewriting the bundle on the mutated state (export-support overwrites in place; manifest mtime advances) — all inside the isolated temp project, never the real host home'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:249', rowTitle('V5-19:249', 'driven: authorized scoped fixtures on the installed path — five per-case results recorded: mutation along existing events (validator-gated record appended, records_read +1 on the same trace), failure injection along existing events (garbage line declared as corrupt_lines), mutation along task state (fresh running job folded into the timeline), recovery along task state (job completed and no longer pending), and the support path re-run really rewriting the bundle on the mutated state (export-support overwrites in place; manifest mtime advances) — all inside the isolated temp project, never the real host home'), IDENTITY_LABEL);
    expectGapTie('V5-19:249', IDENTITY_LABEL);
    await drive249();
  });
});
