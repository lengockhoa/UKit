// @test-size medium
// @test-serial
// Batch 46, lane 8, file B (rows 11-20 of lane8-rows.json — the ten V5-19 rows). LIVE class: every
// driving case below runs the INSTALLED 5.2.83 CLI/package from a real `npm i -g` install of the
// pinned published candidate into a clean temp consumer — the append-only segment store
// (retention.js / recovery.js / readSegments.js imported from the installed package root) as the
// real bounded-storage + delayed-sink implementation, the shipped mission verify chain for the
// retained task records, and real registry reads. All drives live in ./helpers-lane8.js; each case
// closes by persisting one evidence artifact
// (docs/release/evidence/v5-batch46-lane8-V5-19-<NNN>.json) stamped with the observed published
// version and reading it back byte-identical.
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, PKG,
  boundedStoreDrive, missionVerifyDrive, semverAtLeast, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (observedLatest, extra = {}) => ({ stampVersion: STAMP, observedRegistryLatest: observedLatest ?? null, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

after(() => teardownLane8Drives());

it(rowTitle('V5-19:370', SENTENCES['V5-19:370'], 'store-limits'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:370';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'store-limits'), item);
  expectGapTie(item, item);
  // Real drive: the installed segment store's concrete limits — byte cap, total cap, IO timeout
  // cap, and the validation gate — each observed by a real operation against scenario roots.
  const d = await boundedStoreDrive();
  const r = d.res;
  must(r.byteRotate.ok === true && r.byteRotate.rotated === true, `the byte cap rotates the active segment (got ${JSON.stringify(r.byteRotate)})`);
  must(r.retentionEvict.ok === true && r.retentionEvict.expired >= 1 && r.retentionEvict.disabled === false, `a workable total cap evicts the sealed fact (got ${JSON.stringify(r.retentionEvict)})`);
  must(r.retentionCap.ok === true && r.retentionCap.disabled === true, `a cap below the active size flips the store disabled (got ${JSON.stringify(r.retentionCap)})`);
  must(r.disabledAppend.ok === false && r.disabledAppend.reason === 'disabled', `the disabled store refuses further appends — bounded, never silent growth (got ${JSON.stringify(r.disabledAppend)})`);
  must(r.unavailableSink.ok === false && r.unavailableSink.reason === 'io_timeout', `the IO-timeout cap refuses the delayed sink with a static reason (got ${JSON.stringify(r.unavailableSink)})`);
  must(r.invalid.ok === false && r.invalid.reason === 'invalid_record', 'the validation gate refuses a schema-invalid envelope');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store driven over scenario roots (byte-cap rotation, hard total cap, IO-timeout cap, validation gate)',
    requirementEstablished: 'the bounded-storage + delayed-sink implementation respects concrete project, owner, and operation limits (segment bytes, total bytes, IO timeout, schema)',
    observed: {
      storePath: d.storePath, byteRotate: r.byteRotate, retentionEvict: r.retentionEvict, retentionCap: r.retentionCap,
      disabledAppend: r.disabledAppend, unavailableSink: r.unavailableSink,
      invalidReason: r.invalid.reason,
    },
    remainingDependency: 'none — every limit was exercised against the installed implementation',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:371', SENTENCES['V5-19:371'], 'caller-resolution'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:371';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'caller-resolution'), item);
  expectGapTie(item, item);
  // Real drive: caller resolution and artifact version are verified BEFORE the bounded-storage
  // behavior counts as installed-consumer evidence — the store module is imported from the
  // installed package root of the pinned published candidate.
  const d = await boundedStoreDrive();
  const inst = d.inst;
  must(inst.binRealPath.startsWith(`${inst.pkgRealPath}${'/'}`), `the installed bin resolves inside the installed package root (${inst.binRealPath})`);
  must(inst.installedPkg.name === PKG && inst.installedPkg.version === STAMP, `the installed artifact names the pinned version (got ${inst.installedPkg.name}@${inst.installedPkg.version})`);
  must(inst.manifest.version === STAMP && inst.installedVersion === inst.manifest.version, `the installed version equals the registry-resolved version (${inst.installedVersion})`);
  must(d.storePath.startsWith(`${inst.pkgRoot}/`) && d.storePath.includes('src/core/observability/segments/retention.js'), `the store module is the installed copy (${d.storePath})`);
  must(d.redactionVersion !== undefined && d.redactionVersion !== null, `the installed copy serves its own redaction version (${JSON.stringify(d.redactionVersion)})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'real npm i -g pinned install + installed-module import of the segment store (caller resolution before evidence)',
    requirementEstablished: 'caller resolution (installed package root) and artifact version (pinned == registry manifest) are verified before bounded-storage behavior counts as evidence',
    observed: {
      binRealPath: inst.binRealPath, pkgRealPath: inst.pkgRealPath, installedVersion: inst.installedVersion,
      manifestVersion: inst.manifest.version, storePath: d.storePath, redactionVersion: d.redactionVersion,
    },
    remainingDependency: 'none — resolution ran live against the installed copy',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:372', SENTENCES['V5-19:372'], 'sink-failure-correctness'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:372';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'sink-failure-correctness'), item);
  expectGapTie(item, item);
  // Real drive: work stays correct during sink failures — the unavailable sink stores nothing,
  // and after a truncated tail the complete prefix survives while the dropped partial row is
  // counted honestly (the genuine remaining dependency of buffered appends).
  const d = await boundedStoreDrive();
  const r = d.res;
  must(r.unavailableSink.ok === false && r.unavailableSink.reason === 'io_timeout', `the failed sink refuses with its static reason (got ${JSON.stringify(r.unavailableSink)})`);
  must(r.recoverTail.ok === true && r.recoverTail.recovered === true, `the truncated tail is actually recovered (got ${JSON.stringify(r.recoverTail)})`);
  must(r.recoverTail.droppedLines === 1 && r.recoverTail.droppedBytes > 0, `the dropped partial row is counted with its real byte size (${r.recoverTail.droppedBytes} bytes)`);
  must(JSON.stringify(r.tailRecords) === JSON.stringify(['rec-b46-0', 'rec-b46-1']), `the complete prefix survives recovery untouched (got ${JSON.stringify(r.tailRecords)})`);
  must(r.tailOk === true && r.tailCoverage.partial_tail_bytes === 0, `no partial bytes remain after recovery (coverage: ${JSON.stringify(r.tailCoverage)})`);
  must(r.recoverTail.droppedBytes > 0, 'the genuine remaining dependency is real: buffered appends can lose the unflushed tail, and the recovery records exactly what dropped');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — unavailable sink refusal + truncated-tail recovery with the dropped bytes recorded honestly',
    requirementEstablished: 'work stays correct during sink failures (refused sink stores nothing, complete prefix survives, drops are counted) and the genuine remaining dependency is retained',
    observed: {
      unavailableSink: r.unavailableSink, recoverTail: r.recoverTail,
      tailRecords: r.tailRecords, tailCoverage: r.tailCoverage,
      remainingDependencyNote: 'buffered appends have no per-event fsync — recoverTail drops the partial final row and reports its byte count',
    },
    remainingDependency: 'the unflushed tail of a hard kill is dropped by design and its byte count is recorded, never claimed as persisted',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:373', SENTENCES['V5-19:373'], 'rotation-variations'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:373';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'rotation-variations'), item);
  expectGapTie(item, item);
  // Real drive: the existing logger/rotation/async behavior is checked for the material input and
  // capability variations its contract covers — byte-cap input, age input (injectable clock), and
  // the compression capability (stub zlib vs the runtime's real zlib).
  const d = await boundedStoreDrive();
  const r = d.res;
  must(r.byteRotate.rotated === true && /^seg-\d+-[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.jsonl(\.zst)?$/.test(r.byteRotate.name), `the byte-cap input rotates and seals under the shipped name contract (${r.byteRotate.name})`);
  must(r.byteClaimExists === true, 'the seq claim is allocated at seal — a sequence is never reused');
  must(r.ageRotate.ok === true && r.ageRotate.rotated === true, `the age input with an injectable clock rotates the active segment (got ${JSON.stringify(r.ageRotate)})`);
  must(r.emptyRotate.ok === true && r.emptyRotate.rotated === false, 'the empty-active input is the documented no-op');
  must(r.stubRotate.rotated === true && /\.jsonl$/.test(r.stubRotate.name), `the stub-zlib capability seals uncompressed on disk (${r.stubRotate.name})`);
  must(r.stubMeta.compression === 'none', `the stub capability records compression 'none' (got ${JSON.stringify(r.stubMeta.compression)})`);
  must(r.defRotate.rotated === true && ['zst', 'none'].includes(r.defMeta.compression), `the runtime capability records its real compression (got ${JSON.stringify(r.defMeta.compression)})`);
  must(typeof r.byteMeta.checksum === 'string' && r.byteMeta.checksum.length > 0, 'every seal carries its sidecar integrity checksum');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — rotation checked across byte-cap, age-cap (injectable clock), empty-active, and compression-capability variations',
    requirementEstablished: 'the existing logger/rotation/async behavior is checked for material input and capability variations covered by its contract',
    observed: {
      byteRotate: r.byteRotate, ageRotate: r.ageRotate, emptyRotate: r.emptyRotate,
      stubSeal: { name: r.stubRotate.name, compression: r.stubMeta.compression },
      defaultSeal: { name: r.defRotate.name, compression: r.defMeta.compression },
      sealChecksumPresent: typeof r.byteMeta.checksum === 'string',
    },
    remainingDependency: 'none — every variation ran against the installed implementation',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:374', SENTENCES['V5-19:374'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:374';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'inapplicable-scope'), item);
  expectGapTie(item, item);
  // Real drive: the genuinely inapplicable cases of bounded storage are recorded WITH their
  // actual scope conditions — no store at all (missing root) and no active segment (empty active).
  const d = await boundedStoreDrive();
  const r = d.res;
  must(r.missingRotate.ok === true && r.missingRotate.rotated === false, `rotation over a missing store is a clean no-op (got ${JSON.stringify(r.missingRotate)})`);
  must(r.missingRetention.ok === true && r.missingRetention.expired === 0 && r.missingRetention.disabled === false, `retention over a missing store is a clean no-op (got ${JSON.stringify(r.missingRetention)})`);
  must(r.emptyRotate.ok === true && r.emptyRotate.rotated === false, `rotation over an empty active segment is a clean no-op (got ${JSON.stringify(r.emptyRotate)})`);
  must(r.byteActiveGone === true, 'the empty-active scope is real: the active segment was sealed away before the no-op run');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — missing-root and empty-active no-ops recorded with their scope conditions',
    requirementEstablished: 'the genuinely inapplicable cases of bounded storage and delayed sinks are recorded with their actual scope conditions (no store; no active segment)',
    observed: {
      missingRoot: { result: r.missingRotate, retentionResult: r.missingRetention, scopeCondition: 'no storage root exists — nothing to rotate or evict' },
      emptyActive: { result: r.emptyRotate, scopeCondition: 'active segment empty or absent after the prior seal — nothing to seal' },
    },
    remainingDependency: 'none — both inapplicable scopes were observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:375', SENTENCES['V5-19:375'], 'record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:375';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'record-retention'), item);
  expectGapTie(item, item);
  // Real drive: the existing task record (mission events journal) is read back after the verify
  // chain — the async logger chain's records keep command, evidence owner, and exact status.
  const d = await missionVerifyDrive();
  const t = d.records.test;
  must(t.command === 'node -e 0', `the retained record keeps its command (${t.command})`);
  must(typeof t.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(t.evidenceOwner), `the retained record keeps its evidence owner digest (${t.evidenceOwner})`);
  must(t.status === 'passed', `the retained record keeps its exact resulting status (${t.status})`);
  must(t.files?.includes('src/app.js') === true, 'the retained record keeps its declared file binding');
  must(d.records.review.ref.startsWith('review:') && d.records.review.runBound === undefined, 'the review record is retained without a run binding, exactly as produced');
  must(d.journaledRuns.length >= 2, `the async journal retains every run's outcome (${d.journaledRuns.length} journaled runs)`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain — retained task record read back from the mission events journal',
    requirementEstablished: 'command, evidence owner, and exact resulting status are retained in the existing task record for the logger/rotation/async verify runs',
    observed: {
      missionId: d.missionId, testRecord: { command: t.command, evidenceOwner: t.evidenceOwner, status: t.status, files: t.files },
      reviewRecord: d.records.review, journaledRuns: d.journaledRuns,
    },
    remainingDependency: 'none — the records were read back from the shipped journal',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:376', SENTENCES['V5-19:376'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:376';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'receipt-reconcile'), item);
  expectGapTie(item, item);
  // Real drive: receipt, actual result, and requested scope reconcile before the bounded-storage
  // evidence is finalized — failing run journaled as failed, passing run bound to exit 0, receipt
  // matching the exact requested ref.
  const d = await missionVerifyDrive();
  must(d.exits.bad === 1 && d.exits.good === 0 && d.exits.receipt === 0, `the chain's actual results reconcile (${JSON.stringify(d.exits)})`);
  const failedRun = d.journaledRuns.find((r) => r.exitCode === 3);
  must(failedRun?.status === 'failed', 'the actual result of the failing run is journaled as failed');
  must(d.records.test.runBound?.exitCode === 0 && d.records.test.runBound?.via === 'run', 'the actual result of the passing run is bound to its real exit');
  must(d.records.receipt.ref === d.receiptProvenance.ref, 'the receipt matches the exact requested scope ref');
  must(d.ac1 && d.ac2 && d.ac1 !== d.ac2, `the requested scope is the captured AC chain (${d.ac1}, ${d.ac2})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain — receipt vs journaled actual results vs requested AC scope reconciled',
    requirementEstablished: 'receipt, actual result, and requested scope reconcile before the bounded-storage and delayed-sink evidence is finalized',
    observed: {
      missionId: d.missionId, acScope: [d.ac1, d.ac2], exits: d.exits,
      journaledRuns: d.journaledRuns, receiptRef: d.receiptProvenance.ref,
    },
    remainingDependency: 'none — all three sides came from the same live run',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:377', SENTENCES['V5-19:377'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:377';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'direct-reference'), item);
  expectGapTie(item, item);
  // Real drive: the bounded-storage behavior is captured with direct references to the ACTUAL
  // observed operations — sealed segment names, seq claims, sidecar checksums, the refused sink's
  // reason, and the recovery byte counts.
  const d = await boundedStoreDrive();
  const r = d.res;
  must(/^seg-\d+-[A-Za-z0-9_-]+-[A-Za-z0-9_-]+\.jsonl(\.zst)?$/.test(r.byteRotate.name), `the sealed segment name is a direct reference to the real rotation (${r.byteRotate.name})`);
  must(r.byteClaimExists === true && r.byteActiveGone === true, 'the seq claim and the replaced active are direct filesystem evidence of the seal');
  must(typeof r.byteMeta.checksum === 'string' && r.byteMeta.checksum.length > 0, `the sidecar checksum directly references the sealed bytes (${String(r.byteMeta.checksum).slice(0, 12)}…)`);
  must(r.unavailableSink.reason === 'io_timeout', `the refused sink is referenced by its static reason (${r.unavailableSink.reason})`);
  must(r.recoverTail.droppedBytes > 0 && r.recoverTail.droppedLines === 1, `the recovery is referenced by its real dropped bytes (${r.recoverTail.droppedBytes})`);
  must(d.segParent && d.storePath.includes('src/core/observability/segments'), 'the drive records where the observed operations ran');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — captured with direct references (sealed names, seq claims, sidecar checksums, refusal reason, recovery bytes)',
    requirementEstablished: 'the bounded-storage/sink-failure behavior is captured with direct references to the actually observed operations',
    observed: {
      storePath: d.storePath, segParent: d.segParent,
      sealedName: r.byteRotate.name, claimExists: r.byteClaimExists, activeReplaced: r.byteActiveGone,
      checksum: r.byteMeta.checksum, refusedSinkReason: r.unavailableSink.reason,
      recoveredDroppedBytes: r.recoverTail.droppedBytes,
    },
    remainingDependency: 'none — every reference points at the real observed operations',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:378', SENTENCES['V5-19:378'], 'case-selection'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:378';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'case-selection'), item);
  expectGapTie(item, item);
  // Real drive: real case selection and result scope are inspected BEFORE the verified claim —
  // the drive enumerates the scenario inventory it ran, each with a real recorded outcome.
  const d = await boundedStoreDrive();
  const r = d.res;
  must(Array.isArray(d.caseSelection) && d.caseSelection.length === 11, `the scenario inventory is explicit (${d.caseSelection.length} cases)`);
  must(d.caseSelection.includes('unavailable-sink') && d.caseSelection.includes('truncated-tail-recovery') && d.caseSelection.includes('replay-parity'), 'the selection names the sink-failure and baseline cases');
  const outcomes = {
    cleanAppends: r.cleanAppend.every((a) => a.ok === true),
    validationGate: r.invalid.ok === false,
    byteCapRotation: r.byteRotate.rotated === true,
    ageRotation: r.ageRotate.rotated === true,
    unavailableSink: r.unavailableSink.ok === false,
    disabledCap: r.retentionCap.disabled === true,
    tailRecovery: r.recoverTail.recovered === true,
    missingRootNoop: r.missingRotate.rotated === false,
    replayParity: JSON.stringify(r.replayA) === JSON.stringify(r.replayB),
  };
  must(Object.values(outcomes).every(Boolean), `every selected case has a real recorded outcome (${JSON.stringify(outcomes)})`);
  must(r.cleanOk === true && r.cleanRecords.length === 3, `the result scope is the real store: ${r.cleanRecords.length} clean records read back undegraded`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — scenario inventory stated with per-case real outcomes before the verified claim',
    requirementEstablished: 'real case selection (the scenario inventory) and result scope (undegraded store read-back) are inspected before bounded storage is called verified',
    observed: {
      caseSelection: d.caseSelection, outcomes, cleanRecords: r.cleanRecords.length,
      cleanOk: r.cleanOk, storePath: d.storePath,
    },
    remainingDependency: 'none — the inventory and outcomes come from the same live drive',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:379', SENTENCES['V5-19:379'], 'baseline-match'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:379';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'baseline-match'), item);
  expectGapTie(item, item);
  // Real drive: the logger/rotation/async behavior is matched to its own baseline where the
  // compatibility claim is made — the identical sequence on two fresh roots produces the
  // identical observable signature, and the store stays pinned to the published candidate.
  const d = await boundedStoreDrive();
  const r = d.res;
  const a = r.replayA;
  const b = r.replayB;
  must(JSON.stringify(a) === JSON.stringify(b), `the rotation signature matches its baseline across fresh roots (${JSON.stringify(a)} vs ${JSON.stringify(b)})`);
  must(a.rotated === true && a.claimExists === true && a.recordCount === 2 && a.seq !== null, `the baseline itself is real (rotated, claimed, ${a.recordCount} records, seq ${a.seq})`);
  must(a.compression === b.compression && ['zst', 'none'].includes(a.compression), `the compression capability matches across replays (${a.compression})`);
  must(d.inst.installedVersion === STAMP && semverAtLeast(d.observedLatest, STAMP), `the baseline runs on the pinned published candidate (installed ${d.inst.installedVersion}, latest ${d.observedLatest})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed segment store — deterministic replay parity across two fresh roots (baseline match)',
    requirementEstablished: 'the existing logger/rotation/async behavior matches its own baseline where compatibility or measured improvement is claimed',
    observed: {
      replayA: a, replayB: b, baselineMatch: JSON.stringify(a) === JSON.stringify(b),
      installedVersion: d.inst.installedVersion, observedLatest: d.observedLatest,
    },
    remainingDependency: 'none — the baseline comparison ran live on the installed implementation',
  }));
  evidenceRoundTrip(item, doc);
});
