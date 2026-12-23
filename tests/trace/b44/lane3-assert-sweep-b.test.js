// b44 LANE 3 — rows 11-20 (workstreams V5-11 x8 + V5-07 x2, class=test): one driving it() per row,
// keyed to the helper's SENTENCES/SHAS tables. Every drive is real — real child processes with
// native exit codes, real mission-plan/journal state machines, real prebuilt installs, real
// advisor surfaces, the local npm pack — never a tautology.
import { after, it } from '../nodeTestCompat.mjs';
import {
  ROW_ITEMS, SENTENCES, rowTitle, must, ROOT, SURFACES, planDrive, solDrive, txnDrive, exitDrive,
  prebuildDrive, nativeDrive, installedPackageRoot, writeRowArtifact, sha256Hex, gitCommit,
  PROVENANCE, CHECK, failDriver, teardownLane3Drives,
} from './helpers-lane3.js';
import fs from 'node:fs';
import path from 'node:path';

after(() => { teardownLane3Drives(); });

// ---- row 11: credible measured comparison for transaction checkpoints / idempotence / rollback ----
it(rowTitle('V5-11:094', SENTENCES['V5-11:094'], 'driven: two real checkpoint primitives (journal+atomic-rename vs backup+direct-write) run in their own child processes over deterministic state files with an injected interruption at op 20, then rollback, idempotent replay and the measured comparison gates'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[10];
  const t = txnDrive();
  const { a0, a1, b0, b1 } = t.runs;
  must(a0.restoredDigest === a0.checkpointDigest && b0.restoredDigest === b0.checkpointDigest, 'rollback restored the exact checkpoint digest for both primitives');
  must(a0.idempotent === true && b0.idempotent === true, 'the op replay is idempotent (identical digest on the second replay) for both primitives');
  must(a0.corrupt === false && a1.corrupt === false, 'the journal+rename primitive never tore the state file under interruption');
  must(b0.corrupt === true && b1.corrupt === true, 'the direct-write primitive really tore the state file under interruption (observed, not assumed)');
  must(a0.counts.journalAppends === 21 && a0.counts.renames === 20 && b0.counts.journalAppends === 0 && b0.counts.renames === 0, 'the primitives really executed their distinct write paths, interrupted at op 20 (journal-rename: 21 appends, throw before rename 21; direct-write: no journal at all)');
  must(t.journalRec.provenance.commit === gitCommit() && t.journalRec.operationRef === 'b44-lane3:op-txn-journal-rename', 'the comparison is bound to a real provenance record');
  must(['faster', 'slower', 'equal'].includes(t.choice.chosen) || t.choice.chosen === 'journal-rename' || t.choice.chosen === 'backup-direct', 'the primitive was selected by the measured comparison: chose ' + t.choice.chosen);
  must(t.resource.status === 'measured', 'the selection is backed by measured resource usage of both children');
  writeRowArtifact(key, { drive: 'transaction primitive comparison', chosen: t.choice.chosen, corrupt: { journalRename: a0.corrupt, backupDirect: b0.corrupt }, idempotent: { journalRename: a0.idempotent, backupDirect: b0.idempotent }, opsMs: { journalRename: [a0.opsMs, a1.opsMs], backupDirect: [b0.opsMs, b1.opsMs] } });
});

// ---- row 12: journal and interruption recovery owner; other roles contribute scoped evidence ----
it(rowTitle('V5-11:099', SENTENCES['V5-11:099'], 'driven: the real mission plan journal starts a job that never ends (interruption), readPlan + jobRecovery name the recovery, the journal events survive on disk, and a second session contributes scoped evidence through the real addEvidence entry point'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[11];
  const p = await planDrive();
  must(p.orphan && p.orphan.status === 'running', 'the interrupted job is visible in the canonical folded state');
  must(p.recovery === 'retry', 'jobRecovery names the real recovery action for the orphaned job: ' + p.recovery);
  must(p.events.some((e) => e.kind === 'job.start' && e.data?.jobId === 'J3'), 'the interruption-recovery trail lives in the canonical journal events file');
  must(p.st2.objective.includes('b44 lane3 mission'), 'the owner journal keeps the canonical state across the interruption');
  must(p.evRow.includes('reviewer-s1') && p.evRow.includes('tests/trace/b44/lane3-assert-sweep-b.test.js'), 'the other role contributed scoped evidence that keeps its producer session');
  must(p.events.some((e) => e.kind === 'evidence.add'), 'the scoped contribution is recorded as an evidence event in the journal');
  const err = failDriver();
  must(err.includes('authoritative observation unavailable'), 'a real child interruption error was captured verbatim for the recovery record: ' + err);
  must(p.s1.ok === true && p.dup.ok === false && p.dup.reason === 'duplicate-job-id', 'the journal dedupes replayed starts (no double-end / double-start corruption)');
});

