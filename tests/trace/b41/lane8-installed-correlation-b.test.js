// @test-size large — honest resource profile: 5 app-heavy rows closing the V5-19 correlation rows
// (V5-19:268-272) against the REAL installed published 5.2.83 (real npm registry — no publishGate,
// ZERO POST-PUBLISH rows in this pool: every row closes against the ALREADY-PUBLISHED candidate).
// All heavy evidence is MEMOIZED per worker and shared by the rows: one exact `npm i -g
// @ngockhoale/ukit@5.2.83` into an isolated temp PREFIX+HOME, one real observability store
// (validator-gated records + task-state fold + hook-latency rows) read by the installed CLI, and
// one empty no-store consumer (memoized, ~2-4 min total; runs under node --test, one it() per
// ledger row). No spawn inside loops, no sleeps; per-row assertions only. Cases: 5 within the
// app-heavy budget of 10.
//
// b41 lane 8, V5-19 installed-correlation rows (pool-plan §Lane 8), SENTENCES keyed the full id:
//   V5-19:268 — a task trace reevaluated across events + receipts after a material input change.
//   V5-19:269 — the correlation claim stays open until the authoritative result is observable.
//   V5-19:270 — user-facing results/diagnostics of the identifiers usable in the normal workflow.
//   V5-19:271 — identifiers exercised through the supported runtime boundary (fixture + policy).
//   V5-19:272 — authorized scoped fixtures for mutation / failure injection / recovery.
import { after, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertSentence, bundleReceipts, emptyConsumerDrive, expectGapTie, expectRowIdentity,
  installedModuleChild, makeFixtureRecord, realHome, rowTitle, runUkit, sentenceOf,
  supportBundleManifests, telemetryConsumerDrive, teardownLane8Drives, validatedFixture,
} from './helpers-lane8.js';

after(teardownLane8Drives);

const IDENTITY_LABEL = 'b41 lane-8 installed correlation row identity';
const VALIDATOR = 'src/core/observability/schema/validate.js';
const ok = (cond, label) => assert.ok(cond, label);
const eq = (a, b, label) => assert.strictEqual(a, b, label);
const segmentsLines = (drive) => fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
const exportBundle = (drive) => {
  fs.mkdirSync(path.join(drive.inst.home, 'Documents'), { recursive: true });
  const exportRun = drive.run('export-support', []);
  eq(exportRun.status, 0, `the support export exits 0 (${String(exportRun.stderr).slice(-200)})`);
  const bundleDirName = /dir=UKit Support\/(\S+)/.exec(String(exportRun.stdout))?.[1];
  ok(bundleDirName, 'the export names its real bundle directory');
  return path.join(drive.inst.home, 'Documents', 'UKit Support', bundleDirName);
};

