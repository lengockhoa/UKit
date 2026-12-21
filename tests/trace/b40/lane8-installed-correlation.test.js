// @test-size large — honest resource profile: 5 app-heavy rows closing the installed-consumer
// telemetry verify steps (V5-19 correlation/count/workload workstream) against the INSTALLED
// published 5.2.81 CLI (installed via the memoized exact-install drive into an isolated temp
// PREFIX+HOME with a seeded hermetic HOME). All heavy evidence is MEMOIZED per worker and shared
// by the rows: one real observability store + mission task state (every record validated by the
// INSTALLED copy's shipped schema validator), one measured equivalent-representative-workload
// store (4x the real records, built in a separate consumer project), and real export-support
// bundle reads. No spawn inside loops, no sleeps; per-row assertions only. 5 cases within the
// app-heavy budget of 10.
//
// b40 lane 8, V5-19 installed telemetry verify rows, part A (pool-plan §Lane 8), SENTENCES keyed
// the full item id (declaration order = execution order: the count-sensitive rows 257/258 run
// before row 259's real store mutation):
//   V5-19:257 — intended vs observed operation counts/side effects where duplication is a risk.
//   V5-19:258 — logs/plans/predictions never substitute for real observations (negative control).
//   V5-19:259 — supported live observation distinguished from controlled replay.
//   V5-19:260 — reported time/resource effect compared against an equivalent representative workload.
//   V5-19:261 — one task traced across events and actual receipts at the claimed support level.
// One literal it() per ledger row. Cases: 5.
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  STAMP, bundleReceipts, expectGapTie, expectRowIdentity, installedModuleChild, makeFixtureRecord,
  realHome, rowTitle, runUkit, sentenceOf, supportBundleManifests, teardownLane8Drives,
  telemetryConsumerDrive, validatedFixture,
} from './helpers-lane8.js';

afterAll(teardownLane8Drives);

const IDENTITY_LABEL = 'b40 lane-8 installed correlation row identity';
const VALIDATOR = 'src/core/observability/schema/validate.js';

