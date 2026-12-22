// @test-size large
// b43 lane 7 — V5-11 rows (278-280, 288-294), LIVE class. One driving it() per row, exactly once
// across the two lane-7 files. Every row drives the real published package surfaces (registry reads,
// real npm installs into isolated temp consumers, the shipped staged-release / publish-guard scripts,
// the real `ukit update` route) and persists one evidence artifact per row stamped with the observed
// published version. V5-19 rows live in lane7-live-b.test.js.
import { after } from '../nodeTestCompat.mjs';
import { it } from '../nodeTestCompat.mjs';
import {
  POOL_STAMP, SENTENCES, assertSentence, expectGapTie, expectRowIdentity, readEvidence, rowTitle,
  writeEvidence, must, semverAtLeast, teardownLane7Drives,
  exactInstallDrive, guardProvenanceDrive, stagedAckDrive, updateRouteDrive, reevaluateDrive,
} from './helpers-lane7.js';

after(() => { teardownLane7Drives(); });

// V5-11:278 — dependents verified before accepting; settings, Skills, memory, task state preserved
// on the integrated result. Real route: published predecessor -> real `ukit update --no-install`
// over the live registry; the affected dependents (store digest, task-state fold, settings, memory,
// Skills inventory) are read back with the LANDED CLI BEFORE the route result is accepted.
it(rowTitle('V5-11:278', SENTENCES['V5-11:278'], 'driven: real update route over live registry, dependents verified with landed CLI before accept'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:278', SENTENCES['V5-11:278']);
  const row = expectRowIdentity('V5-11:278', rowTitle('V5-11:278', SENTENCES['V5-11:278']), 'V5-11:278');
  expectGapTie('V5-11:278', 'V5-11:278');
  const route = await updateRouteDrive();
  must(String(route.output).includes(`Updated: ${route.predecessor} -> ${route.newVersion}`), 'the real route output names the actual transition');
  must(route.predecessor && route.newVersion && route.newVersion !== route.predecessor, 'the route really moved the managed asset');
  must(semverAtLeast(route.newVersion, POOL_STAMP), `the integrated result is at the pool support level ${POOL_STAMP} or later (got ${route.newVersion})`);
  // Affected dependents verified with the LANDED candidate's CLI, captured before accept:
  must(route.drive.dependentsVerifiedBeforeAccept === true && route.statusAfter && route.digestAfter && route.timelineAfter, 'the landed CLI verified the affected dependents before acceptance');
  must(route.statusAfter.segments.records === route.seeded.seedRecords.length, `the store records survived (${route.statusAfter.segments.records}/${route.seeded.seedRecords.length})`);
  must(route.digestAfter.traces_total === 2, `the digest dependents still summarize both traces (got ${route.digestAfter.traces_total})`);
  must(route.pendingAfter.includes('jB43UpdRunning'), 'the task-state dependent (running job) still folds after the update');
  must(route.settingsAfterBytes === route.seeded.settingsBytes, 'user settings preserved byte-identical on the integrated result');
  must(route.memoryAfter.includes('b43 lane7 user memory anchor preserved across update'), 'user memory preserved on the integrated result');
  must(route.skillsAfter.length > 0, 'Skills inventory preserved on the integrated result');
  const evidence = writeEvidence('V5-11:278', { drive: 'updateRouteDrive', predecessor: route.predecessor, landed: route.newVersion, updateMs: route.updateMs, ledgerStatus: row.status, preserved: { settings: true, memory: true, skills: route.skillsAfter.length, records: route.statusAfter.segments.records, taskState: route.pendingAfter }, registry: route.registry });
  const reread = readEvidence('V5-11:278');
  must(reread.item === 'V5-11:278' && reread.textSha16 === '854aed92247c4841' && reread.landed === route.newVersion && reread.publishedVersion, 'evidence artifact validates back');
});