const drive268 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  const beforeRecords = segmentsLines(drive);
  const beforeDigest = drive.jsonRun('digest');
  ok(beforeRecords.some((r) => r.trace_id === 'tr-b41-fail'), 'the one task really exists in the store before the change');
  // MATERIAL INPUT CHANGE before final integration: a validator-gated new event lands on the SAME
  // task trace.
  const rec = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-b41-268', trace_id: 'tr-b41-fail', span_id: 'span-b1',
    sequence: 900, semantic_name: 'tool.completed', privacy_class: 'sensitive', payload: { duration_ms: 12 },
  }), 'row 268 material-change fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  // REEVALUATE the trace across events: the same task now spans more real events, still the
  // compact event schema.
  const afterRecords = segmentsLines(drive);
  const taskEvents = afterRecords.filter((r) => r.trace_id === 'tr-b41-fail');
  eq(taskEvents.length, beforeRecords.filter((r) => r.trace_id === 'tr-b41-fail').length + 1, 'the material input really changed the task trace');
  ok(new Set(taskEvents.map((r) => r.semantic_name)).size > 1, 'the traced task spans distinct semantic events');
  ok(taskEvents.every((r) => r.schema_version === 1), 'every correlated event carries the compact event schema (schema_version 1)');
  // The receipts REEVALUATE to the changed reality: digest, timeline and the support receipts are
  // taken AFTER the change and reflect it exactly.
  const digest = drive.jsonRun('digest');
  eq(digest.coverage.records_read, afterRecords.length, 'the reevaluated digest covers exactly the changed store');
  eq(digest.traces_total, beforeDigest.traces_total, 'the change extends the same task trace — the trace count is unchanged');
  ok((digest.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-fail'), 'the reevaluated digest receipt still names the task trace');
  const timeline = drive.jsonRun('timeline');
  const trace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-b41-fail');
  ok(trace && trace.goalId === drive.fold.goalId, 'the reevaluated timeline receipt still folds the task trace to its real goal');
  ok((trace?.pending ?? []).map((p) => p.id).includes(drive.fold.jobId), 'the task state (running job) still folds after the change');
  // ACTUAL RECEIPTS after the change: a real export whose bundle checksum-links its digest
  // receipts to their written bytes and carries the records receipt the digests tie to.
  const bundleDir = exportBundle(drive);
  const receipts = bundleReceipts(bundleDir);
  eq(receipts.manifest.format, 'ukit-support/1', 'the bundle manifest is a real ukit-support/1 write');
  ok(receipts.digestNames.length >= 1, 'the bundle carries real digest receipts after the change');
  ok(receipts.failedDigestNames.length >= 1, 'the bundle still declares the failed task trace after the change');
  for (const name of receipts.digestNames) {
    const bytes = fs.readFileSync(path.join(bundleDir, name));
    const entry = receipts.manifest.files[name];
    eq(entry.sha256, `sha256:${sha256Hex(bytes)}`, `the ${name} receipt checksum exactly links to its written bytes`);
    eq(entry.bytes, bytes.length, `the ${name} receipt byte count exactly links to its written bytes`);
  }
  ok(Array.isArray(receipts.recordTraceRefs) && receipts.recordTraceRefs.length > 0, 'the records receipt ties the digests to their source records');
};

const drive269 = async () => {
  // The claimed effect (correlation + compact event schema) stays OPEN while nothing authoritative
  // can be observed: the empty consumer reports honest missing-observation shapes, never a pass.
  const empty = await emptyConsumerDrive();
  eq(empty.kind, 'empty-consumer-record');
  const status = empty.jsonRun('status');
  eq(status.segments.records, 0, 'the empty consumer reports zero observed records — no fabricated events');
  ok(status.support_lag == null, 'the missing support observation stays visibly null (never a fabricated lag)');
  ok(status.last_flush == null, 'the missing flush observation stays visibly null');
  const digest = empty.jsonRun('digest');
  eq(digest.ok, false, 'the digest reports NOT-ok over the missing store — never a fabricated pass');
  ok(JSON.stringify(digest.coverage ?? {}).includes('io_enoent'), 'the exact prerequisite (missing segments file — io_enoent) is named');
  const timeline = empty.jsonRun('timeline');
  eq(timeline.tracesTotal, 0, 'the timeline honestly reports zero observed traces');
  // The claim CLOSES only when the actual authoritative result is observable: the real seeded
  // store is observed by the installed CLI.
  const drive = await telemetryConsumerDrive();
  eq(drive.digest0.ok, true, 'the authoritative store observation is ok — the open claim now has a real result');
  eq(drive.digest0.coverage.records_read, drive.seeded.records, 'the observed result covers exactly the real store');
  eq(drive.digest0.traces_total, 2, 'the observed result folds the real traces');
  const record = {
    openState: `digest.ok=${digest.ok} over the missing store (prerequisite named)`,
    closedState: `digest.ok=${drive.digest0.ok} over the real observed store`,
  };
  ok(record.openState.includes('false') && record.closedState.includes('true'), 'the open->closed transition is recorded with the real observed values');
};

const drive270 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  // The authoritative JSON diagnostics name the real identifiers.
  const digest = drive.jsonRun('digest');
  ok((digest.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-fail'), 'the JSON diagnostic names the failed task trace');
  const timeline = drive.jsonRun('timeline');
  const trace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-b41-fail');
  ok(trace && trace.goalId === drive.fold.goalId, 'the JSON diagnostic folds the task trace to its real goal id');
  // The RENDERED normal-workflow surfaces are real non-empty user-facing output naming identifiers.
  const rendered = ['status', 'digest', 'timeline'].map((sub) => String(drive.run(sub, []).stdout));
  for (const [sub, text] of [['status', rendered[0]], ['digest', rendered[1]], ['timeline', rendered[2]]]) {
    ok(text.trim().length > 0, `the rendered \`${sub}\` surface is usable non-empty user-facing output`);
  }
  const joined = rendered.join('\n');
  ok(['jB41Running', 'G-b41-obs', 'M-b41-obs', 'tr-b41-fail', 'tr-b41-clean'].some((id) => joined.includes(id)), 'the rendered output names real project/task/operation/candidate identifiers');
  // The CLI surface itself is usable in the normal workflow: --version names the installed
  // candidate; --help lists the telemetry command.
  const common = { home: drive.inst.home, prefix: drive.inst.prefix, cwd: drive.project, timeoutMs: 60_000 };
  const verRun = runUkit(drive.binPath, ['--version'], common);
  eq(verRun.status, 0, `ukit --version exits 0 (${String(verRun.stderr).slice(-200)})`);
  ok(String(verRun.stdout).includes(drive.inst.installedPkg.version), 'the --version surface names the installed candidate');
  const helpRun = runUkit(drive.binPath, ['--help'], common);
  eq(helpRun.status, 0, `ukit --help exits 0 (${String(helpRun.stderr).slice(-200)})`);
  ok(String(helpRun.stdout).includes('telemetry'), 'the --help surface lists the telemetry command');
  // Identifiers do not leak across projects: a second fresh project observes zero traces.
  const fresh = drive.inst.tracker.tmp('b41-project-isolated');
  const iso = runUkit(drive.binPath, ['telemetry', 'timeline', '--json'], { ...common, cwd: fresh, timeoutMs: 120_000 });
  eq(iso.status, 0, `the second project's timeline exits 0 (${String(iso.stderr).slice(-200)})`);
  eq(JSON.parse(String(iso.stdout).trim()).tracesTotal, 0, 'the second project observes zero traces — project identifiers scope the result');
};

const drive271 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  // SUPPORTED RUNTIME BOUNDARY = the installed copy's shipped schema validator + the installed CLI.
  // The INTENDED fixture passes the shipped validator and is exercisable through the CLI boundary.
  const intended = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-b41-271', trace_id: 'tr-b41-clean', span_id: 'span-d0',
    sequence: 905, semantic_name: 'execution.completed', payload: { outcome: 'ok' },
  }), 'row 271 intended fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(intended)}\n`);
  const digest = drive.jsonRun('digest');
  eq(digest.coverage.records_read, segmentsLines(drive).length, 'the intended fixture is exercisable through the CLI boundary (digested)');
  // POLICY: a fixture violating the schema policy is rejected by the shipped validator, naming the
  // exact policy error, and never reaches the store.
  const bad = makeFixtureRecord(drive, {
    record_id: 'rec-b41-271-bad', trace_id: 'tr-b41-clean',
    sequence: 906, semantic_name: 'not.a.real.semantic',
  });
  const verdict = installedModuleChild(
    path.join(drive.inst.pkgRoot, VALIDATOR),
    "(mod) => mod.validateSemanticRecord(JSON.parse(process.env.B41_RECORDS))",
    { ...drive.isoEnv, B41_RECORDS: JSON.stringify(bad) },
  );
  ok(Array.isArray(verdict.errors) && verdict.errors.length > 0, 'the policy-violating fixture is rejected by the shipped validator');
  ok(JSON.stringify(verdict).includes('unknown semantic name'), 'the rejection names the exact policy error (unknown semantic name)');
  ok(!segmentsLines(drive).some((r) => r.record_id === 'rec-b41-271-bad'), 'the rejected fixture never reaches the store');
  // SUPPORT POLICY at the bundle boundary: raw task ids never reach written bytes — receipts are
  // pseudonymized per projection (digest-<hex16>.md naming trace_id: ref-<hex16>) and
  // checksum-linked to their written bytes.
  const bundleDir = exportBundle(drive);
  const receipts = bundleReceipts(bundleDir);
  eq(receipts.manifest.format, 'ukit-support/1', 'the bundle manifest is a real ukit-support/1 write');
  const bundleFiles = Object.keys(receipts.manifest.files ?? {});
  ok(bundleFiles.length > 0, 'the manifest lists the real written files');
  for (const name of bundleFiles) {
    const bytes = fs.readFileSync(path.join(bundleDir, name)).toString('utf8');
    ok(!bytes.includes('tr-b41-clean') && !bytes.includes('tr-b41-fail'), `${name}: raw task ids never reach written bytes`);
  }
  ok(receipts.summaryDigestNames.length === receipts.digestNames.length, 'the manifest lists exactly the digests the SUMMARY declares');
  for (const name of receipts.digestNames) {
    const bytes = fs.readFileSync(path.join(bundleDir, name));
    const entry = receipts.manifest.files[name];
    const ref = /trace_id: (\S+)/.exec(bytes.toString('utf8'))?.[1];
    ok(bytes.length > 0, `the ${name} receipt is a real non-empty write`);
    assert.match(ref ?? '', /^ref-[0-9a-f]{16}$/, `the ${name} receipt names its exact (pseudonymized) task trace id`);
    eq(entry.sha256, `sha256:${sha256Hex(bytes)}`, `the ${name} receipt checksum exactly links to its written bytes`);
    eq(entry.bytes, bytes.length, `the ${name} receipt byte count exactly links to its written bytes`);
    ok(receipts.recordTraceRefs.includes(ref), `the ${name} receipt's trace ref appears in the records receipt`);
  }
  // The boundary ran in the isolated home — the real host home is out of scope.
  ok(realHome() !== drive.inst.home, 'the runtime boundary ran in the isolated home, never the real host home');
};

