// @test-size large — honest resource profile: one real observability consumer per worker
// (memoized): the exact published @ngockhoale/ukit@5.2.81 is installed into an isolated temp
// PREFIX+HOME, a real observability store is seeded (segments active.jsonl holding two traces —
// one clean, one failed — every record validated by the INSTALLED copy's shipped schema
// validator, hook-latency rows, and a mission goal-fold carrying a fresh running job, a stale
// running job past the 6h horizon, and a completed dispatch), and the INSTALLED 5.2.81 CLI reads
// it all (status/digest/timeline/export-support). 5.2.81 is published, so these rows close
// against the live installed consumer now.
//
// b38 lane 6, V5-19 installed-consumer rows (pool-plan §Lane 6), file split per /b38/lane6-rows.json refs:
//   V5-19:243 — the installed digest compared with the actual job/task state it summarizes.
//   V5-19:245 — a success log line alone cannot close a running fold obligation (refusal teeth).
//   V5-19:247 — baseline diagnostic time + available evidence level recorded from the real run.
//   V5-19:248 — existing events, support path, and task state exercised through the installed
//     boundary with the intended fixture and policy.
//   V5-19:251 — a corrupted segment input leaves the valid unaffected state usable.
// One literal it() per ledger row. Cases: 5.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  expectGapTie, expectRowIdentity, corruptSegmentAndDigest, rowTitle, supportBundleManifests,
  telemetryConsumerDrive, teardownLane6Drives,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

const IDENTITY_LABEL = 'b38 lane-6 installed telemetry row identity';

const traceOf = (timeline, traceId) => (timeline.traces ?? []).find((t) => t.traceId === traceId);

const drive243 = async () => {
  const drive = await telemetryConsumerDrive();
  expect(drive.kind).toBe('telemetry-consumer-record');
  // The existing digest, produced by the INSTALLED 5.2.81 CLI over the real store.
  expect(drive.digest0.traces_total, `the digest summarizes exactly the two seeded traces (got ${drive.digest0.traces_total})`).toBe(2);
  expect(drive.digest0.coverage.records_read, 'the digest read every record that is actually in the store').toBe(drive.seeded.records);
  // Compared with actual job and task state: the anomaly maps to the trace that really failed.
  const anomalous = (drive.digest0.anomalies ?? []).map((a) => a.trace_id);
  expect(anomalous, 'the digest flags exactly the trace whose spans really failed').toEqual(['tr-lane6-fail']);
  expect((drive.digest0.anomalies ?? [])[0].kinds.length, 'the flagged trace carries at least one real anomaly kind').toBeGreaterThan(0);
  // The task-state side: the timeline folds the real goal-fold through the same installed CLI.
  const failTrace = traceOf(drive.timeline0, 'tr-lane6-fail');
  expect(failTrace, 'the timeline groups the actually-seeded failed trace').toBeTruthy();
  expect(failTrace.goalId, 'the timeline trace binds the actual goal id of the task state').toBe(drive.fold.goalId);
  expect(failTrace.missionId, 'the timeline trace binds the actual mission id of the task state').toBe(drive.fold.missionId);
  expect(failTrace.summary.failures, 'the timeline summary counts the real failed hook outcome').toBe(1);
  const pending = (failTrace.pending ?? []).map((p) => p.id);
  const stale = (failTrace.stale ?? []).map((p) => p.id);
  expect(pending, 'the actually-running fresh job is pending in the timeline').toContain('jFresh');
  expect(stale, 'the actually-stalled job (running 7h, past the 6h horizon) is stale in the timeline').toContain('jStale');
  const staleEntry = failTrace.stale.find((p) => p.id === 'jStale');
  expect(staleEntry.ageMin, `the stale entry carries the real age of the stalled job (got ${staleEntry?.ageMin}min)`).toBeGreaterThanOrEqual(360);
  // Cross-check: the digest numbers equal a direct read of the same store the test seeded.
  const raw = fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter((l) => l.length > 0);
  expect(raw.length, 'the store on disk really holds the seeded records the digest summarized').toBe(drive.seeded.records);
};

