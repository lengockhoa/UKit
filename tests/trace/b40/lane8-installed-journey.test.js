// @test-size large — honest resource profile: 5 app-heavy rows closing the installed-consumer
// task-state / wrong-owner / root-cause / reconnect / digest-receipt verify steps (V5-19 journey
// workstream) against the INSTALLED published 5.2.81 CLI (installed via the memoized exact-install
// drive into an isolated temp PREFIX+HOME with a seeded hermetic HOME; the real host home is never
// touched). All heavy evidence is MEMOIZED per worker and shared by the rows: one real
// observability store + mission task state with same-looking job commands (every record validated
// by the INSTALLED copy's shipped schema validator), plus authorized scoped fixture mutations
// (wrong-owner event append, misleading display-name rewrite) along existing events only.
// Declaration order = execution order: row 265's display-name rewrite runs before row 266's
// reconnect check (which must survive it) and row 267's receipt link (which counts lines at
// runtime). 5 cases within the app-heavy budget of 10.
//
// b40 lane 8, V5-19 installed telemetry verify rows, part B (pool-plan §Lane 8), SENTENCES keyed
// the full item id:
//   V5-19:262 — a task started with more than one assignment and same-looking job commands.
//   V5-19:264 — a wrong-owner event remains associated with its origin.
//   V5-19:265 — the active root diagnosed without relying on display names.
//   V5-19:266 — reconnect and confirm the same job remains discoverable.
//   V5-19:267 — exact link recorded from digest to source receipt.
// One literal it() per ledger row. Cases: 5.
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  STAMP, bundleReceipts, expectGapTie, expectRowIdentity, makeFixtureRecord, rowTitle, sentenceOf,
  supportBundleManifests, teardownLane8Drives, telemetryConsumerDrive, validatedFixture,
} from './helpers-lane8.js';

afterAll(teardownLane8Drives);

const IDENTITY_LABEL = 'b40 lane-8 installed journey row identity';