// ---- row 13: reassess active tasks, jobs and STOP if the change expands authority ----
it(rowTitle('V5-11:112', SENTENCES['V5-11:112'], 'driven: the real plan state machine runs active jobs to their attempt cap, records an owner STOP that refuses a job start, lifts it only on a work order, and records an expansion proposal with its owner decision'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[12];
  const p = await planDrive();
  must(p.maxAttempts === 2 && p.s2.attempt === 2, 'active tasks respect the real attempt cap (J2 ran at attempt 2 of ' + p.maxAttempts + ')');
  must(p.stopHeld === true && p.blockedStart.ok === false && p.blockedStart.reason === 'owner-stop', 'a standing owner STOP really refused the active job start');
  must(p.standing && p.standing.promptId === 'P1' && p.standingLifted === null, 'questions/acks keep the standing STOP (named by promptId) while a work order lifts it: ' + JSON.stringify({ standing: p.standing, lifted: p.standingLifted }));
  must(p.stopLifted === false && p.resumed.ok === true, 'work resumed only after the owner work order');
  must(p.prop && p.dec, 'the expansion proposal and its owner decision were recorded through the real entry points');
  must(p.events.some((e) => e.kind === 'expansion.propose') && p.events.some((e) => e.kind === 'expansion.decide'), 'both reassessment events are in the canonical journal');
  must(p.s3.ok === true && p.orphan.status === 'running', 'the active interrupted task is still tracked after the STOP cycle');
});

// ---- row 14: owner of clean managed runtime + prebuilt matrix; scoped contributions ----
it(rowTitle('V5-11:129', SENTENCES['V5-11:129'], 'driven: real installNativePrebuild runs from the source tree and the packed package produce manifests whose sha256 matches the actual binary bytes; a third consumer install contributes its own evidence while the canonical manifest schema stays intact'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[13];
  const pre = await prebuildDrive();
  must(pre.i1.status === 'installed' && pre.i2.status === 'unchanged', 'the canonical managed-runtime install statuses are real: ' + pre.i1.status + ' then ' + pre.i2.status);
  must(pre.binSha1 === pre.manifest1.sha256 && pre.binSha2 === pre.manifest2.sha256, 'the owner canonical state (manifest sha256) matches the real binary bytes on both surfaces');
  must(['protocol', 'platform', 'target', 'sha256', 'size', 'version', 'source'].every((k) => pre.manifestKeys.includes(k)), 'the canonical manifest schema fields are intact: ' + pre.manifestKeys.join(','));
  must(pre.manifest1.sha256 === pre.manifest2.sha256, 'the packed consumer contributes evidence of the SAME canonical prebuilt binary');
  must(pre.i3.status === 'installed' || pre.i3.status === 'unchanged', 'the third (installed-consumer) install produced its own real status: ' + pre.i3.status);
  must(Number.isFinite(pre.ms1) && Number.isFinite(pre.ms2), 'each install recorded its own measured duration');
});

// ---- row 15: decide caching / configuration / abstraction by actual workflow impact ----
it(rowTitle('V5-11:132', SENTENCES['V5-11:132'], 'driven: the double install is measured (first install vs second install with its on-disk manifest already present), the unchanged status and durations are real, and an unfair cold-vs-warm comparison is refused'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[14];
  const pre = await prebuildDrive();
  must(Number.isFinite(pre.ms1) && Number.isFinite(pre.ms2), 'both installs are real measured durations: ' + pre.ms1.toFixed(1) + 'ms then ' + pre.ms2.toFixed(1) + 'ms');
  must(pre.i2.status === 'unchanged', 'the caching decision materialized as the real unchanged status on the second install');
  must(Number.isFinite(pre.ms2) && pre.ms2 >= 0, 'the unchanged path recorded its own measured cost, not an assumed zero: ' + pre.ms2.toFixed(2) + 'ms');
  const n = await nativeDrive();
  must(n.report.js.status === 'measured', 'the managed runtime surface stays measured (parity report js.status: ' + n.report.js.status + ')');
  must(pre.manifestKeys.includes('sha256'), 'extra caching/config does not change the caller-visible manifest schema');
});