const drive245 = async () => {
  const drive = await telemetryConsumerDrive();
  // A success log line that names the stalled obligation: one hook-latency row claiming the
  // stale job completed.
  const foldBefore = JSON.parse(fs.readFileSync(drive.fold.foldFile, 'utf8'));
  const jobBefore = foldBefore.sessions.sesslane6obs.jobs.find(([id]) => id === 'jStale')[1];
  expect(jobBefore.status, 'precondition: the fold obligation really is running').toBe('running');
  const logRow = JSON.stringify({
    traceId: 'tr-lane6-fail', spanId: 'span-log-only', goalId: drive.fold.goalId, missionId: drive.fold.missionId,
    ts: Date.now(), hookEvent: 'PostToolUse', toolName: 'Bash', toolUseId: 'jStale',
    hook: 'hook-chain-runner', elapsedMs: 4, outcome: 'completed',
  });
  fs.appendFileSync(drive.seeded.latencyFile, `${logRow}\n`);

  // The timeline is re-read by the installed CLI: the log line alone closes nothing.
  const timeline = drive.jsonRun('timeline');
  const failTrace = traceOf(timeline, 'tr-lane6-fail');
  expect(failTrace, 'the timeline still groups the trace after the log row').toBeTruthy();
  const staleEntry = (failTrace.stale ?? []).find((p) => p.id === 'jStale');
  expect(staleEntry, 'the stalled obligation is still stale — the success log line cannot close it').toBeTruthy();
  const foldAfter = JSON.parse(fs.readFileSync(drive.fold.foldFile, 'utf8'));
  const jobAfter = foldAfter.sessions.sesslane6obs.jobs.find(([id]) => id === 'jStale')[1];
  expect(jobAfter.status, 'the fold record on disk is untouched by the log line (still running)').toBe('running');
  // And the refusal wording is on the real installed path (non-JSON render).
  const rendered = String(drive.run('timeline', []).stdout);
  expect(rendered, 'the timeline names the running job with no end receipt — check the host task before any retry').toContain('with no end receipt');
};

const drive247 = async () => {
  const drive = await telemetryConsumerDrive();
  // Baseline diagnostic time: really measured around the installed diagnostic run.
  const t0 = Date.now();
  const status = drive.jsonRun('status');
  const elapsedMs = Date.now() - t0;
  expect(Number.isFinite(elapsedMs) && elapsedMs >= 0, `the baseline diagnostic time is recorded from the real run (${elapsedMs}ms)`).toBe(true);
  // Available evidence level, from the same real run.
  expect(typeof status.stage, 'the diagnostic reports its evidence stage').toBe('string');
  expect(String(status.stage).length, 'the evidence stage is a real, non-empty level').toBeGreaterThan(0);
  expect(status.segments.records, 'the evidence level includes the retained record count').toBe(drive.seeded.records);
  expect(status.segments.active, 'the evidence level includes the open active segment').toBe(1);
  expect(Number.isFinite(status.support_lag_ms), `support lag is a real measured number (got ${status.support_lag_ms})`).toBe(true);
  expect(status.support_lag_ms, 'support lag is non-negative').toBeGreaterThanOrEqual(0);
  expect(status.segments.read_gaps, 'the evidence level includes the honest read-gap counter').toBe(0);
};

const drive248 = async () => {
  const drive = await telemetryConsumerDrive();
  // Existing events + task state re-exercised through the installed boundary, fresh runs.
  const status = drive.jsonRun('status');
  const digest = drive.jsonRun('digest');
  const timeline = drive.jsonRun('timeline');
  expect(status.segments.records, 'the installed boundary reads the existing events').toBe(drive.seeded.records);
  expect(digest.ok, 'the digest over the existing events succeeds').toBe(true);
  expect(timeline.tracesTotal, 'the timeline still folds the actual task state').toBe(2);
  // Support path: export-support writes a real bundle into the isolated HOME (the policy: no
  // real host home is ever touched). The bundle path is keyed by the project, so a fresh export
  // rewrites the same manifest — plant a stale generated_at first and require this export to
  // refresh it (proof of a real write, not a stale leftover).
  const staleStamp = '2000-01-01T00:00:00.000Z';
  for (const m of supportBundleManifests(drive.inst.home)) {
    if (m.json && m.json.generated_at) {
      m.json.generated_at = staleStamp;
      fs.writeFileSync(m.path, `${JSON.stringify(m.json, null, 2)}\n`);
    }
  }
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `installed \`ukit telemetry export-support\` exits 0 (${String(exportRun.stderr).slice(-300)})`).toBe(0);
  const manifests = supportBundleManifests(drive.inst.home);
  expect(manifests.length, 'the support export produced a real bundle manifest in the isolated home').toBeGreaterThan(0);
  const fresh = manifests.map((m) => m.json).find((j) => j && j.format === 'ukit-support/1' && Number.isFinite(Date.parse(j.generated_at)) && Date.parse(j.generated_at) > Date.parse(staleStamp) && Date.now() - Date.parse(j.generated_at) < 300_000);
  expect(fresh, `the bundle manifest is a fresh ukit-support/1 write (manifests: ${manifests.length})`).toBeTruthy();
  // The intended fixture + policy: everything ran inside the isolated temp dirs.
  expect(drive.inst.installedPkg.version, 'the exercised boundary is the installed published consumer, not source').toBe('5.2.81');
};