// V5-11:279 — discriminating conditions that FAIL if ownership inventory and preservation were only
// partially implemented: wrong-owner staged journals refuse to load, a registry-held version without
// intent refuses republish, adoption keeps the ORIGINAL intent timestamp, and the guard refuses with
// real exit codes — each tooth is a condition that would pass silently if the machinery were partial.
it(rowTitle('V5-11:279', SENTENCES['V5-11:279'], 'driven: ownership refusals (foreign ledger, no-intent conflict) + preservation (original intent kept) + guard refusal teeth'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:279', SENTENCES['V5-11:279']);
  expectRowIdentity('V5-11:279', rowTitle('V5-11:279', SENTENCES['V5-11:279']), 'V5-11:279');
  expectGapTie('V5-11:279', 'V5-11:279');
  const staged = await stagedAckDrive();
  const guard = await guardProvenanceDrive();
  // Ownership discriminator 1: a journal belonging to another version refuses to load.
  must(staged.ownership.refused === true && staged.ownership.message.includes('0.0.3'), `wrong-owner journal refused (got ${staged.ownership.message})`);
  // Ownership discriminator 2: a version already on the registry without a ledger intent refuses.
  must(staged.conflict.ok === false && staged.conflict.stage === 'publish-next' && staged.conflict.reason.includes('refusing to publish over it'), 'no-intent republish refused');
  // Preservation discriminator: adoption keeps the ORIGINAL controller intent (not a fresh stamp).
  must(staged.adoption.ok === true && staged.adoption.originalIntentAt && staged.adoption.publishCallsDelta === 0, `interrupted intent adopted with original timestamp preserved (delta ${staged.adoption.publishCallsDelta})`);
  must(staged.rollback.latestTagUntouched === true, 'the verify-gate rollback leaves the latest channel untouched');
  // Guard refusal teeth through the real CLI (exit codes + verbatim markers).
  must(guard.usageStatus === 2 && guard.refusalStatus === 1 && guard.refusalText.includes('REFUSED'), `guard CLI refusal teeth live (usage ${guard.usageStatus}, refusal ${guard.refusalStatus})`);
  must(guard.cli.refusalStatus === 1 && guard.cli.refusalText.includes('REFUSED'), 'guard --check-remote refuses the unpublished candidate');
  const evidence = writeEvidence('V5-11:279', { drive: 'stagedAckDrive+guardProvenanceDrive', ownership: staged.ownership, conflict: { ok: staged.conflict.ok, stage: staged.conflict.stage }, adoption: staged.adoption, rollbackTagUntouched: staged.rollback.latestTagUntouched, guardCli: guard.cli, usageStatus: guard.usageStatus });
  const reread = readEvidence('V5-11:279');
  must(reread.item === 'V5-11:279' && reread.ownership?.refused === true && reread.guardCli?.refusalStatus === 1, 'evidence artifact validates back');
});

// V5-11:280 — intended vs observed operation counts / side effects where duplication is the risk:
// the real route reports EXACTLY ONE transition and its resume reports zero; the staged run performs
// EXACTLY ONE publish and ONE dist-tag promotion; adoption and recovery perform ZERO new publishes.
it(rowTitle('V5-11:280', SENTENCES['V5-11:280'], 'driven: intended-vs-observed counts (1 route transition, resume 0, publishCalls 1, adoption delta 0)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:280', SENTENCES['V5-11:280']);
  expectRowIdentity('V5-11:280', rowTitle('V5-11:280', SENTENCES['V5-11:280']), 'V5-11:280');
  expectGapTie('V5-11:280', 'V5-11:280');
  const route = await updateRouteDrive();
  const staged = await stagedAckDrive();
  const intendedTransitions = 1;
  const observedTransitions = [...route.output.matchAll(/Updated: (\S+) -> (\S+)/g)].length;
  must(observedTransitions === intendedTransitions, `the route observed exactly ${intendedTransitions} transition (got ${observedTransitions})`);
  must(!route.resumeOutput.includes('Updated:'), `the resume path observed zero additional transitions (output: ${route.resumeOutput.slice(-120)})`);
  must(staged.stubCalls.publish === 1, `the staged run performed exactly one publish side effect (got ${staged.stubCalls.publish})`);
  must(staged.stubCalls.distTag === 1, `the staged run performed exactly one latest promotion (got ${staged.stubCalls.distTag})`);
  must(staged.rerun.publishCallsDelta === 0 && staged.recovery.publishCallsDelta === 0 && staged.adoption.publishCallsDelta === 0, `no duplicated publish side effects (rerun ${staged.rerun.publishCallsDelta}, recovery ${staged.recovery.publishCallsDelta}, adoption ${staged.adoption.publishCallsDelta})`);
  const evidence = writeEvidence('V5-11:280', { drive: 'updateRouteDrive+stagedAckDrive', routeTransitions: observedTransitions, resumeTransitions: 0, routeFrom: route.predecessor, routeTo: route.newVersion, staged: { publishCalls: staged.stubCalls.publish, distTagCalls: staged.stubCalls.distTag, rerunDelta: staged.rerun.publishCallsDelta, recoveryDelta: staged.recovery.publishCallsDelta, adoptionDelta: staged.adoption.publishCallsDelta } });
  const reread = readEvidence('V5-11:280');
  must(reread.item === 'V5-11:280' && reread.routeTransitions === 1 && reread.staged?.publishCalls === 1, 'evidence artifact validates back');
});

