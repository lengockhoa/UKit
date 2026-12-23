// @test-serial
// lane5-intake-baseline-a.test.js — b47 LANE 5 file A (rows 1-10 of rows-json order, V5-01 intake
// + measured-baseline rows). MEASURE class: every it() drives the real surfaces through the shared
// record (helpers-lane5.js) and asserts the measured/logged slice its master sentence names.
// SELF-CONTAINED: imports only helpers-lane5.js.
import { it } from '../nodeTestCompat.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertRowIdentity, assertSentence, FILE_A_ROWS, intakeRecord, isSaneMs, must, persistRowEvidence, rowTitle,
} from './helpers-lane5.js';

// Self-check: this file covers exactly the file-A rows (rows 1-10 of rows-json order).
must(FILE_A_ROWS.length === 10, 'file A holds exactly 10 rows');

it(rowTitle('V5-01:041', SENTENCES_LOCAL['V5-01:041'], 'driven: real advisor CLI admission over a temp HOME/CODEX_HOME — status/alias intake, --dry-run no-write check, real install, managed status, and the read-only context reader, with plan + entry fingerprints'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:041', SENTENCES_LOCAL['V5-01:041']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:041', t.name, 'V5-01:041');
  must(rec.plan['V5-01:041'].currentImplementation.length > 60 && rec.plan['V5-01:041'].expectedEffect.length > 60, 'the V5-01:041 plan baseline records the current implementation and expected effect');
  const a = rec.advisor;
  must(a.statusPre.exit === 0 && a.statusPre.stdout.includes('Advisor skill: missing') && a.statusPre.stdout.includes('Advisor alias: missing'), 'the pre-install status reports the missing skill and alias (command resolution intake)');
  must(a.installDry.exit === 0 && a.installDry.wroteSkillDir === false, 'the --dry-run admission resolves and writes nothing');
  must(a.install.exit === 0 && a.statusPost.stdout.includes('Advisor skill: managed') && a.statusPost.stdout.includes('Advisor alias: installed'), 'the real install makes the skill managed and the alias installed');
  must(!a.statusPost.stdout.includes('DUPLICATED'), 'the repeated admission stays idempotent (no DUPLICATED alias state)');
  must(a.contextEmpty.exit === 0 && a.contextEmpty.stdoutHead.includes('ukit-advisor-session-context/1'), 'the task-intake reader answers read-only with no sessions');
  must(rec.entryShas.advisor.sha256.length === 64 && rec.entryShas.reader.sha256.length === 64, 'the driven intake entries are fingerprinted');
  const p = persistRowEvidence('V5-01:041', { slice: { advisor: a, plan: rec.plan['V5-01:041'], entryShas: rec.entryShas }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:061', SENTENCES_LOCAL['V5-01:061'], 'driven: real memory CLI backup over a temp project — the canonical store table parsed per kind with record/tombstone counts and store-file source references, plus the restore --dry-run reconciliation plan'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:061', SENTENCES_LOCAL['V5-01:061']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:061', t.name, 'V5-01:061');
  must(rec.plan['V5-01:061'].currentImplementation.length > 60 && rec.plan['V5-01:061'].expectedEffect.length > 60, 'the V5-01:061 plan baseline records the current implementation and expected effect');
  const m = rec.memory;
  must(m.backup.exit === 0 && m.backup.stores.length >= 1, 'the backup records the canonical store table');
  must(m.backup.stores.every((s) => typeof s.kind === 'string' && Number.isFinite(s.records) && Number.isFinite(s.tombstones) && ('file' in s)), 'each store row carries kind/records/tombstones and its source file reference');
  must(m.backup.dir && fs.existsSync(m.backup.dir) && fs.readdirSync(m.backup.dir).length >= 1, 'the persisted store artifacts exist in the backup dir');
  must(m.restoreDry.exit === 0 && m.restoreDry.stdout.includes('nothing written'), 'the restore dry-run produces the per-kind plan and writes nothing');
  must(isSaneMs(m.backup.wallMs) && isSaneMs(m.restoreDry.wallMs), `the persistence drives are timed from real runs (backup ${m.backup.wallMs} ms, restore ${m.restoreDry.wallMs} ms)`);
  const p = persistRowEvidence('V5-01:061', { slice: { memory: { backup: m.backup, restoreDry: m.restoreDry }, plan: rec.plan['V5-01:061'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:081', SENTENCES_LOCAL['V5-01:081'], 'driven: real graph primitives over synthetic prompt/requirement fixtures — approxSpan spans for contained requirements, no span for absent ones, isLiveReq applicability by status, and measured mapping samples'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:081', SENTENCES_LOCAL['V5-01:081']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:081', t.name, 'V5-01:081');
  must(rec.plan['V5-01:081'].currentImplementation.length > 60 && rec.plan['V5-01:081'].expectedEffect.length > 60, 'the V5-01:081 plan baseline records the current implementation and expected effect');
  const mp = rec.mapping;
  must(mp.fixture.hits === mp.fixture.pairs && mp.fixture.pairs >= 48, `every contained requirement maps into its prompt span (${mp.fixture.hits}/${mp.fixture.pairs})`);
  must(mp.fixture.misses === 2, 'absent requirement sentences map to no span');
  must(mp.liveChecks.active === true && mp.liveChecks.done === false, `applicability follows the real requirement record (${JSON.stringify(mp.liveChecks)})`);
  must(mp.baselineSamplesMs.length === 5 && mp.candidateSamplesMs.length === 5 && mp.baselineSamplesMs.every((v) => isSaneMs(v)) && mp.candidateSamplesMs.every((v) => isSaneMs(v)), `mapping cost is measured from real repeated samples (${JSON.stringify(mp.baselineSamplesMs)} vs ${JSON.stringify(mp.candidateSamplesMs)})`);
  const p = persistRowEvidence('V5-01:081', { slice: { mapping: mp, plan: rec.plan['V5-01:081'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:094', SENTENCES_LOCAL['V5-01:094'], 'driven: shipped speed-compare gates over the mapping bench — baselineRecord workload/provenance/cache, 5 real samples per primitive with recorded spread, fairComparison, measured compareRuns verdict, candidate-side-only evidence rule, open absolute-bound resource gate'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:094', SENTENCES_LOCAL['V5-01:094']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:094', t.name, 'V5-01:094');
  const cmp = rec.comparison;
  must(cmp.baseline.samplesMs.length === 5 && cmp.candidate.samplesMs.length === 5, 'both primitives carry real repeated samples');
  must(cmp.baseline.variability.n === 5 && Number.isFinite(cmp.baseline.variability.median) && Number.isFinite(cmp.candidate.variability.median), `the sample spread is recorded per side (${JSON.stringify(cmp.baseline.variability)})`);
  must(cmp.fair.fair === true, `the comparison is fair at equal workload/checks/host/config/cache (${JSON.stringify(cmp.fair)})`);
  must(['faster', 'equal', 'slower'].includes(cmp.verdict.verdict) && Number.isFinite(cmp.verdict.deltaPct) && Number.isFinite(cmp.verdict.baselineMs) && Number.isFinite(cmp.verdict.candidateMs), `the primitive selection is a measured verdict with delta (${JSON.stringify(cmp.verdict)})`);
  must(cmp.candidateSideOnly.verdict === 'not-accepted', `accepted evidence is checked on the candidate side only (${JSON.stringify(cmp.candidateSideOnly)})`);
  must(cmp.absoluteBoundGate.status === 'open' && Boolean(cmp.absoluteBoundGate.prerequisite), `the absolute-bound-only resource gate stays open with its prerequisite (${JSON.stringify(cmp.absoluteBoundGate)})`);
  const p = persistRowEvidence('V5-01:094', { slice: { comparison: cmp }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:101', SENTENCES_LOCAL['V5-01:101'], 'driven: real memory CLI scope validation on a runtime-less temp project — doctor diagnoses state=missing, list/propose refuse with the exact source-availability error, backup/restore-dry-run still plan'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:101', SENTENCES_LOCAL['V5-01:101']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:101', t.name, 'V5-01:101');
  must(rec.plan['V5-01:101'].currentImplementation.length > 60 && rec.plan['V5-01:101'].expectedEffect.length > 60, 'the V5-01:101 plan baseline records the current implementation and expected effect');
  const m = rec.memory;
  must(m.doctorPre.exit === 0 && m.doctorPre.stdout.includes('state=missing') && m.doctorPre.stores.length >= 1, `doctor validates the missing-store scope state (${JSON.stringify(m.doctorPre.stores)})`);
  must(m.listRefusal.exit !== 0 && m.listRefusal.stderr.includes('Shared UKit runtime not found'), `the intake refuses list without the runtime source (exit ${m.listRefusal.exit})`);
  must(m.proposeRefusal.exit !== 0 && m.proposeRefusal.stderr.includes('Shared UKit runtime not found'), `the intake refuses propose without the runtime source (exit ${m.proposeRefusal.exit})`);
  must(m.backup.exit === 0 && m.restoreDry.exit === 0, 'the operator-lane backup/restore-dry-run drives still run to their plan');
  const p = persistRowEvidence('V5-01:101', { slice: { memory: { doctorPre: m.doctorPre, listRefusal: m.listRefusal, proposeRefusal: m.proposeRefusal }, plan: rec.plan['V5-01:101'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:141', SENTENCES_LOCAL['V5-01:141'], 'driven: the normal dispatcher surface — real mission capture/status over a temp project, goalSupport fallback contract, exported lifecycle/native limits and default caps'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:141', SENTENCES_LOCAL['V5-01:141']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:141', t.name, 'V5-01:141');
  must(rec.plan['V5-01:141'].currentImplementation.length > 60 && rec.plan['V5-01:141'].expectedEffect.length > 60, 'the V5-01:141 plan baseline records the current implementation and expected effect');
  const mi = rec.mission;
  must(mi.capture1.exit === 0 && mi.status1.exit === 0 && mi.status1.stdout.includes('mission ready:'), 'the dispatcher reports the ready task line through the normal surface');
  must(mi.status1.requirements >= 1 && Number.isFinite(mi.goalContract.parallelDefault) && Number.isInteger(mi.goalContract.subagentCap), `the contract caps are the real exports (parallel ${mi.goalContract.parallelDefault}, subagent ${mi.goalContract.subagentCap})`);
  must(mi.goalContract.support.host === 'unknown' && mi.goalContract.support.mode === 'ukit-continuation' && Array.isArray(mi.goalContract.support.limits), `goalSupport records its real fallback contract (${JSON.stringify(mi.goalContract.support.fallbackReason)})`);
  must(Array.isArray(mi.goalContract.lifecycleLimits) && mi.goalContract.lifecycleLimits.length > 0 && mi.goalContract.nativeLimits && Object.keys(mi.goalContract.nativeLimits).length > 0, 'the lifecycle and native goal limits are the real exported values');
  must(mi.missionId && mi.missionId.startsWith('M-'), `the mission id is parsed from real dispatcher output (${mi.missionId})`);
  const p = persistRowEvidence('V5-01:141', { slice: { mission: { capture1: mi.capture1, status1: mi.status1, missionId: mi.missionId, goalContract: mi.goalContract }, plan: rec.plan['V5-01:141'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:161', SENTENCES_LOCAL['V5-01:161'], 'driven: real revised-prompt capture through the same dispatcher — requirement/task/AC counts grow by one, both tasks report ready, drift line recorded'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:161', SENTENCES_LOCAL['V5-01:161']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:161', t.name, 'V5-01:161');
  must(rec.plan['V5-01:161'].currentImplementation.length > 60 && rec.plan['V5-01:161'].expectedEffect.length > 60, 'the V5-01:161 plan baseline records the current implementation and expected effect');
  const mi = rec.mission;
  must(mi.capture2.exit === 0 && mi.capture2.prompt.includes('Revised prompt'), 'the revised prompt was captured through the same intake');
  must(mi.status2.requirements === mi.status1.requirements + 1, `the revision is tracked as one more requirement (${mi.status1.requirements} -> ${mi.status2.requirements})`);
  must(mi.status2.stdout.includes('T-1') && mi.status2.stdout.includes('T-2'), 'the dispatcher reports both ready tasks after the revision');
  must(mi.status2.stdout.includes('drift:'), `the drift line is recorded (${JSON.stringify(mi.status2.stdout.match(/mission drift:.*$/m)?.[0])})`);
  const p = persistRowEvidence('V5-01:161', { slice: { mission: { capture2: mi.capture2, status2: mi.status2 }, plan: rec.plan['V5-01:161'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:181', SENTENCES_LOCAL['V5-01:181'], 'driven: real recovery surfaces over the captured mission — renderRestore rebuilds objective/task rows from the durable journal, restore dry-run plan reconciles writing nothing, closureCheck reports receipt-less ACs'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:181', SENTENCES_LOCAL['V5-01:181']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:181', t.name, 'V5-01:181');
  must(rec.plan['V5-01:181'].currentImplementation.length > 60 && rec.plan['V5-01:181'].expectedEffect.length > 60, 'the V5-01:181 plan baseline records the current implementation and expected effect');
  const rv = rec.recovery;
  must(rv.restoreRender.missionId && rv.restoreRender.text.includes(rv.restoreRender.missionId) && rv.restoreRender.text.includes('objective'), 'the restore render rebuilds the mission context from the durable journal (original lookup)');
  must(rec.memory.restoreDry.exit === 0 && rec.memory.restoreDry.stdout.includes('nothing written'), 'the restore dry-run plan reconciles without writing');
  must(rv.closureAfter.status === 'unverified' && rv.closureAfter.unverified.length >= 1 && rv.closureAfter.unverified.every((u) => u.reason === 'unverified-ac'), `closureCheck reconciles the receipt-less requirements (${JSON.stringify(rv.closureAfter.unverified)})`);
  const p = persistRowEvidence('V5-01:181', { slice: { recovery: rv, plan: rec.plan['V5-01:181'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:201', SENTENCES_LOCAL['V5-01:201'], 'driven: real decision-plane packets — RUNTIME_DECISIONS exported key inventory and the real runShadowDecisions call at stage off returning null (zero-cost exit), with the packet prerequisite recorded'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:201', SENTENCES_LOCAL['V5-01:201']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:201', t.name, 'V5-01:201');
  must(rec.plan['V5-01:201'].currentImplementation.length > 60 && rec.plan['V5-01:201'].expectedEffect.length > 60, 'the V5-01:201 plan baseline records the current implementation and expected effect');
  const dc = rec.decision;
  must(Array.isArray(dc.runtimeDecisionKeys) && dc.runtimeDecisionKeys.length > 0, `the decision-key inventory is the real exported RUNTIME_DECISIONS list (${dc.runtimeDecisionKeys.length} keys)`);
  must(dc.shadowStageOff.result === null, 'the independent review surface performs no transport at stage off and returns null');
  must(typeof dc.shadowStageOff.prerequisite === 'string' && dc.shadowStageOff.prerequisite.length > 20, `the packet prerequisite is recorded (${dc.shadowStageOff.prerequisite})`);
  must(rec.entryShas.shadow.sha256.length === 64, 'the shadow entry is fingerprinted');
  const p = persistRowEvidence('V5-01:201', { slice: { decision: dc, plan: rec.plan['V5-01:201'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

it(rowTitle('V5-01:221', SENTENCES_LOCAL['V5-01:221'], 'driven: real end-to-end reconciliation — closureCheck totals match the dispatcher counts with per-requirement unverified-ac reasons, and the restore plan reconciles backup vs live store per kind'), { timeout: 300_000 }, async (t) => {
  assertSentence('V5-01:221', SENTENCES_LOCAL['V5-01:221']);
  const rec = await intakeRecord();
  assertRowIdentity('V5-01:221', t.name, 'V5-01:221');
  must(rec.plan['V5-01:221'].currentImplementation.length > 60 && rec.plan['V5-01:221'].expectedEffect.length > 60, 'the V5-01:221 plan baseline records the current implementation and expected effect');
  const rv = rec.recovery;
  const mi = rec.mission;
  must(rv.closureAfter.requirements.total === mi.status2.requirements, `the closure totals reconcile with the dispatcher counts (${rv.closureAfter.requirements.total} === ${mi.status2.requirements})`);
  must(rv.closureAfter.requirements.satisfied === 0 && rv.closureAfter.unverified.length === rv.closureAfter.requirements.total, 'every unsatisfied requirement is listed with its reconciliation reason');
  must(rv.closureEmpty.status === 'no-mission' && rv.closureEmpty.total === 0, 'the mission-less reconciliation baseline is real');
  must(rec.memory.restoreDry.plan.length >= 1 || rec.memory.restoreDry.stdout.includes('plan entr'), `the restore plan reconciles per kind (${JSON.stringify(rec.memory.restoreDry.plan.slice(0, 3))})`);
  const p = persistRowEvidence('V5-01:221', { slice: { recovery: { closureAfter: rv.closureAfter, closureEmpty: rv.closureEmpty }, restoreDry: rec.memory.restoreDry, plan: rec.plan['V5-01:221'] }, drive: t.name });
  must(fs.existsSync(p), `the evidence artifact exists (${p})`);
});

// Imported late to keep the it() call sites byte-identical in shape (sentence triple is still
// byte-guarded by assertSentence + the helper's import-time validation).
import { SENTENCES as SENTENCES_LOCAL } from './helpers-lane5.js';