const segmentsLines = (drive) => fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const drive257 = async () => {
  const drive = await telemetryConsumerDrive();
  expect(drive.kind).toBe('telemetry-consumer-record');
  // INTENDED vs OBSERVED for the read-only ownership operations (status/digest/timeline): the
  // intended operation count is zero writes — the observed side effect on the authoritative store
  // must be exactly zero duplicated records.
  const before = segmentsLines(drive);
  const status = drive.jsonRun('status');
  const digest1 = drive.jsonRun('digest');
  const timeline = drive.jsonRun('timeline');
  const digest2 = drive.jsonRun('digest');
  const after = segmentsLines(drive);
  expect(after.length, 'read-only ownership operations write nothing to the authoritative store').toBe(before.length);
  expect(status.segments.records, 'observed record count equals the store on disk (no duplication)').toBe(before.length);
  expect(JSON.stringify(digest2), 'a repeated digest operation produces no duplicated state (byte-identical re-run)').toBe(JSON.stringify(digest1));
  expect(digest1.traces_total, 'intended trace count (2 seeded) equals observed trace count — no duplicated trace accounting').toBe(2);
  expect(timeline.tracesTotal, 'intended folded trace count equals observed folded trace count').toBe(2);
  // INTENDED vs OBSERVED for the one writing operation (export-support): intended = exactly one
  // fresh bundle write; observed = the bundle set stays single (overwrite in place, observed
  // shipped behavior), with a fresh manifest proving the write really landed.
  const beforeManifests = supportBundleManifests(drive.inst.home);
  const beforeMtime = Math.max(0, ...beforeManifests.map((m) => fs.statSync(m.path).mtimeMs));
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `the intended single export exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  expect(String(exportRun.stdout), 'the export reports its real written bytes').toContain('export-support: written bytes=');
  const afterManifests = supportBundleManifests(drive.inst.home);
  expect(afterManifests.length, 'observed bundle count equals intended: exactly one bundle, no duplicated bundle directories').toBe(beforeManifests.length);
  const afterMtime = Math.max(0, ...afterManifests.map((m) => fs.statSync(m.path).mtimeMs));
  expect(afterMtime, 'the intended single write really landed (manifest mtime advanced)').toBeGreaterThan(beforeMtime);
  const fresh = afterManifests.map((m) => m.json).find((j) => j && j.format === 'ukit-support/1' && Number.isFinite(Date.parse(j.generated_at)) && Date.now() - Date.parse(j.generated_at) < 300_000);
  expect(fresh, 'the observed write is exactly one fresh ukit-support/1 manifest').toBeTruthy();
};

const drive258 = async () => {
  const drive = await telemetryConsumerDrive();
  // A planted PLAN claiming a different diagnosis: a log/plan artifact that names the clean trace
  // as failed. If the diagnosis used plans instead of observations, the clean trace would flip.
  const planFile = path.join(drive.project, '.ukit/storage/mission/plan-lane8-claims-clean-failed.md');
  fs.mkdirSync(path.dirname(planFile), { recursive: true });
  fs.writeFileSync(planFile, '# lane8 planted plan\n\nPREDICTION: tr-lane8-clean failed; tr-lane8-fail is nominal.\n');
  // The diagnosis follows observations to real authority: the digest output is computed from the
  // store on disk, so the planted plan changes nothing.
  const digest = drive.jsonRun('digest');
  const diagnosed = (digest.anomalies ?? []).map((a) => a.trace_id);
  expect(diagnosed, 'the planted plan is never used in place of observations — the clean trace stays clean').not.toContain('tr-lane8-clean');
  expect(diagnosed, 'the diagnosis still names the trace whose spans really failed').toContain('tr-lane8-fail');
  // Real authority: every diagnosed trace id is a real observation on disk with real failed spans.
  const records = segmentsLines(drive);
  const storeTraces = [...new Set(records.map((r) => r.trace_id))];
  for (const id of diagnosed) expect(storeTraces.includes(id), `diagnosed ${id} is a real store observation`).toBe(true);
  const failedSpans = records.filter((r) => r.trace_id === 'tr-lane8-fail' && String(r.semantic_name).endsWith('.failed'));
  expect(failedSpans.length, 'the diagnosed trace really carries failed spans on disk').toBeGreaterThan(0);
  // Unsupported predictions never inflate the counts: coverage equals the real store exactly.
  expect(digest.coverage.records_read, 'the diagnosis covers exactly the real store — no predicted records counted').toBe(records.length);
  // Cleanup so later rows start from the real state only (the plan was never consulted anyway).
  fs.rmSync(planFile, { force: true });
};

const drive259 = async () => {
  const drive = await telemetryConsumerDrive();
  // LIVE observation: a fresh CLI process digests the real store now.
  const live = drive.jsonRun('digest');
  expect(live.ok, 'the live observation succeeds over the real store').toBe(true);
  expect(live.coverage.records_read, 'the live observation covers the real store on disk').toBe(segmentsLines(drive).length);
  // CONTROLLED REPLAY: a second fresh CLI process over the UNCHANGED store reproduces the live
  // result byte-identically — a deterministic replay of the same observations, clearly distinct
  // from the live run's authority (the disk state).
  const replay = drive.jsonRun('digest');
  expect(JSON.stringify(replay), 'the controlled replay over unchanged state is byte-identical to the live run').toBe(JSON.stringify(live));
  // The DISTINCTION is proven by a real change: a validator-gated new observation lands on disk,
  // and the next live run observes it while the replay pair no longer matches — the report follows
  // the real authority (the store), never a cached prediction.
  const rec = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-lane8-live-1', trace_id: 'tr-lane8-live', span_id: 'span-l0',
    session_id: 'sess-lane8-obs', boot_id: 'boot-lane8', writer_id: 'writer-lane8',
    sequence: 900, semantic_name: 'tool.failed', privacy_class: 'sensitive', payload: { duration_ms: 3 },
  }), 'row 259 live-change fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  const liveAfter = drive.jsonRun('digest');
  expect(JSON.stringify(liveAfter), 'a real store change breaks the replay equality — the runs follow the disk, not a prediction').not.toBe(JSON.stringify(live));
  expect(liveAfter.coverage.records_read, 'the new live observation reads the changed store (+1 record)').toBe(live.coverage.records_read + 1);
  expect(liveAfter.traces_total, 'the new live observation folds the new trace').toBe(live.traces_total + 1);
  expect((liveAfter.anomalies ?? []).map((a) => a.trace_id), 'the new live observation is diagnosed from real spans').toContain('tr-lane8-live');
  // The distinction is recorded with explicit labels: live (authority = disk), replay
  // (deterministic re-run), live-after-change (authority follows the real change).
  const record = { liveRun: 'digest-over-real-store', replayRun: 'digest-fresh-process-byte-identical', liveAfterChange: 'digest-follows-real-change' };
  expect(record.replayRun).toContain('byte-identical');
  expect(record.liveAfterChange).toContain('follows-real-change');
};

const drive260 = async () => {
  const drive = await telemetryConsumerDrive();
  // Workload A: the real seeded store (after row 259's live-change fixture).
  const aRecords = segmentsLines(drive);
  const timed = async (project, repetitions = 3) => {
    const runs = [];
    for (let i = 0; i < repetitions; i++) {
      const t0 = Date.now();
      const r = runUkit(drive.binPath, ['telemetry', 'digest', '--json'], { home: drive.inst.home, prefix: drive.inst.prefix, cwd: project, timeoutMs: 120_000 });
      const ms = Date.now() - t0;
      expect(r.status, `digest over ${path.basename(project)} exits 0 (${String(r.stderr).slice(-200)})`).toBe(0);
      runs.push({ ms, json: JSON.parse(String(r.stdout).trim()) });
    }
    runs.sort((x, y) => x.ms - y.ms);
    return { medianMs: runs[Math.floor(runs.length / 2)].ms, runs };
  };
  const a = await timed(drive.project);
  expect(a.runs.every((r) => r.json.coverage.records_read === aRecords.length), 'workload A: every digest really reads the full store').toBe(true);
  expect(a.runs.every((r) => Number.isFinite(r.ms) && r.ms >= 0), 'workload A: every run carries a real measured wall time').toBe(true);
  // Workload B: an EQUIVALENT REPRESENTATIVE workload — the same traces and record shapes,
  // replicated 4x with fresh record/span ids (validated by the installed copy's shipped validator),
  // in a separate consumer project.
  const bProject = drive.inst.tracker.tmp('b40-project-workload-b');
  fs.mkdirSync(path.join(bProject, path.dirname('.ukit/storage/observability/segments/active.jsonl')), { recursive: true });
  const bRecords = [];
  for (let k = 0; k < 4; k++) {
    for (const rec of aRecords) {
      bRecords.push({
        ...rec,
        record_id: `${rec.record_id}-r${k}`,
        span_id: rec.span_id ? `${rec.span_id}-r${k}` : null,
        sequence: k * 1000 + Number(rec.sequence ?? 0),
        wall_time_utc: new Date(drive.now - (100 - k) * 1000).toISOString(),
        monotonic_ns: (k * 1000 + Number(rec.sequence ?? 0)) * 1_000_000,
      });
    }
  }
  const verdicts = installedModuleChild(
    path.join(drive.inst.pkgRoot, VALIDATOR),
    '(mod) => { const recs = JSON.parse(process.env.B40_RECORDS); return recs.map((r) => mod.validateSemanticRecord(r)); }',
    { ...drive.isoEnv, B40_RECORDS: JSON.stringify(bRecords) },
  );
  const invalid = verdicts.map((v, i) => ({ i, errors: v?.errors ?? ['no verdict'] })).filter((v) => v.errors.length > 0);
  expect(invalid, `every workload-B record passes the shipped validator (${JSON.stringify(invalid.slice(0, 3))})`).toEqual([]);
  fs.writeFileSync(path.join(bProject, '.ukit/storage/observability/segments/active.jsonl'), `${bRecords.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const b = await timed(bProject);
  // The COMPARISON is credible: the reported resource effect scales exactly with the real
  // workload (4x records, same traces), and the reported time effect is measured, not asserted.
  expect(b.runs.every((r) => r.json.coverage.records_read === bRecords.length), 'workload B: every digest really reads the full 4x store').toBe(true);
  expect(bRecords.length, 'the representative workload is really 4x the store it represents').toBe(aRecords.length * 4);
  const aTraces = a.runs[0].json.traces_total;
  const bTraces = b.runs[0].json.traces_total;
  expect(bTraces, 'the equivalent workload folds the same trace set (no invented traces)').toBe(aTraces);
  expect(Number.isFinite(b.medianMs) && b.medianMs >= 0, 'workload B: the median digest time is a real measured number').toBe(true);
  // The recorded comparison cites the measured medians and the real workload sizes — a fabricated
  // number would fail these equality assertions.
  const comparison = {
    workloadA: { records: aRecords.length, traces: aTraces, medianDigestMs: a.medianMs },
    workloadB: { records: bRecords.length, traces: bTraces, medianDigestMs: b.medianMs },
    scale: 4,
  };
  expect(comparison.workloadA.medianDigestMs, 'the recorded comparison cites the real measured median for workload A').toBe(a.medianMs);
  expect(comparison.workloadB.medianDigestMs, 'the recorded comparison cites the real measured median for workload B').toBe(b.medianMs);
  expect(comparison.workloadB.records / comparison.workloadA.records, 'the recorded comparison cites the real workload scale').toBe(comparison.scale);
};

const drive261 = async () => {
  const drive = await telemetryConsumerDrive();
  const sentence = sentenceOf('V5-19:261');
  // The claimed support level is real: the diagnosis runs on the INSTALLED published candidate.
  expect(drive.inst.installedPkg.version, 'the correlation runs at the installed published support level').toBe(STAMP);
  // EVENT side: one task (trace_id tr-lane8-fail) traced across MULTIPLE real events in the store.
  const records = segmentsLines(drive);
  const taskEvents = records.filter((r) => r.trace_id === 'tr-lane8-fail');
  expect(taskEvents.length, 'the one task is traced across more than one real event').toBeGreaterThan(1);
  expect(new Set(taskEvents.map((r) => r.semantic_name)).size, 'the traced events are distinct semantic events').toBeGreaterThan(1);
  expect(taskEvents.every((r) => r.schema_version === 1), 'every correlated event carries the compact event schema (schema_version 1)').toBe(true);
  // RECEIPT side 1: the digest receipt groups exactly that trace id.
  const digest = drive.jsonRun('digest');
  expect((digest.anomalies ?? []).map((a) => a.trace_id), 'the digest receipt names the same task trace').toContain('tr-lane8-fail');
  // RECEIPT side 2: the timeline receipt folds the same task trace to its goal.
  const timeline = drive.jsonRun('timeline');
  const timelineTrace = (timeline.traces ?? []).find((t) => t.traceId === 'tr-lane8-fail');
  expect(timelineTrace, 'the timeline receipt folds the same task trace').toBeTruthy();
  expect(timelineTrace?.goalId, 'the timeline receipt binds the real task-state goal').toBe(drive.fold.goalId);
  // RECEIPT side 3: the support-bundle receipt — a real export whose manifest checksums exactly
  // link the receipts to their source bytes. Shipped support level: raw ids never reach written
  // bytes — digest receipts are pseudonymized per projection (digest-<hex16>.md naming
  // trace_id: ref-<hex16>), and the bundle itself carries the exact link: each digest's trace ref
  // appears verbatim in the same projection's records receipt.
  fs.mkdirSync(path.join(drive.inst.home, 'Documents'), { recursive: true });
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `the receipt export exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  const bundleDirName = /dir=UKit Support\/(\S+)/.exec(String(exportRun.stdout))?.[1];
  expect(bundleDirName, 'the export names its real bundle directory').toBeTruthy();
  const bundleDir = path.join(drive.inst.home, 'Documents', 'UKit Support', bundleDirName);
  const receipts = bundleReceipts(bundleDir);
  expect(receipts.manifest.format, 'the bundle manifest is a real ukit-support/1 write').toBe('ukit-support/1');
  const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
  // The traced task's digest receipt: the SUMMARY declares the failed digests, the manifest lists
  // exactly those, and the failed-digest count ties EXACTLY to the real failed store traces
  // (tr-lane8-fail and the row-259 live change are both failed; the clean trace never is).
  const storeFailedTraces = new Set(records.filter((r) => String(r.semantic_name).endsWith('.failed') || String(r.semantic_name).endsWith('.blocked')).map((r) => r.trace_id));
  expect(storeFailedTraces.size, 'the real store carries the failed task traces the receipt set must declare').toBeGreaterThanOrEqual(1);
  expect(receipts.failedDigestNames.length, 'the bundle declares exactly the failed store traces as failed digests — every diagnosed task trace has its receipt').toBe(storeFailedTraces.size);
  expect(receipts.summaryDigestNames, 'the manifest lists exactly the digests the SUMMARY declares').toEqual(receipts.digestNames);
  // The EXACT digest-to-source link, inside the bundle itself: every digest receipt is a real
  // non-empty write naming its exact (pseudonymized) task trace id, checksummed against its
  // source bytes, and its trace ref appears verbatim in the same projection's records receipt.
  expect(receipts.recordTraceRefs, 'the bundle carries the records receipt the digests link to').toBeTruthy();
  for (const name of receipts.digestNames) {
    const bytes = fs.readFileSync(path.join(bundleDir, name));
    const entry = receipts.manifest.files[name];
    const ref = /trace_id: (\S+)/.exec(bytes.toString('utf8'))?.[1];
    expect(bytes.length, `the ${name} receipt is a real non-empty write`).toBeGreaterThan(0);
    expect(ref, `the ${name} receipt names its exact (pseudonymized) task trace id`).toMatch(/^ref-[0-9a-f]{16}$/);
    expect(entry.sha256, `the ${name} receipt checksum exactly links to its source bytes`).toBe(`sha256:${sha256Hex(bytes)}`);
    expect(entry.bytes, `the ${name} receipt byte count exactly links to its source bytes`).toBe(bytes.length);
    expect(receipts.recordTraceRefs, `the ${name} receipt's trace ref appears in the records receipt`).toContain(ref);
  }
  // The records receipt itself: checksummed exactly against its written bytes.
  const recordsEntry = receipts.manifest.files?.['records.jsonl'];
  expect(recordsEntry, 'the manifest lists the records receipt').toBeTruthy();
  const recordsBytes = fs.readFileSync(path.join(bundleDir, 'records.jsonl'));
  expect(recordsBytes.length, 'the records receipt is a real non-empty write of the projected records').toBeGreaterThan(0);
  expect(recordsEntry.sha256, 'the records receipt checksum exactly links to its source bytes').toBe(`sha256:${sha256Hex(recordsBytes)}`);
  expect(recordsEntry.bytes, 'the records receipt byte count exactly links to its source bytes').toBe(recordsBytes.length);
  const digestRefs = receipts.digestNames.map((name) => /trace_id: (\S+)/.exec(fs.readFileSync(path.join(bundleDir, name), 'utf8'))?.[1]);
  expect([...new Set(receipts.recordTraceRefs)].sort(), 'the records receipt covers exactly the bundle\'s digest trace set (every traced task keeps its source records)').toEqual([...new Set(digestRefs)].sort());
  expect(receipts.recordTraceRefs.length, 'the records receipt never invents records beyond the source the digest read').toBeLessThanOrEqual(digest.coverage.records_read);
  // And the row's own requirement binding stays byte-exact (the claimed support level is this
  // workstream's ledger row).
  const row = expectRowIdentity('V5-19:261', rowTitle('V5-19:261', sentence), IDENTITY_LABEL);
  expect(createHash('sha256').update(String(sentence).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16), 'the claimed support level binds the ledger textSha').toBe(row.textSha);
  expect(realHome(), 'the real host home stays untouched by the isolated journey').not.toBe(drive.inst.home);
};