// V5-11:288 — capture the ACTUAL error, wait, or recovery status when journal and interruption
// recovery is exercised: a corrupt journal surfaces its real parse error verbatim, an interrupted
// intent is captured as adopted, and the healed journal recovers to usable — statuses captured from
// the real run, not synthesized.
it(rowTitle('V5-11:288', SENTENCES['V5-11:288'], 'driven: corrupt-ledger actual error captured + interrupted intent adopted + heal to usable'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:288', SENTENCES['V5-11:288']);
  expectRowIdentity('V5-11:288', rowTitle('V5-11:288', SENTENCES['V5-11:288']), 'V5-11:288');
  expectGapTie('V5-11:288', 'V5-11:288');
  const staged = await stagedAckDrive();
  must(staged.corrupt && staged.corrupt.name && staged.corrupt.message, `the corrupt journal's actual error is captured (got ${JSON.stringify(staged.corrupt)})`);
  must(/Unexpected|JSON|token/i.test(`${staged.corrupt.name} ${staged.corrupt.message}`), 'the captured error is the real parse failure, not a synthetic pass');
  must(staged.adoption.ok === true, 'the interrupted-intent recovery status is captured as adopted');
  must(staged.recovery.ok === true && staged.recovery.state === 'usable', `the recovered journal reaches usable (got ${staged.recovery.state})`);
  must(staged.recovery.publishCallsDelta === 0, 'the recovery rechecks the healed journal without new publishes');
  const evidence = writeEvidence('V5-11:288', { drive: 'stagedAckDrive', corruptError: staged.corrupt, recovery: staged.recovery, adoption: { ok: staged.adoption.ok, originalIntentAt: staged.adoption.originalIntentAt }, summaryState: staged.summary.state });
  const reread = readEvidence('V5-11:288');
  must(reread.item === 'V5-11:288' && reread.corruptError?.name && reread.recovery?.state === 'usable', 'evidence artifact validates back');
});

