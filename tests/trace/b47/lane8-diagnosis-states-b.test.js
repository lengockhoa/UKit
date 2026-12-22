// @test-size medium
// Batch 47, lane 8, file B (rows 11-20 of lane8-rows.json — the ten V5-19 rows). LIVE class: every
// driving case below runs the INSTALLED 5.2.83 CLI's real lifecycle-diagnosis surfaces over real
// consumers — `ukit telemetry status --json` before/after authentic owner events appended through
// the installed segment-store gate, the gate's refusal of an invalid envelope, corruption
// read-gaps, the shipped stopped/blocked semantic-state vocabulary, the trusted no-result bare
// read, one real active mission job, the mission verify chain's owner/authorization limits, and
// the doctor surface's exact-cause diagnosis. All drives live in ./helpers-lane8.js; each case
// closes by persisting one evidence artifact
// (docs/release/evidence/v5-batch47-lane8-V5-19-<NNN>.json) stamped with the observed published
// version and reading it back byte-identical.
import { after, it } from '../nodeTestCompat.mjs';

import {
  SENTENCES, rowTitle, assertSentence, expectRowIdentity, expectGapTie,
  writeEvidence, readEvidence, must, STAMP, PKG,
  baseInstallDrive, doctorPermissionDrive, missionVerifyDrive, lifecycleDiagnosisDrive,
  registryAuthorityDrive, teardownLane8Drives,
} from './helpers-lane8.js';

const stamp = (observedLatest, extra = {}) => ({ stampVersion: STAMP, observedRegistryLatest: observedLatest ?? null, ...(extra ?? {}) });
const evidenceRoundTrip = (itemId, doc) => {
  const back = readEvidence(itemId);
  must(back && JSON.stringify(back) === JSON.stringify(doc), `${itemId}: evidence artifact round-trips byte-identical`);
};

after(() => teardownLane8Drives());

