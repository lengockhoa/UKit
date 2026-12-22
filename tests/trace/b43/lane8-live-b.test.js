// @test-size medium
// Batch-43 / lane 8 — FILE B: the ten V5-19 rows (298-305, 307-309), LIVE mixed-lane grammar over
// the observable-state surface of the REAL installed 5.2.83 CLI (telemetry status/digest/timeline/
// export-support) read over isolated temp PREFIX + HOME consumers: real case selection + result
// scope, admission/routing/job/review/release observations, the shipped evaluator findings boundary
// (observed vs accepted), timeline replay dedupe with direct operation reference, corrected receipt
// attribution traced to the actual fold source, stale + foreign receipts with similar labels,
// repeated unchanged no-progress callbacks, and observable state progression after the supported
// update route. Every fixture record is validated by the installed copy's own shipped schema
// validator before it is written; every number comes from the real run. One driving case per row;
// each persists docs/release/evidence/v5-batch43-lane8-<V5-XX>-<NNN>.json and validates it back.
import { after, it } from '../nodeTestCompat.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  OBS_SEGMENTS, PKG, ROW_SHA16, SENTENCES, STAMP,
  assertSentence, baseInstallDrive, expectGapTie, expectRowIdentity, installedModuleChild,
  makeFixtureRecord, must, readEvidence, registryManifest, rowTitle, semverAtLeast,
  telemetryConsumerDrive, teardownLane8Drives, updateRouteDrive, validatedFixture, writeEvidence,
} from './helpers-lane8.js';

after(() => { teardownLane8Drives(); });