// V5-11:289 — recheck accepted proof after a corrective change instead of reusing a result the
// change invalidated: the verify-gate rollback invalidates the run, the corrective fix (healed
// receipts) re-runs the WHOLE decision matrix fresh, publish calls stay constant, and the guard
// reconcile replays byte-identical against unchanged remote evidence.
it(rowTitle('V5-11:289', SENTENCES['V5-11:289'], 'driven: rollback -> corrective heal re-run (publishCalls unchanged) + guard replay byte-identical'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:289', SENTENCES['V5-11:289']);
  expectRowIdentity('V5-11:289', rowTitle('V5-11:289', SENTENCES['V5-11:289']), 'V5-11:289');
  expectGapTie('V5-11:289', 'V5-11:289');
  const staged = await stagedAckDrive();
  const guard = await guardProvenanceDrive();
  must(staged.rollback.ok === false && staged.rollback.stage === 'verify-next', 'the invalidated (failing-verify) result is not reused: the run stops at verify-next');
  must(staged.rollback.ledger?.steps?.['verify-next']?.failed, 'the invalidated stage is recorded with its reason in the journal');
  must(staged.recovery.ok === true && staged.recovery.publishCallsDelta === 0, `after the corrective heal the full proof re-ran fresh (publishCalls delta ${staged.recovery.publishCallsDelta})`);
  must(staged.rerun.publishCallsDelta === 0, 'the completed re-run performs zero new publishes');
  must(JSON.stringify(guard.provenance) === JSON.stringify(guard.replay), 'the accepted guard proof replays byte-identical after the recheck');
  must(guard.provenance.ok === true, 'the replayed proof still passes');
  const evidence = writeEvidence('V5-11:289', { drive: 'stagedAckDrive+guardProvenanceDrive', rollback: { stage: staged.rollback.stage, failedRecorded: Boolean(staged.rollback.ledger?.steps?.['verify-next']?.failed), latestUntouched: staged.rollback.latestTagUntouched }, correctiveRerun: staged.recovery, replayIdentical: true, provenanceTag: guard.provenance.tag });
  const reread = readEvidence('V5-11:289');
  must(reread.item === 'V5-11:289' && reread.rollback?.stage === 'verify-next' && reread.correctiveRerun?.ok === true, 'evidence artifact validates back');
});

// V5-11:290 — the ORDINARY INSTALLED PATH for journal and interruption recovery: the published
// package is really installed (`npm i -g` into a temp prefix), the recovery surfaces run through the
// installed bin with a temp project cwd — no repo source tree involved — and the packaging artifacts
// (bin shim, package.json identity) are what the recovery actually exercised.
it(rowTitle('V5-11:290', SENTENCES['V5-11:290'], 'driven: ordinary installed path (npm i -g temp prefix bin) + journal recovery + resume, no repo src'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:290', SENTENCES['V5-11:290']);
  expectRowIdentity('V5-11:290', rowTitle('V5-11:290', SENTENCES['V5-11:290']), 'V5-11:290');
  expectGapTie('V5-11:290', 'V5-11:290');
  const inst = await exactInstallDrive();
  const route = await updateRouteDrive();
  const staged = await stagedAckDrive();
  must(inst.binPath.startsWith(inst.prefix), `the ordinary installed path is the npm-global bin under the temp prefix (got ${inst.binPath})`);
  must(inst.installedPkg.version === inst.registry.version, `the installed copy really is the published ${inst.registry.version}`);
  must(inst.pkgRoot.includes('node_modules/@ngockhoale/ukit'), 'the installed packaging root is the real node_modules layout');
  must(route.binPath.startsWith(route.prefix) && route.project.startsWith(route.tracker.root), 'the journal recovery route ran through the installed bin with a temp project cwd');
  must(route.resumeOutput.includes('(already the latest)'), 'the installed route recovery (resume) reached its passing outcome');
  must(staged.recovery.state === 'usable' && staged.recovery.publishCallsDelta === 0, 'the journal recovery reached usable with zero new publishes');
  const evidence = writeEvidence('V5-11:290', { drive: 'exactInstallDrive+updateRouteDrive+stagedAckDrive', installedBin: inst.binPath, installedVersion: inst.installedPkg.version, publishedVersion: inst.registry.version, pkgRoot: inst.pkgRoot, routeResume: route.resumeOutput.trim().slice(-160), recoveryState: staged.recovery.state });
  const reread = readEvidence('V5-11:290');
  must(reread.item === 'V5-11:290' && reread.installedVersion && reread.recoveryState === 'usable', 'evidence artifact validates back');
});