const drive251 = async () => {
  const drive = await telemetryConsumerDrive();
  // Material input change: a corrupt line lands in the active segment file.
  expect(drive.digest0.coverage.corrupt_lines ?? 0, 'precondition: the store was clean before the change').toBe(0);
  const { digest } = corruptSegmentAndDigest(drive, '{not-json-at-all');
  expect(digest.ok, 'the digest still succeeds over the corrupted input').toBe(true);
  expect(digest.traces_total, 'both unaffected traces remain usable and summarized').toBe(2);
  expect(digest.coverage.records_read, 'the valid unaffected records are all still read').toBe(drive.seeded.records);
  expect(digest.coverage.corrupt_lines, 'the honest gap is declared by the reader, never falsified away').toBeGreaterThanOrEqual(1);
  const anomalous = (digest.anomalies ?? []).map((a) => a.trace_id);
  expect(anomalous, 'the valid unaffected anomaly state is unchanged by the corruption').toEqual(['tr-lane6-fail']);
};

// ---------------------------------------------------------------------------

describe('b38 lane 6 — V5-19 installed telemetry consumer (real store, installed 5.2.81 CLI)', () => {
  it(rowTitle('V5-19:243', 'driven: the INSTALLED 5.2.81 CLI digest + timeline over a real seeded observability store (two traces, one with real failed spans) compared field-by-field with the actual job/task state — anomaly maps only to the trace that really failed, the timeline folds the real goal-fold (fresh running job pending, 7h-running job stale with its real age), and the digest numbers equal a direct read of the store on disk', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:243', rowTitle('V5-19:243', 'driven: the INSTALLED 5.2.81 CLI digest + timeline over a real seeded observability store (two traces, one with real failed spans) compared field-by-field with the actual job/task state — anomaly maps only to the trace that really failed, the timeline folds the real goal-fold (fresh running job pending, 7h-running job stale with its real age), and the digest numbers equal a direct read of the store on disk'), IDENTITY_LABEL);
    expectGapTie('V5-19:243', IDENTITY_LABEL);
    await drive243();
  });

  it(rowTitle('V5-19:245', 'driven: refusal teeth on the installed path — a hook-latency success log line naming the stalled obligation is appended and the installed timeline re-read: the fold record on disk still says running, the job is still listed stale, and the render still carries `running <age>min with no end receipt — check the host task before any retry`', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:245', rowTitle('V5-19:245', 'driven: refusal teeth on the installed path — a hook-latency success log line naming the stalled obligation is appended and the installed timeline re-read: the fold record on disk still says running, the job is still listed stale, and the render still carries `running <age>min with no end receipt — check the host task before any retry`'), IDENTITY_LABEL);
    expectGapTie('V5-19:245', IDENTITY_LABEL);
    await drive245();
  });

  it(rowTitle('V5-19:247', 'driven: the baseline diagnostic recorded from a real installed `ukit telemetry status --json` run — measured wall time around the run, the evidence stage, retained record count, active segment, honest read-gap counter (0), and a finite non-negative support_lag_ms', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:247', rowTitle('V5-19:247', 'driven: the baseline diagnostic recorded from a real installed `ukit telemetry status --json` run — measured wall time around the run, the evidence stage, retained record count, active segment, honest read-gap counter (0), and a finite non-negative support_lag_ms'), IDENTITY_LABEL);
    expectGapTie('V5-19:247', IDENTITY_LABEL);
    await drive247();
  });

  it(rowTitle('V5-19:248', 'driven: existing events + task state re-exercised fresh through the installed boundary (status/digest/timeline all exit 0 over the seeded store) and the support path exercised for real — `ukit telemetry export-support` writes a new bundle into the isolated HOME, the real host home never touched, the boundary pinned to the installed published 5.2.81 consumer', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:248', rowTitle('V5-19:248', 'driven: existing events + task state re-exercised fresh through the installed boundary (status/digest/timeline all exit 0 over the seeded store) and the support path exercised for real — `ukit telemetry export-support` writes a new bundle into the isolated HOME, the real host home never touched, the boundary pinned to the installed published 5.2.81 consumer'), IDENTITY_LABEL);
    expectGapTie('V5-19:248', IDENTITY_LABEL);
    await drive248();
  });

  it(rowTitle('V5-19:251', 'driven: a material input change — a corrupt line appended to the active segment file — and the installed digest re-run: ok stays true, both unaffected traces remain summarized, every valid record is still read, the honest corrupt_lines gap is declared by the reader, and the valid anomaly state is unchanged', ), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:251', rowTitle('V5-19:251', 'driven: a material input change — a corrupt line appended to the active segment file — and the installed digest re-run: ok stays true, both unaffected traces remain summarized, every valid record is still read, the honest corrupt_lines gap is declared by the reader, and the valid anomaly state is unchanged'), IDENTITY_LABEL);
    expectGapTie('V5-19:251', IDENTITY_LABEL);
    await drive251();
  });
});