const segmentsLines = (drive) => fs.readFileSync(drive.seeded.segmentsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const drive262 = async () => {
  const drive = await telemetryConsumerDrive();
  expect(drive.kind).toBe('telemetry-consumer-record');
  expect(drive.inst.installedPkg.version, 'the journey runs on the installed published candidate').toBe(STAMP);
  // The task state really carries MORE THAN ONE assignment with SAME-LOOKING commands: two running
  // jobs with identical command strings and kind, distinct assignment ids.
  const fold = JSON.parse(fs.readFileSync(drive.fold.foldFile, 'utf8'));
  const session = fold.sessions[drive.fold.sessionKey];
  const jobs = session.jobs.map(([id, job]) => ({ id, ...job }));
  expect(jobs.length, 'the task carries more than one assignment').toBeGreaterThan(1);
  expect(new Set(jobs.map((j) => j.command)).size, 'the assignments are same-looking (identical command strings)').toBe(1);
  expect(new Set(jobs.map((j) => j.kind)).size, 'the assignments are same-looking (identical kind)').toBe(1);
  expect(new Set(jobs.map((j) => j.id)).size, 'the same-looking assignments remain distinct (distinct ids)').toBe(jobs.length);
  expect(jobs.every((j) => j.goalId === drive.fold.goalId), 'every assignment binds the same real goal').toBe(true);
  // The INSTALLED CLI discovers every assignment: the timeline reports both same-looking jobs as
  // distinct pending entries — a deduplicating implementation would lose one and fail here.
  const timeline = drive.jsonRun('timeline');
  const pendingIds = (timeline.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  for (const job of jobs) {
    expect(pendingIds, `the running assignment ${job.id} is discoverable by the installed CLI`).toContain(job.id);
  }
  expect(new Set(pendingIds.filter((id) => jobs.some((j) => j.id === id))).size, 'both same-looking running assignments are reported as distinct pending entries').toBe(jobs.length);
  // And the completed dispatch (the third, distinct assignment kind) is part of the same task —
  // the fold stores jobs/dispatches as [id, entry] pairs (the shipped readPending iteration form).
  const dispatchEntries = (session.dispatches ?? []).map(([id, x]) => ({ id, ...x }));
  expect(dispatchEntries.map((d) => d.id), 'the task also carries its completed dispatch assignment').toContain('dDone');
  expect(dispatchEntries.find((d) => d.id === 'dDone')?.goalId, 'the completed dispatch binds the same real goal').toBe(drive.fold.goalId);
};

const drive264 = async () => {
  const drive = await telemetryConsumerDrive();
  // A WRONG-OWNER event: written by a different writer/session/boot than the trace's other events,
  // appended along the existing event stream (validator-gated first).
  const rec = await validatedFixture(drive, makeFixtureRecord(drive, {
    record_id: 'rec-lane8-wrong-owner-1', trace_id: 'tr-lane8-fail', span_id: null,
    session_id: 'sess-lane8-other-owner', boot_id: 'boot-lane8-other-owner', writer_id: 'writer-lane8-other-owner',
    sequence: 950, semantic_name: 'execution.started', privacy_class: 'internal', payload: {},
  }), 'row 264 wrong-owner fixture');
  fs.appendFileSync(drive.seeded.segmentsFile, `${JSON.stringify(rec)}\n`);
  // The wrong-owner event REMAINS ASSOCIATED WITH ITS ORIGIN: the digest still groups it under its
  // origin trace (no new trace is invented, nothing is dropped).
  const digest = drive.jsonRun('digest');
  expect(digest.traces_total, 'the wrong-owner event does not spawn a new trace — it stays with its origin trace').toBe(2);
  expect(digest.coverage.records_read, 'the wrong-owner event is really read (not dropped)').toBe(segmentsLines(drive).length);
  expect((digest.anomalies ?? []).map((a) => a.trace_id), 'the origin trace keeps its diagnosis with the wrong-owner event included').toContain('tr-lane8-fail');
  // The origin association is preserved ON DISK: the event's own owner fields stay byte-exact
  // after the CLI reads — no reattribution ever rewrote them.
  const onDisk = segmentsLines(drive).find((r) => r.record_id === 'rec-lane8-wrong-owner-1');
  expect(onDisk, 'the wrong-owner event survives on disk').toBeTruthy();
  expect(onDisk.trace_id, 'the event keeps its origin trace_id').toBe('tr-lane8-fail');
  expect(onDisk.writer_id, 'the event keeps its own (wrong) owner — never reattributed').toBe('writer-lane8-other-owner');
  expect(onDisk.session_id, 'the event keeps its own session origin').toBe('sess-lane8-other-owner');
  // The task-state fold is untouched by the wrong-owner event: the real goal keeps exactly its own
  // assignments.
  const timeline = drive.jsonRun('timeline');
  const pendingIds = (timeline.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id));
  expect(pendingIds, 'the fold still reports its own running jobs').toContain('jFresh');
  expect(pendingIds, 'the wrong-owner event never leaks into the fold as a foreign assignment').not.toContain('rec-lane8-wrong-owner-1');
};

const drive265 = async () => {
  const drive = await telemetryConsumerDrive();
  // Baseline diagnosis (structural): the failing root is flagged by trace id.
  const before = drive.jsonRun('digest');
  expect((before.anomalies ?? []).map((a) => a.trace_id), 'the failing root is diagnosed by its structural trace id').toContain('tr-lane8-fail');
  // Authorized scoped mutation: rewrite the failing event's DISPLAY payload to a misleading name.
  // If the diagnosis relied on display names, this rewrite would flip it.
  const lines = segmentsLines(drive);
  let mutated = 0;
  const rewritten = lines.map((r) => {
    if (r.trace_id === 'tr-lane8-fail' && r.semantic_name === 'tool.failed') {
      mutated += 1;
      return { ...r, payload: { display: 'all-systems-nominal', note: 'lane8 misleading display name' } };
    }
    return r;
  });
  expect(mutated, 'the misleading display-name mutation really landed on the failing event').toBe(1);
  fs.writeFileSync(drive.seeded.segmentsFile, `${rewritten.map((r) => JSON.stringify(r)).join('\n')}\n`);
  // The active root is still diagnosed from STRUCTURE: same trace id, same span-status evidence.
  const after = drive.jsonRun('digest');
  expect((after.anomalies ?? []).map((a) => a.trace_id), 'the diagnosis ignores display names — the root stays flagged by structure').toContain('tr-lane8-fail');
  const kinds = (after.anomalies ?? []).find((a) => a.trace_id === 'tr-lane8-fail')?.kinds ?? [];
  expect(kinds.some((k) => String(k).startsWith('span_status_failed') || String(k).startsWith('failed_spans')), 'the flagged kinds come from real span statuses, not display names').toBe(true);
  // And the healthy trace — whose payload carries a pleasant display value — is never flagged:
  // pretty names do not create health, and ugly ones do not create failure.
  expect((after.anomalies ?? []).map((a) => a.trace_id), 'the healthy trace is never flagged despite its display payload').not.toContain('tr-lane8-clean');
  const failedSpans = segmentsLines(drive).filter((r) => r.trace_id === 'tr-lane8-fail' && String(r.semantic_name).endsWith('.failed'));
  expect(failedSpans.length, 'the structural root cause (real failed spans) is still on disk behind the diagnosis').toBeGreaterThan(0);
};

const drive266 = async () => {
  const drive = await telemetryConsumerDrive();
  // First connection: the CLI discovers the running job.
  const first = drive.jsonRun('timeline');
  const firstPending = (first.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id)).sort();
  expect(firstPending, 'the first connection discovers the running job').toContain('jFresh');
  // RECONNECT: a fresh CLI invocation (new process) over the same consumer — nothing re-seeded.
  const linesBefore = segmentsLines(drive).length;
  const second = drive.jsonRun('timeline');
  const secondPending = (second.traces ?? []).flatMap((t) => (t.pending ?? []).map((p) => p.id)).sort();
  // The SAME job remains discoverable after the reconnect: identical pending set, same goal.
  expect(secondPending, 'the same job remains discoverable after the reconnect (identical pending set)').toEqual(firstPending);
  expect(secondPending, 'the running job is still there').toContain('jFresh');
  const goalIds = new Set((second.traces ?? []).filter((t) => (t.pending ?? []).some((p) => p.id === 'jFresh')).map((t) => t.goalId));
  expect([...goalIds], 'the reconnected job still binds its original goal').toEqual([drive.fold.goalId]);
  // The reconnect observed the same real state: the store on disk is unchanged between runs.
  expect(segmentsLines(drive).length, 'the reconnect reads the same unchanged store').toBe(linesBefore);
  expect(second.tracesTotal, 'the reconnect folds the same trace set').toBe(first.tracesTotal);
  // And the status view reconnects to the same authoritative state too.
  const status = drive.jsonRun('status');
  expect(status.segments.records, 'the reconnected status reads the same authoritative records').toBe(linesBefore);
};