const drive272 = async () => {
  const drive = await telemetryConsumerDrive();
  eq(drive.kind, 'telemetry-consumer-record');
  // (1) MUTATION: an authorized validator-gated scoped append to the identifiers' store.
  const before = segmentsLines(drive);
  const rec = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-b41-272', trace_id: 'tr-b41-clean', span_id: 'span-e0',
    sequence: 910, semantic_name: 'tool.started', privacy_class: 'sensitive',
  }), 'row 272 mutation fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  const after = segmentsLines(drive);
  eq(after.length, before.length + 1, 'the authorized mutation lands exactly one scoped record');
  const digest = drive.jsonRun('digest');
  eq(digest.coverage.records_read, after.length, 'the digest observes exactly the scoped mutation');
  // (2) FAILURE INJECTION: the injected failed task is observable through the real diagnostics.
  ok(after.some((r) => r.trace_id === 'tr-b41-fail' && String(r.semantic_name).endsWith('.failed')), 'the injected failure fixture really carries failed spans on disk');
  ok((digest.anomalies ?? []).map((a) => a.trace_id).includes('tr-b41-fail'), 'the injected failure is diagnosed by the real digest');
  const timeline = drive.jsonRun('timeline');
  const trace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-b41-fail');
  ok(trace && trace.goalId === drive.fold.goalId, 'the injected failure folds to the real task-state goal');
  // (3) RECOVERY: a fresh CLI re-digest recovers the same stable view over the mutated store, and
  // a fresh export lands a real recovery receipt in the isolated home.
  const digest2 = drive.jsonRun('digest');
  eq(JSON.stringify(digest2), JSON.stringify(digest), 'the re-digest recovers the same stable view over the mutated store');
  const bundleDir = exportBundle(drive);
  const receipts = bundleReceipts(bundleDir);
  eq(receipts.manifest.format, 'ukit-support/1', 'the recovery receipt is a real ukit-support/1 bundle');
  ok(supportBundleManifests(drive.inst.home).some((m) => m.json?.format === 'ukit-support/1'), 'the recovery receipt is a real bundle manifest in the isolated home');
  // SCOPED: the mutation stayed inside the temp consumer; the real host home is untouched.
  ok(drive.seeded.segmentsFile.startsWith(drive.project), 'the scoped fixture mutation stayed inside the isolated consumer project');
  ok(realHome() !== drive.inst.home, 'the real host home stayed outside the fixture scope');
};