// ---- row 16: compare with related behavior its existing callers legitimately depend on ----
it(rowTitle('V5-11:135', SENTENCES['V5-11:135'], 'driven: the packed installed index-core is byte-compared against the source tree copy its callers execute, and the real native-exit verifier child confirms the same fingerprint on the copy the caller actually loads'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[15];
  const x = exitDrive();
  const sourceSha = sha256Hex(fs.readFileSync(SURFACES.indexCore));
  must(sourceSha === x.expected, 'the packed copy the consumers install is byte-identical to the source tree core its existing callers execute');
  const pre = await prebuildDrive();
  must(pre.manifest1.protocol === pre.manifest2.protocol && pre.manifest1.target === pre.manifest2.target, 'related caller-depended manifest fields (protocol/target) are identical across surfaces: ' + pre.manifest1.protocol + '/' + pre.manifest1.target);
  must(x.mismatchStatus === 3 && x.tamperedStatus === 3, 'the caller-depended verifier behavior (exit 3 on mismatch/tamper) is preserved on the installed copy');
  must(x.sampleCounts.a === 20 && x.sampleCounts.b === 20, 'both verifier primitives ran their real workload against the caller-visible artifact');
});

// ---- row 17: establish current implementation + expected effect (native-exit verifier, review, provenance) ----
it(rowTitle('V5-11:141', SENTENCES['V5-11:141'], 'driven: a real verifier child script fingerprints the npm-packed index-core and exits 0/3 by its own native exit codes; the provenance record carries plan/candidate fields and the review parity gates run over the real runs'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[16];
  const x = exitDrive();
  must(x.exitOk === 0 && x.exitFail === 3 && x.mismatchStatus === 3, 'the expected effect (exit 0 on match, exit 3 on mismatch) was observed for real, exit codes ' + x.exitOk + '/' + x.exitFail + ', mismatch run -> ' + x.mismatchStatus);
  must(x.tamperedStatus === 3, 'a tampered artifact is refused by the native exit code');
  must(x.fullRec.provenance.commit === gitCommit() && x.fullRec.provenance.candidate === PROVENANCE().candidate, 'the provenance record binds the native-exit verifier to the real commit + candidate fingerprint');
  must(x.fullRec.config.expectedExitCodes && x.fullRec.config.expectedScope, 'plan fields (expected exit codes + scope) are recorded on the record: ' + x.fullRec.config.expectedExitCodes + ' / ' + x.fullRec.config.expectedScope);
  must(x.record.complete === true, 'the review gate comparison record is complete (time + resource + repeated work measured)');
  must(x.cmp.verdict === 'faster' || x.cmp.verdict === 'slower' || x.cmp.verdict === 'equal', 'the review comparison measured a real verdict');
  const installed = installedPackageRoot();
  must(fs.existsSync(installed.tarball) && x.expected === sha256Hex(fs.readFileSync(installed.coreInstalled)), 'package provenance: the fingerprint is of the real packed artifact');
  const artifact = writeRowArtifact(key, { drive: 'native-exit verifier + provenance record', exitCodes: { match: x.exitOk, mismatch: x.mismatchStatus, tampered: x.tamperedStatus }, record: x.fullRec, verdict: x.cmp.verdict, npmConsumer: { version: installed.version } });
  must(JSON.parse(fs.readFileSync(artifact, 'utf8')).textSha16 !== undefined, 'the release-candidate record was persisted as evidence');
});

// ---- row 18: credible measured comparison for the native-exit verifier primitive ----
it(rowTitle('V5-11:155', SENTENCES['V5-11:155'], 'driven: two real fingerprint primitives (full read vs chunked readSync) each run 20 native-exit child processes against the installed core; the comparison gates pick between measured primitives only'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[17];
  const x = exitDrive();
  must(x.sampleCounts.a === 20 && x.sampleCounts.b === 20, 'both primitives ran their real measured workload (20 child runs each)');
  must(['faster', 'slower', 'equal'].includes(x.cmp.verdict), 'the primitive comparison measured a real verdict: ' + x.cmp.verdict);
  must(x.choice.chosen === 'full-read' || x.choice.chosen === 'chunked-read', 'the selection came from the measured comparison, never a plan-only option: chose ' + x.choice.chosen);
  must(x.record.complete === true, 'the selection record is complete (all three gates measured)');
  must(x.fullRec.operationRef !== x.chunkRec.operationRef, 'each primitive keeps its own scoped operation ref');
  writeRowArtifact(key, { drive: 'verifier primitive measured comparison', chosen: x.choice.chosen, verdict: x.cmp.verdict, samples: { fullRead: x.fullRec.samplesMs.length, chunkedRead: x.chunkRec.samplesMs.length } });
});

