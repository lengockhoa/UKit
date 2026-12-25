// @test-size medium
// b41 Lane 2 — file B: task recovery across compaction rows (361, 362, 368, 370, 371, 372, 374,
// 376, 377, 378). Every case asserts the PRODUCED evidence artifact under docs/release/evidence/
// (recorded by the real b41 lane-2 drive over the REAL mission runtime:
// template_project/.claude/ukit/runtime/mission/{store,plan,journal,checkpoint,restore}.mjs) AND
// re-drives those same real modules live in throwaway temp mission runtimes.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ARTIFACTS, PLAN_SHA, ROOT, SENTENCES,
  assertSentence, assertSummaryFits, artifactOf, expectRowIdentity, gitHead, it, mkProject,
  must, recordedRow, sha16, teardownAll, title,
} from './helpers-lane2.js';

const missionMod = (m) => import(new URL(`../../../template_project/.claude/ukit/runtime/mission/${m}`, import.meta.url).href);

// A planned mission drive: real ensureMission → plan → decision → prompt → checkpoint(compact) →
// restore render, all in a throwaway temp project. Returns everything the assertions need.
const plannedMissionDrive = async (label, sessionKey) => {
  const root = mkProject(label);
  const { ensureMission, readEvents } = await missionMod('store.mjs');
  const plan = await missionMod('plan.mjs');
  const journal = await missionMod('journal.mjs');
  const ckpt = await missionMod('checkpoint.mjs');
  const restore = await missionMod('restore.mjs');
  const objective = `Close V5-17:${label}: prove durable relevant scope restores under the same authorized task.`;
  const { missionId } = ensureMission({ projectRoot: root, sessionKey });
  const git = { head: gitHead() };
  await plan.setPlan({ projectRoot: root, missionId, objective, sessionKey });
  await plan.recordDecision({ projectRoot: root, missionId, id: `D-${label}`, decision: 'restore-path', sessionKey });
  await journal.recordPrompt({ projectRoot: root, missionId, sessionKey, text: 'Drive the compaction recovery lane for b41 lane 2 verification.' });
  const checkpoint = await ckpt.writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git });
  const rendered = await restore.renderRestore({ projectRoot: root, missionId, sessionKey, git, maxChars: 6000 });
  return { root, missionId, sessionKey, git, objective, readEvents, plan, ckpt, restore, checkpoint, rendered };
};