// V5-11:291 — reevaluate normal update under a MATERIAL INPUT CHANGE before final integration:
// route 1 lands, a REAL npm downgrade regresses the managed asset, route 2 reevaluates and re-lands
// — no double-apply (exactly one transition per route) and no corrupted state (all preserved classes
// byte-identical across all three checkpoints).
it(rowTitle('V5-11:291', SENTENCES['V5-11:291'], 'driven: route -> real npm downgrade (material change) -> route again, byte-identical checkpoints, no double-apply'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:291', SENTENCES['V5-11:291']);
  expectRowIdentity('V5-11:291', rowTitle('V5-11:291', SENTENCES['V5-11:291']), 'V5-11:291');
  expectGapTie('V5-11:291', 'V5-11:291');
  const reeval = await reevaluateDrive();
  must(reeval.materialInputChange.changed === true && reeval.materialInputChange.from !== reeval.materialInputChange.to, `the material input really changed (${reeval.materialInputChange.mechanism}: ${reeval.materialInputChange.from} -> ${reeval.materialInputChange.to})`);
  must(reeval.routes.length === 2 && reeval.routes[0].exitCode === 0 && reeval.routes[1].exitCode === 0, 'both reevaluated routes completed');
  must(reeval.routes[0].from === reeval.predecessor && reeval.routes[0].to === reeval.landed1, 'route 1 applied exactly one transition');
  must(reeval.routes[1].from === reeval.predecessor && reeval.routes[1].to === reeval.landed2, 'route 2 reevaluated from the regressed input and applied exactly one transition');
  must(reeval.landed2 !== reeval.predecessor && semverAtLeast(reeval.landed2, reeval.landed1), `route 2 re-landed at or ahead of route 1 (${reeval.landed1} -> ${reeval.landed2})`);
  must(reeval.checkpoints.length === 3 && JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[1]) && JSON.stringify(reeval.checkpoints[0]) === JSON.stringify(reeval.checkpoints[2]), 'state not corrupted: settings/Skills/memory/task-state/records byte-identical across all 3 checkpoints');
  must(reeval.preserved.taskState === true, 'the task-state dependent (fold job receipt) survived every reevaluation');
  must(reeval.hostHomeUntouched === true, 'the real host home is untouched throughout');
  const evidence = writeEvidence('V5-11:291', { drive: 'reevaluateDrive', predecessor: reeval.predecessor, landed1: reeval.landed1, landed2: reeval.landed2, materialInputChange: reeval.materialInputChange, routes: reeval.routes, checkpointsIdentical: true, preserved: reeval.preserved, updateMs: reeval.routes.map((r) => r.updateMs) });
  const reread = readEvidence('V5-11:291');
  must(reread.item === 'V5-11:291' && reread.landed1 && reread.landed2 && reread.materialInputChange?.changed === true, 'evidence artifact validates back');
});

// V5-11:292 — a claimed journal effect stays OPEN until the actual authoritative result can be
// observed: the empty ledger honestly reports not-started (open), and only the real completed run
// makes the effect observable (usable state + receipts).
it(rowTitle('V5-11:292', SENTENCES['V5-11:292'], 'driven: empty ledger reported open (not-started) -> authoritative completed run observed usable'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:292', SENTENCES['V5-11:292']);
  expectRowIdentity('V5-11:292', rowTitle('V5-11:292', SENTENCES['V5-11:292']), 'V5-11:292');
  expectGapTie('V5-11:292', 'V5-11:292');
  const staged = await stagedAckDrive();
  must(staged.emptySummary.state === 'not-started', `before any run the ledger effect is open: ${staged.emptySummary.state}`);
  must(staged.run.ok === true, 'the authoritative run completed');
  must(staged.summary.state === 'usable', `after the real run the effect is observed: ${staged.summary.state}`);
  must(staged.ledger.steps && Object.keys(staged.ledger.steps).length >= 4, 'the observed result carries its real receipts');
  const evidence = writeEvidence('V5-11:292', { drive: 'stagedAckDrive', openStateBefore: staged.emptySummary.state, observedStateAfter: staged.summary.state, stagesWithReceipts: Object.keys(staged.ledger.steps), registry: staged.run.summary ?? null });
  const reread = readEvidence('V5-11:292');
  must(reread.item === 'V5-11:292' && reread.openStateBefore === 'not-started' && reread.observedStateAfter === 'usable', 'evidence artifact validates back');
});