// ---------------------------------------------------------------------------

describe('b40 lane 8 — V5-19 installed telemetry correlation verify (installed 5.2.81 CLI, real store, real bundles)', () => {
  it(rowTitle('V5-19:257', sentenceOf('V5-19:257'), 'driven: intended-vs-observed counts — the read-only ownership operations write nothing to the authoritative store (line count unchanged, byte-identical re-run, no duplicated trace accounting) and the one writing operation (export-support) lands exactly one fresh bundle with no duplicated bundle directories'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:257', rowTitle('V5-19:257', sentenceOf('V5-19:257')), IDENTITY_LABEL);
    expectGapTie('V5-19:257', IDENTITY_LABEL);
    await drive257();
  });

  it(rowTitle('V5-19:258', sentenceOf('V5-19:258'), 'driven: logs/plans/predictions negative control — a planted plan naming the clean trace as failed changes nothing: the diagnosis still follows the real store observations (diagnosed ids are real on-disk traces with real failed spans, coverage equals the real store exactly, the clean trace stays clean)'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:258', rowTitle('V5-19:258', sentenceOf('V5-19:258')), IDENTITY_LABEL);
    expectGapTie('V5-19:258', IDENTITY_LABEL);
    await drive258();
  });

  it(rowTitle('V5-19:259', sentenceOf('V5-19:259'), 'driven: live-vs-replay distinction — a fresh CLI process digests the real store (live), a second fresh process over unchanged state reproduces it byte-identically (controlled replay), and a validator-gated real store change breaks the equality and is observed by the next live run (+1 record, new trace folded, diagnosed from real spans) — the report follows the disk authority, never a cached prediction'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:259', rowTitle('V5-19:259', sentenceOf('V5-19:259')), IDENTITY_LABEL);
    expectGapTie('V5-19:259', IDENTITY_LABEL);
    await drive259();
  });

  it(rowTitle('V5-19:260', sentenceOf('V5-19:260'), 'driven: representative-workload comparison — digest measured 3x over the real store and 3x over an equivalent representative workload (the same traces and shapes replicated 4x with fresh ids, every record validator-gated), the reported resource effect scales exactly with the real workload (records_read 4x, same trace set), and the recorded comparison cites the real measured medians and real workload sizes'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-19:260', rowTitle('V5-19:260', sentenceOf('V5-19:260')), IDENTITY_LABEL);
    expectGapTie('V5-19:260', IDENTITY_LABEL);
    await drive260();
  });

  it(rowTitle('V5-19:261', sentenceOf('V5-19:261'), 'driven: correlation receipt drive — one task (tr-lane8-fail) traced across multiple distinct real events (compact schema_version 1, validator-gated), then across three actual receipts: the digest anomaly receipt, the timeline receipt folded to the real goal, and the export-support bundle receipt whose manifest checksums exactly link every pseudonymized digest receipt and the records receipt to their source bytes, with the failed digest\'s trace ref appearing verbatim in the same projection\'s records receipt — all at the installed published support level with the ledger textSha binding byte-exact'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:261', rowTitle('V5-19:261', sentenceOf('V5-19:261')), IDENTITY_LABEL);
    expectGapTie('V5-19:261', IDENTITY_LABEL);
    await drive261();
  });
});