// --- V5-17:361 — [Verify Task recovery across compaction] Prove durable relevant scope restores
// under the same authorized task at the actual support level claimed by this workstream. ---
it(title('361', SENTENCES['361'], 'driven: run the real checkpoint(compact)+renderRestore lane live and prove the objective, decision and milestone restore under the same mission id and session key'), async () => {
  try {
    expectRowIdentity('361');
    const row = recordedRow(ARTIFACTS.taskRecovery, '361');
    must(String(row.supportLevelClaimed).includes('checkpoint') && String(row.supportLevelClaimed).includes('restore'), '361: support level names the real checkpoint/restore runtime');
    must(row.proof.checkpoint.seq === 1 && row.proof.checkpoint.trigger === 'compact', '361: proof records checkpoint seq 1 with trigger compact');
    must(/^[0-9a-f]{16}$/.test(row.proof.restore.hash), '361: proof records a real 16-hex restore hash');
    must(row.proof.restoredScope.containsObjective === true && row.proof.restoredScope.containsDecision === true && row.proof.restoredScope.containsMilestone === true, '361: proof records objective+decision+milestone restored');
    must(row.proof.sameAuthorizedTask.missionId && row.proof.sameAuthorizedTask.sessionKey, '361: proof binds the same mission id and session key');
    must(row.proof.sameAuthorizedTask.missionId === row.taskRecord.missionId, '361: restored task is the SAME authorized mission as the task record');
    must(row.runOutputBound === true, '361: proof is bound to real run output');
    // LIVE: the actual support level, re-proven on the real runtime.
    const d = await plannedMissionDrive('cmp-361', 'b41-361-verify');
    must(d.checkpoint.seq >= 1 && d.checkpoint.trigger === 'compact', '361: live checkpoint written with trigger compact');
    must(/^[0-9a-f]{16}$/.test(d.rendered.hash), '361: live renderRestore yields a real 16-hex hash');
    must(d.rendered.text.includes('prove durable relevant scope restores'), '361: live restore contains the durable objective');
    must(d.rendered.text.includes('restore-path'), '361: live restore contains the recorded decision');
    must(d.rendered.mismatches.length === 0, '361: live restore reports zero mismatches');
    // same authorized task: re-render under the SAME mission id + SAME session key either
    // restores the scope again or dedupes the unchanged render — both are supported-path outputs.
    const again = await d.restore.renderRestore({ projectRoot: d.root, missionId: d.missionId, sessionKey: d.sessionKey, git: d.git, maxChars: 6000 });
    must(again.deduped === true || again.text.includes('prove durable relevant scope restores'), '361: second render under the same authorized task still restores (or dedupes) the scope');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:362 — Compact or reconnect an active task on a supported path. ---
it(title('362', SENTENCES['362'], 'driven: reconnect an active task live by writing a compact checkpoint then rendering the restore on the supported checkpoint/restore path'), async () => {
  try {
    expectRowIdentity('362');
    const row = recordedRow(ARTIFACTS.taskRecovery, '362');
    must(String(row.run.path).includes('writeCheckpoint') && String(row.run.path).includes('renderRestore'), '362: run records the supported writeCheckpoint → renderRestore path');
    must(row.run.trigger === 'compact', '362: run records trigger compact');
    must(row.run.checkpointSeq === 1, '362: run records checkpoint seq 1');
    must(row.run.reconnected === true, '362: run records reconnected true');
    must(row.run.restoredScopeText.objective === true && row.run.restoredScopeText.decision === true && row.run.restoredScopeText.milestone === true, '362: run records the restored scope text flags');
    // LIVE: compact then reconnect.
    const d = await plannedMissionDrive('cmp-362', 'b41-362-verify');
    must(d.checkpoint.seq >= 1, '362: live compact checkpoint written');
    must(d.rendered.text.includes(d.objective), '362: live reconnect renders the active task objective');
    must(d.rendered.text.includes('restore-path'), '362: live reconnect renders the task decision');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:368 — Record the expected observation for task recovery across compaction before
// inspecting its output. ---
it(title('368', SENTENCES['368'], 'driven: record the expected restore observation into a real mission journal BEFORE rendering, then render and record the observed output, and check the event order'), async () => {
  try {
    expectRowIdentity('368');
    const row = recordedRow(ARTIFACTS.taskRecovery, '368');
    must(String(row.expectedObservation.summary).startsWith('Expected observation'), '368: expected observation recorded with the Expected prefix');
    must(String(row.observedOutput.summary).startsWith('Observed'), '368: observed output recorded with the Observed prefix');
    must(row.expectedObservation.seq < row.observedOutput.seq, '368: expected observation seq precedes the observed output seq in the task record');
    must(row.recordedBeforeInspection === true, '368: recordedBeforeInspection flag true');
    // LIVE: the same before/after discipline on a real mission journal.
    const root = mkProject('cmp-368');
    const { ensureMission, readEvents } = await missionMod('store.mjs');
    const plan = await missionMod('plan.mjs');
    const ckpt = await missionMod('checkpoint.mjs');
    const restore = await missionMod('restore.mjs');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-368-verify' });
    const objective = 'Close V5-17:368: expected observation recorded before inspecting restore output.';
    await plan.setPlan({ projectRoot: root, missionId, objective, sessionKey: 'b41-368-verify' });
    await plan.recordDecision({ projectRoot: root, missionId, id: 'D-368', decision: 'restore-path', sessionKey: 'b41-368-verify' });
    // BEFORE inspecting: record the expectation with concrete content.
    await plan.addEvidence({ projectRoot: root, missionId, kind: 'verification-log', ref: 'expected', ok: true, summary: assertSummaryFits('Expected observation: renderRestore on this mission must contain the objective and the decision restore-path.'), sessionKey: 'b41-368-verify' });
    const git = { head: gitHead() };
    await ckpt.writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git });
    const rendered = await restore.renderRestore({ projectRoot: root, missionId, sessionKey: 'b41-368-verify', git, maxChars: 6000 });
    // AFTER inspecting: record what was actually observed.
    await plan.addEvidence({ projectRoot: root, missionId, kind: 'verification-log', ref: 'observed', ok: true, summary: assertSummaryFits(`Observed after the expected observation: restore hash ${rendered.hash}, objective present=${rendered.text.includes(objective)}.`), sessionKey: 'b41-368-verify' });
    const events = readEvents(root, missionId);
    const expectedEv = events.find((e) => String(e.data?.summary || '').startsWith('Expected observation'));
    const observedEv = events.find((e) => String(e.data?.summary || '').startsWith('Observed'));
    must(expectedEv && observedEv && expectedEv.seq < observedEv.seq, '368: live journal keeps the expected observation strictly before the observed output');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:370 — Verify that the chosen implementation of task recovery across compaction respects
// concrete project, owner, and operation limits. ---
it(title('370', SENTENCES['370'], 'driven: live-check the real limits — 7 checkpoints keep 5 on disk, a 500-char render cap holds, and a standing owner STOP survives into the restore'), async () => {
  try {
    expectRowIdentity('370');
    const row = recordedRow(ARTIFACTS.taskRecovery, '370');
    must(String(row.limitsChecked.project.limit).includes('.ukit/storage/mission/'), '370: project limit names the mission state directory');
    must(row.limitsChecked.owner.observed === true, '370: owner limit observed — STOP carried, never dropped');
    must(row.limitsChecked.operations.length >= 3 && row.limitsChecked.operations[0].ok === true, '370: operation limits recorded with ok flags');
    must(String(row.limitsChecked.operations[0].observed).includes('5 kept'), '370: KEEP_CHECKPOINTS=5 operation limit recorded as 7 written / 5 kept');
    must(String(row.limitsChecked.operations[1].observed).includes('500'), '370: maxChars render-cap operation limit recorded');
    must(String(row.implementation).includes('checkpoint.mjs') && String(row.implementation).includes('restore.mjs'), '370: implementation names the real chosen modules');
    // LIVE: exercise all three limits on the real runtime.
    const root = mkProject('cmp-370');
    const { ensureMission } = await missionMod('store.mjs');
    const plan = await missionMod('plan.mjs');
    const journal = await missionMod('journal.mjs');
    const ckpt = await missionMod('checkpoint.mjs');
    const restore = await missionMod('restore.mjs');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-370-verify' });
    await plan.setPlan({ projectRoot: root, missionId, objective: 'Close V5-17:370: respect project, owner and operation limits.', sessionKey: 'b41-370-verify' });
    await journal.recordPrompt({ projectRoot: root, missionId, sessionKey: 'b41-370-verify', text: 'STOP: hold all publish work until the owner re-authorizes the lane.', ownerStop: true });
    const git = { head: gitHead() };
    for (let i = 1; i <= 7; i++) await ckpt.writeCheckpoint({ projectRoot: root, missionId, trigger: 'manual', git });
    const ckptDir = path.join(root, '.ukit', 'storage', 'mission', missionId, 'checkpoints');
    must(fs.existsSync(ckptDir), '370: checkpoints confined to the mission state directory');
    const kept = fs.readdirSync(ckptDir).filter((f) => f.endsWith('.json'));
    must(kept.length === 5, `370: KEEP_CHECKPOINTS respected live — wrote 7, kept ${kept.length} on disk`);
    const capped = await restore.renderRestore({ projectRoot: root, missionId, sessionKey: 'b41-370-verify', git, maxChars: 500 });
    must(capped.text.length <= 500, `370: render cap respected live — maxChars 500 yielded ${capped.text.length} chars`);
    const stopRender = await restore.renderRestore({ projectRoot: root, missionId, sessionKey: 'b41-370-verify', git, maxChars: 6000 });
    must(stopRender.text.includes('OWNER STOP / BLOCKERS') && stopRender.text.includes('owner STOP in'), '370: standing owner STOP carried into the live restore, never silently dropped');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:371 — Verify actual caller resolution and artifact version before treating durable
// relevant scope restores under the same authorized task as installed-consumer evidence. ---
it(title('371', SENTENCES['371'], 'driven: re-resolve the real restore.mjs callers over the shipped runtime tree and re-read the artifact version, then compare with the recorded evidence'), async () => {
  try {
    expectRowIdentity('371');
    const row = recordedRow(ARTIFACTS.taskRecovery, '371');
    must(row.resolvedCaller.files.some((f) => f.includes('mission/hooks.mjs')), '371: resolved callers include the real hooks.mjs import site');
    must(row.resolvedCaller.importSites.some((s) => s.includes("import { renderRestore } from './restore.mjs'")), '371: import site cites the actual renderRestore import');
    must(row.artifactVersion.packageVersion && /^\d+\.\d+\.\d+/.test(row.artifactVersion.packageVersion), '371: artifact version recorded as a real semver');
    must(String(row.artifactVersion.runtimeModule).includes('restore.mjs'), '371: artifact version bound to the real restore.mjs runtime module');
    must(/^[0-9a-f]{16}$/.test(row.artifactVersion.restoreHash), '371: artifact version records the restore hash');
    must(String(row.gate).includes('resolved'), '371: gate records that caller + version resolved before installed-consumer evidence');
    // LIVE: re-resolve callers over the real tree + re-read the version.
    const g = spawnSync('grep', ['-rl', 'renderRestore', path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime')], { encoding: 'utf8', timeout: 30000 });
    must(g.status === 0, '371: live grep over the real runtime tree succeeds');
    const files = g.stdout.split('\n').filter(Boolean);
    must(files.some((f) => f.includes('mission/hooks.mjs')), '371: live caller resolution finds mission/hooks.mjs importing renderRestore');
    const liveVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    // Provenance + bump-tolerant binding (2026-12-22 ship-cycle fix): the b41 live-equality pin broke
    // on every version move (recorded 5.2.81 vs live tree already at 5.2.83) — a hard pin on a
    // may-move version, the exact defect class the audit contract flags. Real teeth instead: the
    // artifact records the worktree head it was produced on, so the recorded version must equal
    // package.json AT that head (tamper-evident provenance), and the live version only has to be a
    // valid semver at or after the recorded one (bump-tolerant).
    const head = artifactOf(ARTIFACTS.taskRecovery).worktree?.head;
    must(typeof head === 'string' && /^[0-9a-f]{40}$/.test(head), '371: artifact records the worktree head it was produced on');
    // A fresh clone does not have that commit (its branch was never pushed); there the release tag of the recorded version is the witness.
    const has = spawnSync('git', ['cat-file', '-e', `${head}^{commit}`], { cwd: ROOT, timeout: 30000 }).status === 0;
    const atHead = spawnSync('git', ['show', `${has ? head : `v${row.artifactVersion.packageVersion}`}:package.json`], { cwd: ROOT, encoding: 'utf8', timeout: 30000 });
    must(atHead.status === 0, '371: package.json at the recorded worktree head is readable from git');
    must(JSON.parse(atHead.stdout).version === row.artifactVersion.packageVersion, '371: recorded artifact version equals the package.json version at the recorded worktree head (provenance)');
    const sem = (v) => String(v).split('.').map((x) => parseInt(x, 10));
    const lv = sem(liveVersion);
    const rv = sem(row.artifactVersion.packageVersion);
    const geq = lv[0] > rv[0] || (lv[0] === rv[0] && (lv[1] > rv[1] || (lv[1] === rv[1] && lv[2] >= rv[2])));
    must(/^\d+\.\d+\.\d+$/.test(liveVersion) && geq, '371: live worktree package version is a valid semver at or after the recorded one (bump-tolerant)');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:372 — Link durable relevant scope restores under the same authorized task to the exact
// requirement it can establish and retain any genuine remaining dependency. ---
it(title('372', SENTENCES['372'], 'driven: re-prove the linked requirement (361) by its sha-bound master sentence and re-establish the proof as real run output in a live mission drive'), async () => {
  try {
    expectRowIdentity('372');
    const row = recordedRow(ARTIFACTS.taskRecovery, '372');
    must(String(row.establishes.exactRequirement).startsWith('V5-17:361'), '372: linkage names the exact requirement V5-17:361');
    must(String(row.establishes.proofKind).includes('real run output'), '372: proof kind recorded as real run output');
    must(row.remainingDependencies.length >= 1 && row.remainingDependencies.every((d) => d.genuine === true), '372: remaining dependencies retained and flagged genuine');
    must(row.linked === true, '372: linked flag true');
    // the exact requirement is the sha-bound 361 master sentence
    must(sha16(SENTENCES['361']) === PLAN_SHA['361'], '372: the linked requirement 361 is the sha-bound master sentence');
    // LIVE: re-establish the proof as real run output.
    const d = await plannedMissionDrive('cmp-372', 'b41-372-verify');
    must(d.rendered.text.includes('prove durable relevant scope restores'), '372: live run output re-establishes the durable-scope proof for 361');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:374 — Record any genuinely inapplicable case for task recovery across compaction with
// its actual scope condition. ---
it(title('374', SENTENCES['374'], 'driven: drive a plan-less mission live — checkpoint with no active requirements and an identity-only restore — and match the recorded inapplicable case'), async () => {
  try {
    expectRowIdentity('374');
    const row = recordedRow(ARTIFACTS.taskRecovery, '374');
    must(String(row.inapplicableCase.case).includes('plan-less'), '374: the inapplicable case is the plan-less mission');
    must(String(row.inapplicableCase.scopeCondition).includes('never set a durable plan'), '374: scope condition names why there is nothing to restore');
    must(row.inapplicableCase.observed.restoreHasPlanSection === false, '374: observed restore has no plan section');
    must(Array.isArray(row.inapplicableCase.observed.checkpointActiveReqIds) && row.inapplicableCase.observed.checkpointActiveReqIds.length === 0, '374: observed checkpoint carries zero active requirement ids');
    must(row.genuinelyInapplicable === true, '374: case flagged genuinely inapplicable');
    // LIVE: the same plan-less drive.
    const root = mkProject('cmp-374');
    const { ensureMission } = await missionMod('store.mjs');
    const ckpt = await missionMod('checkpoint.mjs');
    const restore = await missionMod('restore.mjs');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-374-verify' });
    const git = { head: gitHead() };
    const cp = await ckpt.writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git });
    must(Array.isArray(cp.activeReqIds) && cp.activeReqIds.length === 0, '374: live plan-less checkpoint has zero active requirements');
    const rendered = await restore.renderRestore({ projectRoot: root, missionId, sessionKey: 'b41-374-verify', git, maxChars: 6000 });
    must(!rendered.text.includes('prove durable relevant scope restores'), '374: live plan-less restore restores no durable scope — the inapplicable condition re-proven');
    must(rendered.text.length > 0, '374: live plan-less render still produces identity-only text');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:376 — Reconcile receipt, actual result, and requested scope before finalizing task
// recovery across compaction. ---
it(title('376', SENTENCES['376'], 'driven: reconcile the recorded receipt/result/requested scope by driving all three requested surfaces live (checkpoint, restore render, journal)'), async () => {
  try {
    expectRowIdentity('376');
    const row = recordedRow(ARTIFACTS.taskRecovery, '376');
    must(row.requestedScope.workstream === 'task recovery across compaction', '376: requested scope names the workstream');
    must(row.requestedScope.surfaces.length === 3, '376: requested scope lists exactly the three surfaces');
    must(row.receipt.commands.length === 2 && String(row.receipt.commands[0]).includes('writeCheckpoint') && String(row.receipt.commands[1]).includes('renderRestore'), '376: receipt cites the actual checkpoint + restore operations');
    must(row.result.restoreHash && /^[0-9a-f]{16}$/.test(row.result.restoreHash), '376: result records a real restore hash');
    must(row.result.restoredScope.containsObjective === true && row.result.restoredScope.sameMissionId === true, '376: result records the restored scope under the same mission');
    must(row.result.mismatches.length === 0, '376: result records zero mismatches');
    must(row.reconciled === true, '376: reconciled flag true');
    // LIVE: drive all three requested surfaces for real.
    const d = await plannedMissionDrive('cmp-376', 'b41-376-verify');
    must(d.checkpoint.seq >= 1, '376: live checkpoint surface driven');
    must(d.rendered.text.length > 0 && d.rendered.mismatches.length === 0, '376: live restore surface driven with zero mismatches');
    const events = d.readEvents(d.root, d.missionId);
    must(events.some((e) => String(e.kind).includes('prompt')), '376: live journal surface driven (prompt recorded)');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:377 — Capture durable relevant scope restores under the same authorized task with a
// direct reference to the actual observed operation. ---
it(title('377', SENTENCES['377'], 'driven: run the exact recorded operation — writeCheckpoint(trigger compact) then renderRestore(maxChars 6000) — and capture the restored scope live'), async () => {
  try {
    expectRowIdentity('377');
    const row = recordedRow(ARTIFACTS.taskRecovery, '377');
    must(String(row.directReference.operation).includes('writeCheckpoint({ projectRoot') && String(row.directReference.operation).includes('renderRestore({ projectRoot'), '377: direct reference cites the exact observed operations');
    must(row.directReference.modules.some((m) => m.includes('checkpoint.mjs')) && row.directReference.modules.some((m) => m.includes('restore.mjs')), '377: direct reference names the real modules');
    must(row.inputs.sessionKey === 'b41-361-a' && row.inputs.maxChars === 6000 && row.inputs.trigger === 'compact', '377: inputs record the actual session, cap and trigger');
    must(/^[0-9a-f]{16,}$/.test(row.inputs.gitHead), '377: inputs record the real git head');
    must(row.result.restoreHash && /^[0-9a-f]{16}$/.test(row.result.restoreHash), '377: result records the restore hash');
    must(row.candidate.checkpointSeq === 1 && row.candidate.missionId === row.taskRecord.missionId, '377: candidate binds the checkpoint to the same mission');
    // LIVE: the exact recorded operation shape.
    const root = mkProject('cmp-377');
    const { ensureMission } = await missionMod('store.mjs');
    const plan = await missionMod('plan.mjs');
    const ckpt = await missionMod('checkpoint.mjs');
    const restore = await missionMod('restore.mjs');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-377-verify' });
    const objective = 'Close V5-17:377: capture the restore with a direct reference to the observed operation.';
    await plan.setPlan({ projectRoot: root, missionId, objective, sessionKey: 'b41-377-verify' });
    await plan.recordDecision({ projectRoot: root, missionId, id: 'D-377', decision: 'restore-path', sessionKey: 'b41-377-verify' });
    const git = { head: gitHead() };
    const checkpoint = await ckpt.writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git });
    const rendered = await restore.renderRestore({ projectRoot: root, missionId, sessionKey: 'b41-377-verify', git, maxChars: 6000 });
    must(checkpoint.seq >= 1 && checkpoint.trigger === 'compact', '377: live writeCheckpoint(trigger compact) ran');
    must(rendered.text.includes(objective) && rendered.text.includes('restore-path'), '377: live renderRestore(maxChars 6000) captured the durable scope');
    must(/^[0-9a-f]{16}$/.test(rendered.hash), '377: live capture bound to a real restore hash');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:378 — Inspect real case selection and result scope before calling task recovery across
// compaction verified. ---
it(title('378', SENTENCES['378'], 'driven: inspect the recorded 3-case selection and result scope, then re-drive the planned and plan-less cases live to confirm their recorded outcomes'), async () => {
  try {
    expectRowIdentity('378');
    const row = recordedRow(ARTIFACTS.taskRecovery, '378');
    must(Array.isArray(row.selectedCases) && row.selectedCases.length === 3, '378: exactly 3 real cases selected');
    must(row.selectedCases[0].case.includes('planned mission') && row.selectedCases[0].restored === true, '378: case 1 = planned mission, restored');
    must(row.selectedCases[1].case.includes('owner-stopped') && row.selectedCases[1].restored === true, '378: case 2 = owner-stopped mission, restored');
    must(row.selectedCases[2].case.includes('plan-less') && row.selectedCases[2].restored === false, '378: case 3 = plan-less mission, recorded as NOT restored');
    must(Array.isArray(row.resultScope.sections) && row.resultScope.sections.length === 6 && row.resultScope.sections.includes('durable plan'), '378: result scope lists the 6 restore sections');
    must(row.resultScope.caps.some((c) => String(c).includes('KEEP_CHECKPOINTS 5')), '378: result scope names the checkpoint cap');
    must(row.resultScope.outsideScope.length >= 1 && row.inspectedBeforeVerdict === true, '378: outside-scope named and inspection recorded before the verdict');
    // LIVE case inspection: planned case restores, plan-less case does not.
    const planned = await plannedMissionDrive('cmp-378', 'b41-378-verify');
    must(planned.rendered.text.includes(planned.objective), '378: live planned case restores its objective');
    const bare = mkProject('cmp-378-bare');
    const { ensureMission } = await missionMod('store.mjs');
    const ckpt = await missionMod('checkpoint.mjs');
    const restore = await missionMod('restore.mjs');
    const { missionId } = ensureMission({ projectRoot: bare, sessionKey: 'b41-378-bare' });
    const git = { head: gitHead() };
    await ckpt.writeCheckpoint({ projectRoot: bare, missionId, trigger: 'compact', git });
    const bareRendered = await restore.renderRestore({ projectRoot: bare, missionId, sessionKey: 'b41-378-bare', git, maxChars: 6000 });
    must(!bareRendered.text.includes('prove durable relevant scope restores'), '378: live plan-less case restores no durable scope — matches its recorded outcome');
  } finally { teardownAll(); }
}, 60000);

// SENTENCES byte-guard sanity for this file's rows (defence against accidental table drift).
for (const id of ['361', '362', '368', '370', '371', '372', '374', '376', '377', '378']) assertSentence(id, SENTENCES[id]);