const drive267 = async () => {
  const drive = await telemetryConsumerDrive();
  // SOURCE receipt: the exact segment file on disk, counted at runtime.
  const lines = segmentsLines(drive);
  // The DIGEST is exactly linked to that source receipt: its coverage reads the exact line count.
  const digest = drive.jsonRun('digest');
  expect(digest.coverage.records_read, 'the digest coverage exactly equals the source receipt line count').toBe(lines.length);
  expect(digest.coverage.traces, 'the digest trace count exactly equals the source receipt trace set').toBe(new Set(lines.map((r) => r.trace_id)).size);
  // The exact link is RECORDED in a real artifact: an export-support bundle whose manifest
  // checksums link every digest receipt to its exact source bytes.
  const beforeManifests = supportBundleManifests(drive.inst.home);
  const beforeMtime = Math.max(0, ...beforeManifests.map((m) => fs.statSync(m.path).mtimeMs));
  const exportRun = drive.run('export-support', []);
  expect(exportRun.status, `the receipt export exits 0 (${String(exportRun.stderr).slice(-200)})`).toBe(0);
  const bundleDirName = /dir=UKit Support\/(\S+)/.exec(String(exportRun.stdout))?.[1];
  expect(bundleDirName, 'the export names its real bundle directory').toBeTruthy();
  const bundleDir = path.join(drive.inst.home, 'Documents', 'UKit Support', bundleDirName);
  const receipts = bundleReceipts(bundleDir);
  expect(receipts.manifest.format).toBe('ukit-support/1');
  const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
  // The exact digest-to-source link, at the shipped support level (raw ids never reach written
  // bytes — receipts are pseudonymized per projection): the SUMMARY declares exactly one failed
  // digest — the diagnosed trace's receipt — the manifest lists exactly those digests, and every
  // digest receipt's checksum in the manifest exactly matches its written bytes.
  expect(receipts.failedDigestNames.length, 'the bundle declares exactly one failed digest — the diagnosed trace\'s receipt').toBe(1);
  expect(receipts.summaryDigestNames, 'the manifest records exactly the digests the SUMMARY declares').toEqual(receipts.digestNames);
  const [failedDigestName] = receipts.failedDigestNames;
  const digestEntry = receipts.manifest.files?.[failedDigestName];
  expect(digestEntry, 'the manifest records the digest receipt for the diagnosed trace').toBeTruthy();
  const digestBytes = fs.readFileSync(path.join(bundleDir, failedDigestName));
  expect(digestBytes.length, 'the digest receipt is a real non-empty write').toBeGreaterThan(0);
  expect(digestEntry.sha256, 'the recorded digest checksum exactly links to the digest source bytes').toBe(`sha256:${sha256Hex(digestBytes)}`);
  expect(digestEntry.bytes, 'the recorded digest byte count exactly links to the digest source bytes').toBe(digestBytes.length);
  const traceRef = /trace_id: (\S+)/.exec(digestBytes.toString('utf8'))?.[1];
  expect(traceRef, 'the digest receipt names its exact (pseudonymized) source trace id').toMatch(/^ref-[0-9a-f]{16}$/);
  // The link is INSIDE the bundle: every digest receipt's trace ref appears verbatim in the same
  // projection's records receipt — digest to source, recorded, not claimed.
  expect(receipts.recordTraceRefs, 'the bundle carries the records receipt the digests link to').toBeTruthy();
  for (const name of receipts.digestNames) {
    const bytes = fs.readFileSync(path.join(bundleDir, name));
    const entry = receipts.manifest.files[name];
    const ref = /trace_id: (\S+)/.exec(bytes.toString('utf8'))?.[1];
    expect(entry.sha256, `the recorded ${name} checksum exactly links to its source bytes`).toBe(`sha256:${sha256Hex(bytes)}`);
    expect(entry.bytes, `the recorded ${name} byte count exactly links to its source bytes`).toBe(bytes.length);
    expect(receipts.recordTraceRefs, `the ${name} digest receipt links to real records in the same bundle`).toContain(ref);
  }
  // The records receipt: checksummed exactly, and its projected line count ties back to the same
  // source segment set the digest covered.
  const recordsEntry = receipts.manifest.files?.['records.jsonl'];
  expect(recordsEntry, 'the manifest records the records receipt').toBeTruthy();
  const recordsBytes = fs.readFileSync(path.join(bundleDir, 'records.jsonl'));
  expect(recordsBytes.length, 'the records receipt is a real non-empty write of the projected records').toBeGreaterThan(0);
  expect(recordsEntry.sha256, 'the recorded records checksum exactly links to the records source bytes').toBe(`sha256:${sha256Hex(recordsBytes)}`);
  expect(recordsEntry.bytes, 'the recorded records byte count exactly links to the records source bytes').toBe(recordsBytes.length);
  const digestRefs = receipts.digestNames.map((name) => /trace_id: (\S+)/.exec(fs.readFileSync(path.join(bundleDir, name), 'utf8'))?.[1]);
  expect([...new Set(receipts.recordTraceRefs)].sort(), 'the records receipt covers exactly the bundle\'s digest trace set (every traced task keeps its source records)').toEqual([...new Set(digestRefs)].sort());
  expect(receipts.recordTraceRefs.length, 'the records receipt never invents records beyond the source the digest read').toBeLessThanOrEqual(digest.coverage.records_read);
  // The write really landed fresh (the link is to THIS run's receipt, not a stale one).
  const afterManifests = supportBundleManifests(drive.inst.home);
  const afterMtime = Math.max(0, ...afterManifests.map((m) => fs.statSync(m.path).mtimeMs));
  expect(afterMtime, 'this run\'s receipt really landed (manifest mtime advanced)').toBeGreaterThan(beforeMtime);
};