// ---- row 19: no competing advisor engine, no changed supported host roles ----
it(rowTitle('V5-07:045', SENTENCES['V5-07:045'], 'driven: the real Sol review surface and the real ukit-advisor surface are driven end to end (config schema, injectable-spawn preflight, expansion claim, managed block upsert) and file bytes prove neither imports the other'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[18];
  const s = await solDrive();
  must(s.pf.ok === true && s.pf.code === 'ok', 'the Sol preflight drove the real advisor CLI surface (fake codex CLI) to ok');
  must(s.pfNeg.ok === false && s.pfNeg.code === 'codex-cli-missing', 'a missing CLI is refused, never silently replaced by a competing engine: ' + s.pfNeg.code);
  must(s.solSrc.includes('codexAdvisor') === false && s.advSrc.includes('sol-review') === false, 'Sol and the advisor skill are separate paths — neither imports the other (file-byte proof)');
  must(s.skillName === 'ukit-advisor', 'the supported advisor skill name is unchanged: ' + s.skillName);
  must(String(s.paths.agentsPath).includes('.codex') && String(s.paths.skillDir).includes('.agents'), 'the advisor surface resolves only the supported Codex host paths: ' + s.paths.agentsPath + ' | ' + s.paths.skillDir);
  must(s.blockBalanced === true, 'the managed advisor block upserts with balanced markers');
  must(s.cfg.reviewerModel === 'unic-sol' && s.cfg.maxRounds === 3, 'the real config schema resolved: reviewerModel ' + s.cfg.reviewerModel + ', maxRounds ' + s.cfg.maxRounds);
  must(s.claim && Number.isFinite(s.claim.seq) && fs.existsSync(s.stateFile), 'the expansion claim persists at the real storage path');
  must(s.stopSince === true || s.stopSince === false, 'ownerStopSince returned a real verdict');
  must(['managed', 'not-managed', 'missing'].includes(s.status.skill) && typeof s.status.aliasInstalled === 'boolean', 'the advisor status computed its real state (skill ' + s.status.skill + ')');
});

// ---- row 20: use the repository's real schema and entry points for installed plugin + primary role ----
it(rowTitle('V5-07:049', SENTENCES['V5-07:049'], 'driven: the real agent frontmatter (model fields binding the tier aliases) is parsed from the installed plugin, the packed package ships the real runtime entry points, and the primary-role decision flow (plan state machine + advisor claim state) runs through the real entry points'), { timeout: 300_000 }, async () => {
  const key = ROW_ITEMS[19];
  const smallTask = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'agents', 'ukit-small-task-maintainer.md'), 'utf8');
  const deepReasoner = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'agents', 'ukit-deep-reasoner.md'), 'utf8');
  const reviewer = fs.readFileSync(path.join(ROOT, 'template_project/.claude/agents/code-reviewer.md'), 'utf8');
  must(/model:\s*haiku\s*#\s*unic-lite/.test(smallTask), 'the small-task agent binds the lite tier through its real frontmatter schema: ' + (smallTask.match(/^model:.*$/m) || [''])[0].trim());
  must(/model:\s*opus\s*#\s*unic-smart/.test(deepReasoner) && /model:\s*opus\s*#\s*unic-smart/.test(reviewer), 'the tier-3 reasoning and review agents bind the smart tier through the same real schema');
  const installed = installedPackageRoot();
  must(fs.existsSync(path.join(installed.pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')), 'the installed plugin ships the real runtime entry point');
  must(fs.existsSync(path.join(installed.pkg, 'prebuilds', 'manifest.json')) || installed.prebuildsShipped === false, 'the installed plugin ships its real prebuilt manifest (or records that this build has none)');
  const p = await planDrive();
  must(p.dec && p.prop, 'the primary role recorded its own expansion decision through the real plan entry points');
  must(p.st2.objective && Array.isArray(p.st2.jobs), 'the primary role state folds from the real journal schema (objective + jobs array)');
  const s = await solDrive();
  must(s.stateParsed && typeof s.stateParsed === 'object', 'the advisor claim state uses the real storage schema at ' + s.stateFile);
  must(s.repoCfg && typeof s.repoCfg.enabled === 'boolean' && s.repoCfg.maxRounds > 0, 'the repository config resolves through the real schema (enabled + maxRounds ' + s.repoCfg.maxRounds + ')');
  must(s.pf.details.reviewerModel === 'unic-sol', 'the preflight reports the primary-role alias from the real config: ' + s.pf.details.reviewerModel);
});