describe('b41 lane 8 — V5-19 installed correlation part B (real installed 5.2.83 CLI over isolated consumers, bump-tolerant channel bindings)', () => {
  it(rowTitle('V5-19:268', sentenceOf('V5-19:268'), 'driven: reevaluation after a material input change — a validator-gated new event lands on the one task trace before final integration, the trace reevaluates across more distinct real events still carrying the compact schema, and every receipt (digest, timeline fold, support bundle with checksum-linked digest receipts and the records receipt) is retaken after the change and reflects it exactly'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:268', sentenceOf('V5-19:268'));
    expectRowIdentity('V5-19:268', rowTitle('V5-19:268', sentenceOf('V5-19:268')), IDENTITY_LABEL);
    expectGapTie('V5-19:268', IDENTITY_LABEL);
    await drive268();
  });

  it(rowTitle('V5-19:269', sentenceOf('V5-19:269'), 'driven: open-until-observed — the empty consumer reports honest missing-observation shapes (zero records, null support lag and last flush, digest ok:false naming the exact io_enoent prerequisite, timeline zero) and never a fabricated pass; the claim closes only when the real validator-gated store is observed by the installed CLI (digest ok:true covering exactly the real records)'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:269', sentenceOf('V5-19:269'));
    expectRowIdentity('V5-19:269', rowTitle('V5-19:269', sentenceOf('V5-19:269')), IDENTITY_LABEL);
    expectGapTie('V5-19:269', IDENTITY_LABEL);
    await drive269();
  });

  it(rowTitle('V5-19:270', sentenceOf('V5-19:270'), 'driven: user-facing usability of the identifiers — the JSON diagnostics name the failed task trace and fold it to its real goal id, the rendered status/digest/timeline surfaces are non-empty usable output naming real project/task/operation/candidate identifiers, --version names the installed candidate, --help lists the telemetry command, and a second fresh project observes zero traces (identifiers scope the result, no leakage)'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:270', sentenceOf('V5-19:270'));
    expectRowIdentity('V5-19:270', rowTitle('V5-19:270', sentenceOf('V5-19:270')), IDENTITY_LABEL);
    expectGapTie('V5-19:270', IDENTITY_LABEL);
    await drive270();
  });

  it(rowTitle('V5-19:271', sentenceOf('V5-19:271'), 'driven: identifiers through the supported runtime boundary with intended fixture and policy — the intended fixture passes the installed copy\'s shipped validator and digests through the installed CLI, a policy-violating fixture is rejected naming the exact unknown-semantic error and never reaches the store, and the support boundary pseudonymizes every receipt (no raw task ids in any written byte, ref-<hex16> trace refs, checksum-linked digest receipts) inside the isolated home'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:271', sentenceOf('V5-19:271'));
    expectRowIdentity('V5-19:271', rowTitle('V5-19:271', sentenceOf('V5-19:271')), IDENTITY_LABEL);
    expectGapTie('V5-19:271', IDENTITY_LABEL);
    await drive271();
  });

  it(rowTitle('V5-19:272', sentenceOf('V5-19:272'), 'driven: authorized scoped fixtures along the identifiers — a validator-gated mutation appends exactly one record the digest observes, the injected failed task is diagnosed by the real digest and folds to its real goal, a fresh re-digest recovers the same stable view over the mutated store, a fresh export lands a real ukit-support/1 recovery receipt, and every mutation stayed scoped to the isolated consumer with the real home untouched'), { timeout: 300_000 }, async () => {
    assertSentence('V5-19:272', sentenceOf('V5-19:272'));
    expectRowIdentity('V5-19:272', rowTitle('V5-19:272', sentenceOf('V5-19:272')), IDENTITY_LABEL);
    expectGapTie('V5-19:272', IDENTITY_LABEL);
    await drive272();
  });
});