// ---------------------------------------------------------------------------

describe('b40 lane 8 — V5-19 installed journey verify (installed 5.2.81 CLI, real task state, scoped fixtures)', () => {
  it(rowTitle('V5-19:262', sentenceOf('V5-19:262'), 'driven: the task state really starts with more than one assignment and same-looking job commands (two running jobs, identical command strings and kind, distinct ids, one shared goal, plus a completed dispatch), and the installed CLI discovers every assignment as distinct pending entries — a deduplicating implementation would lose one and fail'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:262', rowTitle('V5-19:262', sentenceOf('V5-19:262')), IDENTITY_LABEL);
    expectGapTie('V5-19:262', IDENTITY_LABEL);
    await drive262();
  });

  it(rowTitle('V5-19:264', sentenceOf('V5-19:264'), 'driven: wrong-owner event drive — a validator-gated event from a different writer/session/boot is appended along the existing stream and stays associated with its origin: the digest still groups it under the origin trace (no new trace, nothing dropped), its owner fields survive byte-exact on disk (never reattributed), and the task fold never leaks it in as a foreign assignment'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:264', rowTitle('V5-19:264', sentenceOf('V5-19:264')), IDENTITY_LABEL);
    expectGapTie('V5-19:264', IDENTITY_LABEL);
    await drive264();
  });

  it(rowTitle('V5-19:265', sentenceOf('V5-19:265'), 'driven: display-name independence — the active root is diagnosed by structure (trace id + real span statuses) and stays diagnosed after the failing event\'s display payload is rewritten to a misleading all-systems-nominal name, while the healthy trace with a pleasant display payload is never flagged'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:265', rowTitle('V5-19:265', sentenceOf('V5-19:265')), IDENTITY_LABEL);
    expectGapTie('V5-19:265', IDENTITY_LABEL);
    await drive265();
  });

  it(rowTitle('V5-19:266', sentenceOf('V5-19:266'), 'driven: reconnect drive — a fresh CLI invocation over the same consumer rediscovers the identical pending job set under the same original goal, over the same unchanged store and trace set, with the status view reconnecting to the same authoritative records'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:266', rowTitle('V5-19:266', sentenceOf('V5-19:266')), IDENTITY_LABEL);
    expectGapTie('V5-19:266', IDENTITY_LABEL);
    await drive266();
  });

  it(rowTitle('V5-19:267', sentenceOf('V5-19:267'), 'driven: digest-to-source-receipt link — the digest coverage exactly equals the source segment line count and trace set at runtime, and the link is recorded in a real export-support bundle whose manifest checksums (sha256 + bytes) exactly link every pseudonymized digest receipt and the records receipt to their written source bytes, with each digest receipt\'s trace ref appearing verbatim in the same projection\'s records receipt, freshly landed this run'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-19:267', rowTitle('V5-19:267', sentenceOf('V5-19:267')), IDENTITY_LABEL);
    expectGapTie('V5-19:267', IDENTITY_LABEL);
    await drive267();
  });
});