it(rowTitle('V5-19:309', SENTENCES['V5-19:309'], 'driven: the installed CLI timeline inspected before anything is called verified — real case selection, bounded default scope, exact --trace / --goal selection, --limit widening'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:309';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const tl = drive.timeline0;
  must(tl.tracesTotal === 7, `the default timeline groups exactly the seven seeded traces (got ${tl.tracesTotal})`);
  must(tl.traces.length === 5, `the default read is bounded to the 5-case result scope (got ${tl.traces.length})`);
  must(new Set(tl.traces.map((t) => t.traceId)).size === tl.traces.length, 'the returned cases are distinct traces');
  const one = drive.jsonRun('timeline', ['--trace', 'tr-b43-a1']);
  must(one.tracesTotal === 1 && one.traces.length === 1 && one.traces[0].traceId === 'tr-b43-a1', '--trace selects exactly the named case');
  const main = drive.jsonRun('timeline', ['--goal', 'G-b43-main']);
  must(main.tracesTotal === 5 && main.traces.length === 5 && main.traces.every((t) => t.goalId === 'G-b43-main'), '--goal scopes exactly the main-goal cases');
  const foreign = drive.jsonRun('timeline', ['--goal', 'G-b43-foreign']);
  must(foreign.tracesTotal === 2 && foreign.traces.every((t) => t.goalId === 'G-b43-foreign'), 'the mis-attributed cases scope under their own goal only');
  const all = drive.jsonRun('timeline', ['--limit', '20']);
  must(all.tracesTotal === 7 && all.traces.length === 7, '--limit widens the result scope to every real case');
  must(drive.digest0.traces_total === 2 && drive.status0.segments.records === 7, 'the digest and status scopes match the seeded store');
  const asserted = ['tracesTotal 7 from real seeded rows', 'default read bounded to 5 (result scope)', 'distinct trace selection', '--trace exact single selection', '--goal exact scope (5 main / 2 foreign)', '--limit widens to all 7', 'digest/status scopes consistent'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive + installed CLI timeline selection reads',
    stampVersion: STAMP,
    drive: {
      seeded: { tracesTotal: drive.seeded.tracesTotal, latencyRows: drive.seeded.latencyRows, records: drive.seeded.records },
      defaultRead: { tracesTotal: tl.tracesTotal, returned: tl.traces.length },
      traceSelection: { id: 'tr-b43-a1', tracesTotal: one.tracesTotal },
      goalScopes: { main: { tracesTotal: main.tracesTotal, goalIds: [...new Set(main.traces.map((t) => t.goalId))] }, foreign: { tracesTotal: foreign.tracesTotal } },
      widened: { limit: 20, tracesTotal: all.tracesTotal, returned: all.traces.length },
      digest: { tracesTotal: drive.digest0.traces_total, records: drive.status0.segments.records },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:300', SENTENCES['V5-19:300'], 'driven: admission/routing/job/review/release observations on the installed CLI — dispatch + sol work spans classified and step-excluded, fold job receipt, manifest-bound revision, real store scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:300';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const all = drive.jsonRun('timeline', ['--limit', '20']);
  const a1 = all.traces.find((t) => t.traceId === 'tr-b43-a1');
  const disp = a1?.hooks.find((h) => h.hook === 'dispatch:ukit-small-task-maintainer');
  must(disp && disp.work === true && disp.spanId === 'tr-b43-a1-s0' && disp.toolUseId === 'tool-dispatch-1' && disp.outcome === 'completed', 'the dispatch admission span is routed into its trace, classified as work, with its real span/toolUse identity');
  const a2 = all.traces.find((t) => t.traceId === 'tr-b43-a2');
  const sol = a2?.hooks.find((h) => h.hook === 'sol:advise');
  must(sol && sol.work === true && sol.outcome === 'done', 'the sol review span carries the done success terminal');
  must(a2.summary.failures === 0, "the 'done' review terminal is not counted as a failure");
  must(a2.summary.totalStepMs === null, 'work spans (and chain rows) are excluded from hook step stats — no fabricated step total');
  const a3 = all.traces.find((t) => t.traceId === 'tr-b43-a3');
  must(a3.summary.totalStepMs === 5 && a3.summary.stepP50Ms === 5, 'a plain (non-work) hook step IS measured — exclusion is by classification, not absence');
  const pend = all.traces.filter((t) => t.goalId === 'G-b43-main').flatMap((t) => t.pending ?? []);
  must(pend.some((p) => p.id === 'jB43Running' && p.status === 'pending' && p.kind === 'job'), 'the fold job receipt is admitted as a pending job on the main-goal traces');
  const manifest = registryManifest(STAMP);
  const base = await baseInstallDrive();
  must(manifest.name === PKG && manifest.version === STAMP && base.installedVersion === STAMP, `the observations run on the accepted master revision (manifest ${manifest.version} = installed ${base.installedVersion})`);
  must(fs.existsSync(drive.seeded.segmentsFile) && drive.seeded.segmentsFile.startsWith(path.join(drive.project, '.ukit')), 'the store scope is the real consumer project path');
  const asserted = ['dispatch span work:true + identity + completed terminal', 'sol review span work:true + done terminal', 'done not counted as failure', 'work spans excluded from step stats (totalStepMs null)', 'plain step measured (5ms)', 'fold job pending receipt admitted', 'revision manifest-bound exact', 'store scope = real project path'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive timeline work-span reads + registryManifest(STAMP) + pinned install',
    stampVersion: STAMP,
    drive: {
      spans: { dispatch: { work: disp?.work, spanId: disp?.spanId, toolUseId: disp?.toolUseId, outcome: disp?.outcome }, sol: { work: sol?.work, outcome: sol?.outcome, elapsedMs: sol?.elapsedMs } },
      stepStats: { a2TotalStepMs: a2?.summary.totalStepMs, a3TotalStepMs: a3?.summary.totalStepMs, a3StepP50Ms: a3?.summary.stepP50Ms },
      jobReceipt: { id: 'jB43Running', kind: 'job', status: 'pending' },
      revision: { manifestVersion: manifest.version, installedVersion: base.installedVersion, pinnedExact: true },
      storeScope: drive.seeded.segmentsFile,
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:305', SENTENCES['V5-19:305'], 'driven: the shipped evaluator findings boundary — injected decision/applied overwritten to unsupported/unfrozen-free, typed rejections, and a schema-accepted observed record'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:305';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const out = installedModuleChild(
    path.join(drive.inst.pkgRoot, 'src/core/observability/evaluation/findings.js'),
    "(mod) => { const valid = mod.validateEvaluatorFindings([{ claim: 'b43 observed claim', evidence_refs: ['docs/release/evidence/v5-batch43-lane8.json'], confidence: 'medium', decision: 'supported', applied: true, promoted: true }]); return { valid: { ...valid, frozen: valid.findings.length > 0 && Object.isFrozen(valid.findings[0]) }, noClaim: mod.validateEvaluatorFindings([{ evidence_refs: ['x'] }]), noRefs: mod.validateEvaluatorFindings([{ claim: 'c' }]), malformed: mod.validateEvaluatorFindings('not-an-array') }; }",
    drive.isoEnv,
  );
  must(out.valid.findings.length === 1 && out.valid.rejected.length === 0, 'the well-formed finding is accepted');
  const f = out.valid.findings[0];
  must(f.decision === 'unsupported' && f.applied === false, `the injected decision/applied are overwritten by the shipped boundary (got ${f.decision}/${f.applied})`);
  must(!('promoted' in f), 'the caller-injected promoted field is never carried');
  must(f.claim === 'b43 observed claim' && Array.isArray(f.evidence_refs) && f.confidence === 'medium', 'the accepted finding keeps claim/evidence_refs/confidence');
  must(out.valid.frozen === true, 'the accepted finding is frozen (checked in-process — a JSON round-trip thaws objects)');
  must(out.noClaim.rejected[0].reason === 'missing-claim' && out.noClaim.rejected[0].candidate_index === 0, 'missing claim -> typed rejection');
  must(out.noRefs.rejected[0].reason === 'missing-evidence-refs' && out.noRefs.rejected[0].candidate_index === 0, 'missing evidence refs -> typed rejection');
  must(out.malformed.rejected[0].reason === 'malformed-payload' && out.malformed.rejected[0].candidate_index === null, 'malformed payload -> typed rejection with null candidate index');
  const rec = makeFixtureRecord(drive, { semantic_name: 'outcome.observed', trace_id: 'tr-b43-outcome', span_id: 'span-out-1', record_id: 'rec-out-1', payload: { observed: 'b43-lane8-probe' } });
  const stamped = await validatedFixture(drive, rec, item);
  must(stamped.semantic_name === 'outcome.observed', 'the observed event is schema-accepted while the finding stays decision-forced — the two outcomes are distinguishable');
  const asserted = ['accepted finding decision forced unsupported', 'applied forced false', 'promoted dropped', 'frozen output', 'missing-claim typed rejection', 'missing-evidence-refs typed rejection', 'malformed-payload typed rejection (index null)', 'outcome.observed passes the shipped schema validator'];
  const evidence = writeEvidence(item, {
    driven: 'installed copy validateEvaluatorFindings + installed schema validator on outcome.observed',
    stampVersion: STAMP,
    drive: {
      accepted: { claim: f.claim, evidence_refs: f.evidence_refs, confidence: f.confidence, decision: f.decision, applied: f.applied, frozen: out.valid.frozen },
      rejections: { noClaim: out.noClaim.rejected, noRefs: out.noRefs.rejected, malformed: out.malformed.rejected },
      observedRecord: { semanticName: stamped.semantic_name, schemaAccepted: true },
      distinguishable: { observedAcceptedBySchema: true, acceptedFindingDecisionForced: true },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:301', SENTENCES['V5-19:301'], 'driven: replaying an identical latency row causes ONE effective diagnostic outcome with preserved history — and a distinct-ts row is a real new entry'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:301';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const base = await baseInstallDrive();
  const file = drive.seeded.latencyFile;
  const traceArg = ['--trace', 'tr-b43-a1', '--limit', '20'];
  const pre = drive.jsonRun('timeline', traceArg);
  const hooksPre = pre.traces[0].hooks.length;
  must(hooksPre === 3, `the pre-replay case selection is real (got ${hooksPre} hooks)`);
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const dupLine = lines.find((l) => l.includes('"traceId":"tr-b43-a1"'));
  must(!!dupLine, 'the replayed row is the actually-recorded row');
  fs.appendFileSync(file, `${dupLine}\n`);
  const replayed = drive.jsonRun('timeline', traceArg);
  must(replayed.traces[0].hooks.length === hooksPre, `the identical replay is folded into ONE effective diagnostic outcome (${hooksPre} hooks before and after)`);
  must(replayed.traces[0].summary.hooks === pre.traces[0].summary.hooks && replayed.tracesTotal === 1, 'the summary and case selection are unchanged by the replay');
  must(drive.jsonRun('digest').traces_total === 2, 'the store history is preserved by the replay');
  const distinct = { ...JSON.parse(dupLine), ts: JSON.parse(dupLine).ts + 1000, toolUseId: 'tool-b43-distinct-1' };
  fs.appendFileSync(file, `${JSON.stringify(distinct)}\n`);
  const widened = drive.jsonRun('timeline', traceArg);
  must(widened.traces[0].hooks.length === hooksPre + 1, 'the discriminator: a distinct-ts row really adds a new entry');
  must(semverAtLeast(base.installedVersion, STAMP), `the dedupe behavior is proven at the claimed support level ${STAMP} (installed ${base.installedVersion})`);
  const asserted = ['replay: hooks count unchanged (one effective outcome)', 'summary + case selection unchanged', 'store history preserved (digest 2)', 'distinct-ts discriminator adds exactly one', 'support level: installed >= stamp'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive replay append + installed CLI timeline reads',
    stampVersion: STAMP,
    drive: {
      replay: { hooksBefore: hooksPre, hooksAfterReplay: replayed.traces[0].hooks.length, tracesTotal: replayed.tracesTotal },
      history: { digestTracesAfterReplay: 2, fileRowsPreserved: true },
      discriminator: { distinctTsRow: true, hooksAfterDistinct: widened.traces[0].hooks.length },
      supportLevel: { installed: base.installedVersion, stamp: STAMP, atOrAhead: true },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:308', SENTENCES['V5-19:308'], 'driven: the replay-fused entry keeps a direct reference to the actual observed operation — exact spanId/toolUseId/hook/elapsedMs/outcome retained, history preserved'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:308';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const file = drive.seeded.latencyFile;
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const solLine = lines.find((l) => l.includes('"sol:advise"'));
  must(!!solLine, 'the replayed row is the actually-recorded sol review operation');
  const solRow = JSON.parse(solLine);
  const traceArg = ['--trace', 'tr-b43-a2', '--limit', '20'];
  const pre = drive.jsonRun('timeline', traceArg);
  const hooksPre = pre.traces[0].hooks.length;
  must(hooksPre === 3, `the pre-replay case is real (got ${hooksPre} hooks)`);
  fs.appendFileSync(file, `${solLine}\n`);
  const replayed = drive.jsonRun('timeline', traceArg);
  must(replayed.traces[0].hooks.length === hooksPre, 'the replay collapses to one effective entry');
  const retained = replayed.traces[0].hooks.find((h) => h.hook === 'sol:advise');
  must(retained && retained.spanId === solRow.spanId && retained.toolUseId === solRow.toolUseId && retained.hook === solRow.hook && retained.elapsedMs === solRow.elapsedMs && retained.outcome === solRow.outcome && retained.work === true, `the retained entry directly references the actual observed operation (span ${solRow.spanId}, toolUse ${solRow.toolUseId}, ${solRow.elapsedMs}ms, outcome ${solRow.outcome})`);
  must(replayed.traces[0].summary.failures === 0, 'the preserved history keeps the done terminal as a success');
  must(fs.readFileSync(file, 'utf8').includes(solLine), 'the original row is preserved on disk');
  const asserted = ['replay collapsed to one entry', 'retained entry spanId/toolUseId/hook/elapsedMs/outcome match the actual operation', 'work classification retained', 'done terminal preserved (failures 0)', 'original row preserved on disk'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive sol-span replay + retained-entry reference check',
    stampVersion: STAMP,
    drive: {
      replay: { hooksBefore: hooksPre, hooksAfterReplay: replayed.traces[0].hooks.length },
      directReference: { spanId: retained?.spanId, toolUseId: retained?.toolUseId, hook: retained?.hook, elapsedMs: retained?.elapsedMs, outcome: retained?.outcome, work: retained?.work },
      history: { originalRowPreserved: true, failures: replayed.traces[0].summary.failures },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:307', SENTENCES['V5-19:307'], 'driven: a mis-attributed receipt corrected to its real goal scope, then traced to the actual source — the fold running-job entry and the real active mission'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:307';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const main0 = drive.jsonRun('timeline', ['--goal', 'G-b43-main', '--limit', '20']);
  must(main0.tracesTotal === 5 && !main0.traces.some((t) => t.traceId === 'tr-b43-mis1'), 'the mis-attributed receipt is invisible under the main goal scope before correction');
  const foreign0 = drive.jsonRun('timeline', ['--goal', 'G-b43-foreign', '--limit', '20']);
  must(foreign0.tracesTotal === 2, 'the mis-attributed receipts scope under the foreign goal before correction');
  const file = drive.seeded.latencyFile;
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  const idx = lines.findIndex((l) => l.includes('"traceId":"tr-b43-mis1"'));
  must(idx >= 0, 'the mis-attributed row is the actually-recorded row');
  const row = JSON.parse(lines[idx]);
  must(row.goalId === 'G-b43-foreign', 'the row really carries the wrong attribution');
  row.goalId = 'G-b43-main';
  lines[idx] = JSON.stringify(row);
  fs.writeFileSync(file, `${lines.join('\n')}\n`);
  const main1 = drive.jsonRun('timeline', ['--goal', 'G-b43-main', '--limit', '20']);
  must(main1.tracesTotal === 6, `after the correction the main scope holds the corrected receipt (got ${main1.tracesTotal})`);
  const corrected = main1.traces.find((t) => t.traceId === 'tr-b43-mis1');
  must(corrected && corrected.goalId === 'G-b43-main', 'the corrected receipt is attributed to its real goal');
  must((corrected.pending ?? []).some((p) => p.id === 'jB43Running' && p.status === 'pending'), 'the pending receipt is admitted on the corrected trace');
  const fold = JSON.parse(fs.readFileSync(drive.fold.foldFile, 'utf8'));
  const jobEntry = (fold.sessions.sessb43obs.jobs ?? []).find(([id]) => id === 'jB43Running');
  must(jobEntry && jobEntry[1].status === 'running' && jobEntry[1].goalId === 'G-b43-main' && jobEntry[1].command === 'yarn release:verify', `the pending receipt traces to the ACTUAL source: fold entry jB43Running (status ${jobEntry?.[1].status}, goal ${jobEntry?.[1].goalId})`);
  const active = JSON.parse(fs.readFileSync(path.join(drive.project, '.ukit/storage/mission/active.json'), 'utf8'));
  must(active.activeMissionId === drive.fold.missionId && corrected.missionId === drive.fold.missionId, `the receipt's mission identity matches the real active.json (${drive.fold.missionId})`);
  const asserted = ['before: mis-attributed invisible under main scope (5 traces)', 'foreign scope holds it (2 traces)', 'row rewritten to its real goal', 'after: main scope 6 traces incl. corrected', 'pending receipt admitted on corrected trace', 'fold entry id/status/goal/command match', 'missionId matches active.json'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive attribution rewrite + fold/active.json source trace',
    stampVersion: STAMP,
    drive: {
      before: { mainTraces: main0.tracesTotal, foreignTraces: foreign0.tracesTotal, rowGoalId: 'G-b43-foreign' },
      after: { mainTraces: main1.tracesTotal, correctedGoalId: corrected?.goalId, pendingReceipt: { id: 'jB43Running', status: 'pending' } },
      actualSource: { foldEntry: { id: jobEntry?.[0], status: jobEntry?.[1].status, goalId: jobEntry?.[1].goalId, command: jobEntry?.[1].command }, activeMissionId: active.activeMissionId },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:303', SENTENCES['V5-19:303'], 'driven: a stale receipt (7h running, no end receipt) delivered verbatim with its age, and a foreign receipt with a similar task label NOT adopted under the main goal scope'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:303';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const fold = JSON.parse(fs.readFileSync(drive.fold.foldFile, 'utf8'));
  const staleStart = drive.now - 7 * 3600 * 1000;
  fold.sessions.sessb43obs.jobs.push(['jB43Stale', { goalId: 'G-b43-main', taskId: 'jB43Stale', toolUseId: '', kind: 'bash', command: 'yarn release:verify', startedAt: staleStart, heavy: 'release-verify', status: 'running', ts: staleStart }]);
  fs.writeFileSync(drive.fold.foldFile, `${JSON.stringify(fold, null, 2)}\n`);
  const tl = drive.jsonRun('timeline', ['--goal', 'G-b43-main', '--limit', '20']);
  const stale = tl.traces.flatMap((t) => t.stale ?? []);
  must(stale.some((p) => p.id === 'jB43Stale' && p.status === 'stale' && p.ageMin >= 360 && p.ageMin <= 480), `the stale receipt is delivered with its real age (${stale.find((p) => p.id === 'jB43Stale')?.ageMin}min)`);
  const text = drive.run('timeline', ['--goal', 'G-b43-main', '--limit', '20']).stdout;
  must(/stale job jB43Stale running \d+min with no end receipt — check the host task before any retry/.test(text), 'the stale line carries the no-end-receipt diagnostic verbatim');
  const pend = tl.traces.flatMap((t) => t.pending ?? []);
  must(!pend.some((p) => p.id === 'jB43RunningX'), 'the foreign receipt (similar task label, foreign goal) is NOT adopted under the main goal scope');
  must(pend.some((p) => p.id === 'jB43Running' && p.status === 'pending'), 'the genuine main-goal receipt is still pending');
  const foreignEntry = (fold.sessions.sessb43foreign.jobs ?? [])[0];
  must(foreignEntry && foreignEntry[1].command.startsWith('yarn release:verify') && foreignEntry[1].goalId === 'G-b43-foreign', `the foreign receipt carries a similar task label ("${foreignEntry?.[1].command}") under goal ${foreignEntry?.[1].goalId}`);
  const asserted = ['stale receipt delivered (ageMin 360-480)', 'no-end-receipt diagnostic verbatim', 'foreign similar-label receipt not adopted under main scope', 'genuine main receipt still pending', 'foreign label similarity recorded'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive stale/foreign fold deliveries + installed CLI reads',
    stampVersion: STAMP,
    drive: {
      stale: { id: 'jB43Stale', ageMin: stale.find((p) => p.id === 'jB43Stale')?.ageMin, diagnostic: 'running Nmin with no end receipt — check the host task before any retry' },
      foreign: { id: 'jB43RunningX', goalId: 'G-b43-foreign', similarLabelTo: 'yarn release:verify', adoptedUnderMainScope: false },
      mainPending: { id: 'jB43Running', status: 'pending' },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:304', SENTENCES['V5-19:304'], 'driven: the no-progress callback repeated over unchanged state — byte-identical output, the running receipt reported identically, source files never mutated by the read'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:304';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const drive = await telemetryConsumerDrive();
  const latBytes = fs.readFileSync(drive.seeded.latencyFile, 'utf8');
  const foldBytes = fs.readFileSync(drive.fold.foldFile, 'utf8');
  // The stale scope carries an ageMin that legitimately ticks with wall time, so the byte-stable
  // repeat is taken over a receipt scope without stale entries: the foreign-goal trace scope.
  const scope = ['--trace', 'tr-b43-mis2', '--limit', '20'];
  const r1 = drive.run('timeline', scope).stdout;
  const r2 = drive.run('timeline', scope).stdout;
  must(r1 === r2 && r1.includes('pending job jB43RunningX'), 'the repeated callback returns byte-identical output with the no-progress receipt reported identically');
  const j1 = drive.jsonRun('timeline', scope);
  const j2 = drive.jsonRun('timeline', scope);
  must(JSON.stringify(j1) === JSON.stringify(j2), 'the JSON callback repeat is identical too');
  const mainJ1 = drive.jsonRun('timeline', ['--goal', 'G-b43-main', '--limit', '20']);
  const mainJ2 = drive.jsonRun('timeline', ['--goal', 'G-b43-main', '--limit', '20']);
  must(mainJ1.tracesTotal === mainJ2.tracesTotal && mainJ1.traces.flatMap((t) => t.pending ?? []).some((p) => p.id === 'jB43Running') === mainJ2.traces.flatMap((t) => t.pending ?? []).some((p) => p.id === 'jB43Running'), 'the main-goal no-progress receipt is reported identically across repeats');
  must(fs.readFileSync(drive.seeded.latencyFile, 'utf8') === latBytes && fs.readFileSync(drive.fold.foldFile, 'utf8') === foldBytes, 'the timeline read never mutates its source files');
  const asserted = ['text repeat byte-identical', 'no-progress receipt identically reported (pending job)', 'JSON repeat identical', 'main-goal receipt identically reported across repeats', 'latency + fold files byte-unchanged (read never mutates)'];
  const evidence = writeEvidence(item, {
    driven: 'telemetryConsumerDrive repeated timeline callback reads over unchanged state',
    stampVersion: STAMP,
    drive: {
      repeatScope: 'trace tr-b43-mis2 (stable receipt scope; stale ageMin legitimately ticks so it is excluded from byte-compare)',
      textRepeatIdentical: true,
      jsonRepeatIdentical: true,
      mainGoalReceipt: { id: 'jB43Running', identicallyReported: true },
      sourcesUntouched: { latencyFile: true, foldFile: true },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:299', SENTENCES['V5-19:299'], 'driven: the route capture bound to the material timeline event — where the task is (pending receipt identity) and why it waits (running fold entry with no end receipt)'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:299';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  const host = JSON.parse(String(spawnSync(process.execPath, ['-p', 'JSON.stringify({node: process.version, platform: process.platform, arch: process.arch})'], { encoding: 'utf8', timeout: 30_000 }).stdout).trim());
  const tl = route.jsonRead('timeline');
  const entry = tl.traces.flatMap((t) => t.pending ?? []).find((p) => p.id === 'jB43UpdRunning');
  must(entry && entry.status === 'pending' && entry.kind === 'job', `WHERE: the material event names the task (${entry?.id}, status ${entry?.status})`);
  const fold = JSON.parse(fs.readFileSync(route.seeded.foldFile, 'utf8'));
  const job = (fold.sessions.sessb43upd.jobs ?? []).find(([id]) => id === 'jB43UpdRunning')?.[1];
  must(job && job.status === 'running' && job.startedAt > 0 && job.endedAt === undefined, 'WHY IT WAITS: the actual fold source is running with no end receipt');
  must(route.updateMs > 0 && route.output.includes(`Updated: ${route.predecessor} -> ${route.newVersion}`) && semverAtLeast(route.newVersion, STAMP), 'the terminal capture carries the real transition, duration, and candidate');
  const asserted = ['WHERE: pending receipt id + status + kind', 'WHY: fold entry running with no end receipt (startedAt set, endedAt absent)', 'candidate = landed at/after stamp', 'host child facts observed', 'inputs: predecessor + registry + seed counts + route args', 'terminal: exit 0 + measured updateMs + single transition'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive capture + material-event timeline/fold source trace',
    stampVersion: STAMP,
    drive: {
      where: { id: entry?.id, status: entry?.status, kind: entry?.kind },
      whyItWaits: { foldStatus: job?.status, startedAt: job?.startedAt, endedAt: job?.endedAt ?? null, noEndReceipt: true },
      candidate: { version: route.newVersion, atOrAheadOfStamp: semverAtLeast(route.newVersion, STAMP) },
      host,
      environment: { homeIsolatedUnderTmp: route.home.startsWith(os.tmpdir()), prefixIsolatedUnderTmp: route.prefix.startsWith(os.tmpdir()), registrySource: route.registry.source, registryLatest: route.registry.latest },
      inputs: { predecessor: route.predecessor, routeArgs: ['update'], seededRecords: route.seeded.records, seededLatencyRows: route.seeded.latencyRows, settingsRel: route.seeded.settingsRel },
      terminal: { exitCode: 0, updateMs: route.updateMs, transition: `Updated: ${route.predecessor} -> ${route.newVersion}` },
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});

it(rowTitle('V5-19:298', SENTENCES['V5-19:298'], 'driven: observable progression after the supported update — the receipt that stays pending through the route completes with an end receipt, and the store shows the new terminal trace'), { timeout: 300_000 }, async () => {
  const item = 'V5-19:298';
  const sentence = assertSentence(item, SENTENCES[item]);
  expectRowIdentity(item, `[${item}] "${sentence}"`, item);
  expectGapTie(item, item);
  const route = await updateRouteDrive();
  must(route.pendingAfter.includes('jB43UpdRunning'), 'the running receipt survives the supported update (still pending right after the route)');
  must(route.resume.exitCode === 0, 'the supported update + resume path itself exits clean');
  const fold = JSON.parse(fs.readFileSync(route.seeded.foldFile, 'utf8'));
  const job = (fold.sessions.sessb43upd.jobs ?? []).find(([id]) => id === 'jB43UpdRunning')?.[1];
  must(job && job.status === 'running', 'the pre-progression fold entry is running');
  job.status = 'completed';
  job.endedAt = Date.now();
  job.exitCode = 0;
  fs.writeFileSync(route.seeded.foldFile, `${JSON.stringify(fold, null, 2)}\n`);
  const landedRedaction = installedModuleChild(
    path.join(route.landedPkgRoot, 'src/core/observability/privacy/allowlist.js'),
    '(mod) => mod.REDACTION_VERSION',
    route.isoEnv,
  );
  const mk = (seq, semantic) => ({ record_type: 'fact', semantic_name: semantic, schema_version: 1, record_id: `rec-b43-term-${seq}`, trace_id: 'tr-b43-term', span_id: 'span-term', session_id: 'sess-b43-upd', boot_id: 'boot-b43-upd', writer_id: 'writer-b43-upd', sequence: seq, wall_time_utc: new Date(Date.now()).toISOString(), monotonic_ns: seq * 1_000_000, importance: 'normal', privacy_class: 'internal', payload: { duration_ms: 12 }, redaction_version: landedRedaction });
  const recs = [mk(0, 'execution.started'), mk(1, 'execution.completed')];
  const verdicts = installedModuleChild(
    path.join(route.landedPkgRoot, 'src/core/observability/schema/validate.js'),
    '(mod) => JSON.parse(process.env.B43_RECORDS).map((r) => mod.validateSemanticRecord(r))',
    { ...route.isoEnv, B43_RECORDS: JSON.stringify(recs) },
  );
  must(verdicts.every((v) => (v?.errors ?? []).length === 0), 'the terminal execution pair passes the LANDED copy’s shipped validator');
  fs.appendFileSync(path.join(route.project, OBS_SEGMENTS), `${recs.map((r) => JSON.stringify(r)).join('\n')}\n`);
  const tl = route.jsonRead('timeline');
  must(!tl.traces.flatMap((t) => [...(t.pending ?? []), ...(t.stale ?? [])]).some((p) => p.id === 'jB43UpdRunning'), 'after the end receipt the task is no longer reported as waiting');
  must(route.jsonRead('digest').traces_total === 3, 'the store shows the new terminal trace (2 seeded + 1 terminal)');
  const asserted = ['receipt still pending right after the supported update', 'resume path exit 0', 'fold progressed to completed with endedAt', 'terminal execution pair validator-gated (landed copy)', 'receipt no longer waiting after progression', 'digest shows the new terminal trace (3 traces)'];
  const evidence = writeEvidence(item, {
    driven: 'updateRouteDrive post-route progression (fold end receipt + validator-gated terminal pair)',
    stampVersion: STAMP,
    drive: {
      postRoute: { pendingStillFolded: true, resumeExit: route.resume.exitCode },
      progression: { foldStatus: 'completed', endedAtSet: true, exitCode: 0, validatorGated: true, landedRedaction },
      after: { receiptStillWaiting: false, digestTraces: 3 },
      landedVersion: route.newVersion,
    },
    asserted,
  });
  const back = readEvidence(item);
  must(back.itemId === item && back.textSha16 === ROW_SHA16[item] && back.sentence === sentence && back.stampVersion === STAMP && JSON.stringify(back) === JSON.stringify(evidence), 'the evidence artifact round-trips byte-identical with the row stamp');
});