it(rowTitle('V5-19:393', SENTENCES['V5-19:393'], 'trace-limits'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:393';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'trace-limits'), item);
  expectGapTie(item, item);
  // Real drive: the chosen stop/resume/authorization-trace implementation respects concrete
  // project, owner, and operation limits, observed live — a REAL failing verify run is refused
  // (operation limit: exit 1, no evidence recorded, journaled with its observed exit), passing
  // evidence carries a per-session owner digest (owner limit), the receipt's authorization is
  // traceable to the published artifact it cites, and the segment-store gate refuses an invalid
  // envelope (bounded write limit) — all on one real consumer project.
  const d = await missionVerifyDrive();
  const diag = await lifecycleDiagnosisDrive();
  must(d.exits.bad === 1, `the operation limit is enforced: the failing run is refused with exit 1 (got ${d.exits.bad})`);
  must(String(d.outputs.bad).includes('no evidence recorded'), 'the refused run records no evidence (the authorization trace stays honest)');
  const failed = d.journaledRuns.find((r) => r.exitCode === 3);
  must(failed && failed.status === 'failed' && String(failed.command).includes('process.exit(3)'), 'the stop is journaled with its exact command and resulting status');
  must(typeof d.records.test.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(d.records.test.evidenceOwner), `the passing evidence keeps its owner digest (${d.records.test.evidenceOwner})`);
  must(d.records.receipt.ref.includes(PKG) && d.receiptProvenance.unboundWarning === true, 'the receipt authorization trace names its provenance and states its limit (no run provenance)');
  must(diag.invalidEnvelope.ok === false && diag.invalidEnvelope.reason === 'invalid_record', 'the project store limit holds: an invalid envelope is refused, never stored');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain (real refused run + owner digests + receipt provenance) + installed segment-store gate refusal, on one real consumer',
    requirementEstablished: 'the stop/resume/authorization trace respects concrete project, owner, and operation limits',
    observed: {
      project: 'one isolated consumer project (temp HOME + prefix)',
      operationLimits: { badExit: d.exits.bad, noEvidenceOnFailure: true, journaledRuns: d.journaledRuns },
      ownerLimits: { evidenceOwner: d.records.test.evidenceOwner, receiptUnboundWarning: d.receiptProvenance.unboundWarning },
      authorizationTrace: { receiptRef: d.receiptProvenance.ref, integrity: d.receiptProvenance.integrity },
      storeLimit: diag.invalidEnvelope,
    },
    remainingDependency: 'none — every limit was exercised live on the installed CLI',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:394', SENTENCES['V5-19:394'], 'caller-resolution-then-diagnosis'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:394';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'caller-resolution-then-diagnosis'), item);
  expectGapTie(item, item);
  // Real drive: actual caller resolution and artifact version are verified FIRST (the executed
  // bin resolves inside the installed package root; the installed, pinned, and manifest versions
  // all agree), and only then is the diagnosis surface treated as installed-consumer evidence
  // (the telemetry status JSON really comes from that resolved artifact).
  const inst = await baseInstallDrive();
  const diag = await lifecycleDiagnosisDrive();
  must(inst.binRealPath.startsWith(`${inst.pkgRealPath}/`), `the executed caller resolves inside the installed package root (${inst.binRealPath})`);
  must(inst.installedVersion === STAMP && inst.manifest.version === STAMP, `caller artifact version binds the pinned candidate (${inst.installedVersion})`);
  must(diag.inst.binPath === inst.binPath && diag.storeRoot.startsWith(`${inst.tracker.root}/`), `the diagnosis ran through the same resolved consumer (${diag.storeRoot})`);
  must(typeof diag.baseline.stage === 'string' && diag.baseline.stage.length > 0, `the diagnosis evidence carries a real lifecycle stage (${diag.baseline.stage})`);
  must(diag.baseline.records >= 0 && Number.isFinite(diag.baseline.records), `the diagnosis evidence carries a real record count (${diag.baseline.records})`);
  const doc = writeEvidence(item, stamp(inst.observedLatest, {
    class: 'live',
    drive: 'installed-bin caller resolution + version binding verified BEFORE the telemetry diagnosis output is accepted as installed-consumer evidence',
    requirementEstablished: 'caller resolution and artifact version precede the diagnosis distinction; the diagnosis output is bound to the resolved artifact',
    observed: {
      callerResolution: { binRealPath: inst.binRealPath, pkgRealPath: inst.pkgRealPath, installedVersion: inst.installedVersion, manifestVersion: inst.manifest.version },
      diagnosisEvidence: { stage: diag.baseline.stage, records: diag.baseline.records, storeRoot: diag.storeRoot },
    },
    remainingDependency: 'none — resolution ran first and the diagnosis ran through the resolved artifact',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:395', SENTENCES['V5-19:395'], 'state-distinction-link'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:395';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'state-distinction-link'), item);
  expectGapTie(item, item);
  // Real drive: the diagnosis state distinction is linked to the exact requirement it can
  // establish — the shipped schema's blocked-state definition names what the store distinguishes,
  // three DISTINCT semantic states appended through the installed store read back distinctly
  // (keyed by their own record ids), and the telemetry count reflects exactly the accepted events;
  // the genuine remaining dependency is the torn-tail count the same store still records.
  const diag = await lifecycleDiagnosisDrive();
  must(diag.schema.stateNames.length === 3 && new Set(diag.schema.stateNames).size === 3, `three distinct real semantic states were exercised (${JSON.stringify(diag.schema.stateNames)})`);
  must(diag.schema.stateNames.includes('execution.blocked'), 'the blocked state is part of the shipped distinction');
  must(/stopped on an unmet precondition/i.test(diag.schema.blockedDefinition), `the shipped definition ties blocked to stopped execution (${String(diag.schema.blockedDefinition).slice(0, 80)})`);
  const readSemantics = diag.rows.map((r) => r.semantic);
  must(new Set(readSemantics).size === 3 && diag.schema.stateNames.every((n) => readSemantics.includes(n)), `the store reads the states back distinctly (${JSON.stringify(readSemantics)})`);
  must(diag.recordsDelta === 3, `the telemetry count links exactly the accepted events (delta ${diag.recordsDelta})`);
  must(diag.degraded.partialTailBytes > 0 && diag.degraded.statusReadGaps === 0 && diag.restoredReadGaps === 0, `the genuine remaining dependency is real: the torn tail is counted as partial_tail_bytes (${diag.degraded.partialTailBytes}) while read_gaps stays ${diag.degraded.statusReadGaps}, and the restored store reports none (${diag.restoredReadGaps})`);
  const doc = writeEvidence(item, stamp(diag.observedLatest, {
    class: 'live',
    drive: 'installed schema registry + real appends through the installed store gate + telemetry record-count linkage + degraded/restored gap read',
    requirementEstablished: 'the stopped/blocked/ready state distinction is linked to the exact requirement the store can establish and retains its genuine remaining dependency (degraded-read gaps)',
    observed: {
      schema: { blockedDefinition: diag.schema.blockedDefinition, stateNames: diag.schema.stateNames },
      readBackStates: diag.rows, recordsDelta: diag.recordsDelta,
      remainingDependency: { partialTailBytes: diag.degraded.partialTailBytes, statusReadGaps: diag.degraded.statusReadGaps, restoredReadGaps: diag.restoredReadGaps },
    },
    remainingDependency: 'a torn active-segment tail is counted as partial_tail_bytes and skipped (never parsed, never a read gap) — the distinction depends on the store being readable, and that dependency is observable',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:396', SENTENCES['V5-19:396'], 'owner-event-variation'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:396';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'owner-event-variation'), item);
  expectGapTie(item, item);
  // Real drive: authentic owner events and gate observations are checked across a material input
  // variation covered by their contract — valid schema envelopes land through the installed
  // gate, an invalid envelope is refused with typed errors and stores nothing, and a torn line
  // afterwards is counted where the shipped contract counts it (the gate observes the degradation, never hides it).
  const diag = await lifecycleDiagnosisDrive();
  must(diag.appended.length === 3 && diag.appended.every((a) => a.ok === true), `all authentic owner events landed (${diag.appended.length})`);
  must(diag.invalidEnvelope.ok === false && diag.invalidEnvelope.reason === 'invalid_record' && Array.isArray(diag.invalidEnvelope.errors) && diag.invalidEnvelope.errors.length > 0, `the gate refuses the invalid variation with typed errors (got ${JSON.stringify(diag.invalidEnvelope)})`);
  must(diag.rowsAfterInvalid === diag.rows.length, 'the refused variation stores nothing (rows unchanged)');
  must(diag.recordsDelta === diag.appended.length, `the telemetry counter tracks exactly the accepted variation (delta ${diag.recordsDelta})`);
  must(diag.degraded.partialTailBytes > 0 && diag.degraded.statusReadGaps === 0, `the gate observes the torn-line degradation where the shipped contract counts it (partial_tail_bytes: ${diag.degraded.partialTailBytes}, read_gaps: ${diag.degraded.statusReadGaps})`);
  must(diag.restoredReadGaps === 0, 'the restored input reads clean again (the observation is stateful, not sticky)');
  const doc = writeEvidence(item, stamp(diag.observedLatest, {
    class: 'live',
    drive: 'real appends (valid + invalid envelopes) through the installed store gate + telemetry status before/after + torn-line degradation read',
    requirementEstablished: 'authentic owner events and gate observations really vary with the material input: accepted events land and count, invalid input is refused, degradation is visible',
    observed: {
      accepted: diag.appended.map((a) => ({ record_id: a.record_id, semantic: a.semantic })),
      refused: diag.invalidEnvelope,
      counters: { baselineRecords: diag.baseline.records, afterAppendRecords: diag.afterAppendRecords, delta: diag.recordsDelta },
      gateObservations: { partialTailBytes: diag.degraded.partialTailBytes, statusReadGaps: diag.degraded.statusReadGaps, restoredReadGaps: diag.restoredReadGaps },
    },
    remainingDependency: 'none — both contract variations ran through the installed gate',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:397', SENTENCES['V5-19:397'], 'inapplicable-scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:397';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'inapplicable-scope'), item);
  expectGapTie(item, item);
  // Real drive: the genuinely inapplicable cases for the stop/resume/authorization trace are
  // recorded WITH their actual scope conditions — a bare never-installed project has no active
  // job (no mission scope: no AC scope, no store) and no UKit-managed host surface for the
  // permission trace; both are observed through the installed CLI, never invented.
  const diag = await lifecycleDiagnosisDrive();
  const doctor = await doctorPermissionDrive();
  must(diag.bareNoResult.records === null || diag.bareNoResult.records === 0, `the bare project's store is the no-result scope (records: ${JSON.stringify(diag.bareNoResult.records)})`);
  must(diag.mission.bareStatusExit !== undefined, 'the bare mission diagnosis was recorded');
  must(!/\d+ AC\(s\)/.test(diag.mission.bareStatusTail), 'the bare project names no AC scope — stop/resume has no active job to trace');
  must(Array.isArray(doctor.inapplicable.absentHosts) && doctor.inapplicable.absentHosts.length > 0, `the bare project records the inapplicable host scope (absent: ${doctor.inapplicable.absentHosts.join(', ')})`);
  must(typeof doctor.inapplicable.scopeCondition === 'string' && doctor.inapplicable.scopeCondition.length > 0, 'the scope condition is recorded verbatim');
  const doc = writeEvidence(item, stamp(diag.observedLatest, {
    class: 'live',
    drive: 'installed telemetry + mission status over a bare never-installed project + installed doctor host scan',
    requirementEstablished: 'the genuinely inapplicable stop/resume/authorization-trace cases are recorded with their actual scope conditions (no active job, no store, no managed surface)',
    observed: {
      missionScope: { bareStatusExit: diag.mission.bareStatusExit, bareStatusTail: diag.mission.bareStatusTail, scopeCondition: 'no active mission exists — there is no job to stop, resume, or trace' },
      storeScope: { records: diag.bareNoResult.records, active: diag.bareNoResult.active, scopeCondition: 'no segment store exists on a never-installed project' },
      hostScope: doctor.inapplicable,
    },
    remainingDependency: 'none — all inapplicable scopes were observed live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:398', SENTENCES['V5-19:398'], 'record-retention'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:398';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'record-retention'), item);
  expectGapTie(item, item);
  // Real drive: the existing task record retains command, evidence owner, and exact resulting
  // status for authentic owner events and gate observations — the mission journal's records are
  // read back (command / owner digest / exact status / run binding), and the store's accepted
  // owner events are read back with their own record ids and writer identity.
  const d = await missionVerifyDrive();
  const diag = await lifecycleDiagnosisDrive();
  const t = d.records.test;
  must(t.command === 'node -e 0', `the retained task record keeps its command (${t.command})`);
  must(typeof t.evidenceOwner === 'string' && /^[0-9a-f]{12}$/.test(t.evidenceOwner), `the retained task record keeps its evidence owner (${t.evidenceOwner})`);
  must(t.status === 'passed', `the retained task record keeps its exact resulting status (${t.status})`);
  must(d.journaledRuns.some((r) => r.exitCode === 3 && r.status === 'failed'), 'the refused run stays retained with its exact failed status');
  must(diag.appended.length === 3 && diag.appended.every((a) => /^rec-b47-diag-/.test(a.record_id)), `the accepted owner events keep their record ids (${JSON.stringify(diag.appended.map((a) => a.record_id))})`);
  must(diag.rows.length === 3 && diag.rows.every((r) => typeof r.semantic === 'string' && r.semantic.length > 0), 'the store read-back retains each event with its semantic state');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission journal read-back + installed segment-store read-back (accepted owner events)',
    requirementEstablished: 'command, evidence owner, and exact resulting status are retained in the existing task record for authentic owner events and gate observations',
    observed: {
      missionJournal: { missionId: d.missionId, testRecord: { command: t.command, evidenceOwner: t.evidenceOwner, status: t.status, runBound: t.runBound }, journaledRuns: d.journaledRuns },
      storeRecord: { accepted: diag.appended, readBack: diag.rows, storeRoot: diag.storeRoot },
    },
    remainingDependency: 'none — both records were read back from the shipped surfaces',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:399', SENTENCES['V5-19:399'], 'receipt-reconcile'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:399';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'receipt-reconcile'), item);
  expectGapTie(item, item);
  // Real drive: receipt, actual result, and requested scope are reconciled before the
  // stop/resume/authorization-trace evidence is finalized — the receipt cites the published
  // integrity, the journaled actual results (refused failing run + bound passing run) match the
  // requested AC scope, and the accepted owner events reconcile with the telemetry counter.
  const d = await missionVerifyDrive();
  const diag = await lifecycleDiagnosisDrive();
  must(d.exits.bad === 1 && d.exits.good === 0 && d.exits.receipt === 0, `the chain's actual results reconcile with the requested outcomes (${JSON.stringify(d.exits)})`);
  must(d.ac1 && d.ac2 && d.ac1 !== d.ac2, `the requested scope is the captured AC chain (${d.ac1}, ${d.ac2})`);
  must(d.records.receipt.ref === d.receiptProvenance.ref, 'the receipt matches the exact requested scope ref');
  must(d.receiptProvenance.integrity.startsWith('sha512-'), 'the receipt reconciles with the real published integrity');
  must(diag.recordsDelta === diag.appended.length, `the owner-event side reconciles too (delta ${diag.recordsDelta} == accepted ${diag.appended.length})`);
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed mission verify chain (receipt vs journaled actual results vs requested AC scope) + segment-store counter reconciliation',
    requirementEstablished: 'receipt, actual result, and requested scope reconcile before the stop/resume/authorization-trace evidence is finalized',
    observed: {
      missionId: d.missionId, acScope: [d.ac1, d.ac2], exits: d.exits,
      journaledRuns: d.journaledRuns, receiptRef: d.receiptProvenance.ref, integrity: d.receiptProvenance.integrity,
      ownerEventReconcile: { accepted: diag.appended.length, delta: diag.recordsDelta },
    },
    remainingDependency: 'none — all sides of the reconciliation came from the same live runs',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:400', SENTENCES['V5-19:400'], 'direct-reference'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:400';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'direct-reference'), item);
  expectGapTie(item, item);
  // Real drive: the diagnosis state distinction is captured with DIRECT references to the actual
  // observed operation — the store path inside the consumer, the accepted events' record ids and
  // semantic names, the exact record-count delta, and the torn-line gap count all point at the
  // real store the installed CLI wrote and read.
  const diag = await lifecycleDiagnosisDrive();
  must(diag.storeRoot.startsWith(diag.inst.prefix) || diag.storeRoot.includes('.ukit'), `the direct reference names the real store path (${diag.storeRoot})`);
  must(diag.appended.length === 3 && diag.rows.length === 3, `the captured events are the real accepted ones (${diag.appended.length})`);
  must(diag.rows.every((r) => /^rec-b47-diag-\d+$/.test(r.id)), `each captured state keeps its direct record id (${JSON.stringify(diag.rows.map((r) => r.id))})`);
  must(diag.recordsDelta === 3, `the count delta is the direct observed number (${diag.recordsDelta})`);
  must(diag.degraded.partialTailBytes > 0 && diag.degraded.statusReadGaps === 0 && diag.restoredReadGaps === 0, `the degradation observation carries its direct counts (partial_tail_bytes ${diag.degraded.partialTailBytes}, read_gaps ${diag.degraded.statusReadGaps} -> restored ${diag.restoredReadGaps})`);
  must(typeof diag.activePath === 'string' && diag.activePath.endsWith('active.jsonl'), `the torn line was observed on the named active segment (${diag.activePath})`);
  const doc = writeEvidence(item, stamp(diag.observedLatest, {
    class: 'live',
    drive: 'installed store append/read operations captured with direct references (store path, record ids, semantic names, count delta, gap counts)',
    requirementEstablished: 'the diagnosis state distinction is captured with a direct reference to the actually observed store operations',
    observed: {
      storeRoot: diag.storeRoot, activeSegment: diag.activePath,
      acceptedEvents: diag.appended, readBack: diag.rows,
      recordsDelta: diag.recordsDelta, partialTailBytes: diag.degraded.partialTailBytes, statusReadGaps: diag.degraded.statusReadGaps, restoredReadGaps: diag.restoredReadGaps,
      schemaStates: diag.schema.stateNames,
    },
    remainingDependency: 'none — every reference points at the real observed store',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:401', SENTENCES['V5-19:401'], 'exact-cause-next-action'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:401';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'exact-cause-next-action'), item);
  expectGapTie(item, item);
  // Real drive: diagnosis reaches the exact cause AND the safe next eligible action, live — the
  // corrupt config is named by its shipped cause vocabulary (corrupt-runtime-config) with exit 1,
  // the corrective restore is the next eligible action and its outcome is verified
  // field-for-field against the recorded baseline posture; the store side shows the same shape
  // (a torn tail is counted as partial_tail_bytes, and restoring the bytes clears it).
  const d = await doctorPermissionDrive();
  const diag = await lifecycleDiagnosisDrive();
  must(d.exits.corrupted === 1, `the broken posture is refused with a real exit (got ${d.exits.corrupted})`);
  must(d.corrupted.effective === 'unknown', `the exact cause degrades the effective posture to unknown (got ${d.corrupted.effective})`);
  must(Array.isArray(d.corrupted.failures) && d.corrupted.failures.length > 0 && JSON.stringify(d.corrupted.failures).includes('corrupt-runtime-config'), 'the diagnosis names the exact cause with the shipped vocabulary (corrupt-runtime-config)');
  must(JSON.stringify(d.restored) === JSON.stringify(d.baseline), 'the safe next eligible action (corrective restore) is verified field-for-field against the baseline posture');
  must(diag.degraded.partialTailBytes > 0 && diag.degraded.statusReadGaps === 0 && diag.restoredReadGaps === 0, 'the same exact-cause shape holds on the store surface (torn tail counted, restore clears it)');
  const doc = writeEvidence(item, stamp(d.observedLatest, {
    class: 'live',
    drive: 'installed doctor corrupt-config diagnosis + corrective restore verified against baseline + store torn-line diagnose/restore',
    requirementEstablished: 'diagnosis reaches the exact cause (named vocabulary) and the safe next eligible action (restore) at the claimed support level',
    observed: {
      exactCause: { exit: d.exits.corrupted, effective: d.corrupted.effective, failures: d.corrupted.failures },
      nextAction: { restoredMatchesBaseline: true, exits: d.exits },
      storeSurface: { partialTailBytes: diag.degraded.partialTailBytes, statusReadGaps: diag.degraded.statusReadGaps, restoredReadGaps: diag.restoredReadGaps },
    },
    remainingDependency: 'none — cause and action were both exercised live',
  }));
  evidenceRoundTrip(item, doc);
});

it(rowTitle('V5-19:402', SENTENCES['V5-19:402'], 'real-job-no-result'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:402';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, rowTitle(item, sentence, 'real-job-no-result'), item);
  expectGapTie(item, item);
  // Real drive: ONE real active job is diagnosed (the shipped mission chain names its active
  // mission and counts its ACs on a real consumer) AND the trusted no-result condition is
  // diagnosed (the bare never-installed project reports no store content and no active job, exit
  // 0, nothing invented); the registry side binds the artifact version the diagnosis ran on.
  const auth = await registryAuthorityDrive();
  const diag = await lifecycleDiagnosisDrive();
  must(/^M-/.test(diag.mission.missionId), `one real active job was diagnosed (${diag.mission.missionId})`);
  must(diag.mission.acCount >= 1, `the active job diagnosis counts its ACs (${diag.mission.acCount})`);
  must(diag.baseline.records >= 0 && diag.recordsDelta === 3, `the active job's store is real (records ${diag.baseline.records}, accepted delta ${diag.recordsDelta})`);
  must(diag.bareNoResult.records === null || diag.bareNoResult.records === 0, `the trusted no-result condition holds (records: ${JSON.stringify(diag.bareNoResult.records)})`);
  must(!/\d+ AC\(s\)/.test(diag.mission.bareStatusTail), 'the no-result side diagnoses no active job');
  must(auth.inst.installedVersion === STAMP, `the diagnosis binds the published artifact version (${auth.inst.installedVersion})`);
  const doc = writeEvidence(item, stamp(diag.observedLatest, {
    class: 'live',
    drive: 'installed mission capture/status (one real active job) + bare-project no-result reads (telemetry + mission status) + pinned artifact binding',
    requirementEstablished: 'one real active job is diagnosed and the trusted no-result condition is diagnosed without inventing content',
    observed: {
      activeJob: { missionId: diag.mission.missionId, acCount: diag.mission.acCount, statusLine: diag.mission.statusLine, storeRecords: diag.baseline.records, acceptedDelta: diag.recordsDelta },
      noResult: { records: diag.bareNoResult.records, active: diag.bareNoResult.active, bareStatusTail: diag.mission.bareStatusTail },
      artifactBinding: { installedVersion: auth.inst.installedVersion, pinnedVersion: STAMP },
    },
    remainingDependency: 'none — both sides of the condition were observed live',
  }));
  evidenceRoundTrip(item, doc);
});