// V5-11:293 — the user-facing result / supported diagnostic of checkpoints, idempotence, rollback is
// usable in the normal workflow: the Vietnamese release report renders from the real summary, the
// guard CLI PASS names the provenance verbatim, and the installed CLI's own diagnostics respond.
it(rowTitle('V5-11:293', SENTENCES['V5-11:293'], 'driven: user-facing release report (vi) + guard CLI PASS + installed CLI diagnostics usable'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:293', SENTENCES['V5-11:293']);
  expectRowIdentity('V5-11:293', rowTitle('V5-11:293', SENTENCES['V5-11:293']), 'V5-11:293');
  expectGapTie('V5-11:293', 'V5-11:293');
  const staged = await stagedAckDrive();
  const guard = await guardProvenanceDrive();
  const inst = await exactInstallDrive();
  must(staged.reportVi.includes(POOL_STAMP), `the user-facing report names the candidate (${POOL_STAMP})`);
  must(staged.reportVi.includes('đã phát hành và xác minh dùng được từ latest'), 'the user-facing report renders the usable-consumer result line');
  must(guard.cli.passStatus === 0 && guard.cli.passText.includes(`PASS: remote provenance for v${guard.registry.version}`), 'the guard diagnostic PASS line is usable');
  must(guard.cli.refusalText.includes('REFUSED'), 'the guard diagnostic refusal line is usable');
  must(inst.installedPkg.version === inst.registry.version, `the installed CLI is the published ${inst.registry.version}`);
  const evidence = writeEvidence('V5-11:293', { drive: 'stagedAckDrive+guardProvenanceDrive+exactInstallDrive', reportVi: staged.reportVi, guardPass: guard.cli.passText.trim(), guardRefusalStatus: guard.cli.refusalStatus, installedVersion: inst.installedPkg.version });
  const reread = readEvidence('V5-11:293');
  must(reread.item === 'V5-11:293' && reread.reportVi?.includes(POOL_STAMP) && reread.guardPass?.includes('PASS'), 'evidence artifact validates back');
});

// V5-11:294 — checkpoints, idempotence, rollback exercised through a SUPPORTED RUNTIME BOUNDARY with
// the intended fixture and policy: the shipped staged-release core is the boundary; the fixture is
// the injected npm stub + journal file; the policy is the four-stage receipt protocol (intent before
// mutation, receipt after) — rollback, re-run idempotence, and receipts all observed at that boundary.
it(rowTitle('V5-11:294', SENTENCES['V5-11:294'], 'driven: shipped staged-release boundary, 4-stage receipt policy, rollback + re-run idempotence'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:294', SENTENCES['V5-11:294']);
  expectRowIdentity('V5-11:294', rowTitle('V5-11:294', SENTENCES['V5-11:294']), 'V5-11:294');
  expectGapTie('V5-11:294', 'V5-11:294');
  const staged = await stagedAckDrive();
  must(Array.isArray(staged.stages) && staged.stages.join(',') === 'publish-next,verify-next,promote-latest,verify-latest', `the supported boundary enforces the intended stage policy (got ${staged.stages?.join(',')})`);
  must(staged.summary.state === 'usable', 'the boundary reached the usable terminal state');
  must(staged.rollback.ok === false && staged.rollback.stage === 'verify-next', 'the boundary rollback policy fired at verify-next');
  must(staged.rollback.latestTagUntouched === true, 'the rollback left the channel policy intact');
  must(staged.rerun.ok === true && staged.rerun.publishCallsDelta === 0, `the boundary is idempotent on re-run (publish delta ${staged.rerun.publishCallsDelta})`);
  must(staged.ledger.steps['publish-next']?.receipt && staged.ledger.steps['verify-next']?.receipt && staged.ledger.steps['promote-latest']?.receipt && staged.ledger.steps['verify-latest']?.receipt, 'every stage carries its receipt at the boundary');
  const evidence = writeEvidence('V5-11:294', { drive: 'stagedAckDrive', stages: staged.stages, terminalState: staged.summary.state, rollbackStage: staged.rollback.stage, rerunDelta: staged.rerun.publishCallsDelta, receipts: Object.keys(staged.ledger.steps), publishCalls: staged.stubCalls.publish });
  const reread = readEvidence('V5-11:294');
  must(reread.item === 'V5-11:294' && reread.stages?.length === 4 && reread.terminalState === 'usable', 'evidence artifact validates back');
});
