// Batch 46 lane 2 — file B of 2 — TEST rows (class=test) V5-02:089/090/093/096/097/099/100/121/141/161.
// Companion of lane2-goal-activation-a.test.js (rows 041-088). Each driving it() IS the missing
// asserting test its ledger gap names: it drives the real entry points the plan design names
// (.claude/ukit/runtime/mission/{goal,controller,checkpoint,plan,evidence}.mjs,
// plan-dispatch.mjs + resumable-run.mjs, src/cli/commands/{mission,memory}.js through real bin/ukit
// child drives over temp project roots + temp HOMEs) and asserts every operative clause on real output.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

import {
  SENTENCES, title, expectRowIdentity,
  missionProject, missionOf, eventsOf, eventsOfKind,
  writeResumableStageConfig, decompositionRecord, writeJsonAt, teardownSharedDrives,
  runUkit,
  ensureMission, goalStatus, dispatchStart, dispatchEnd, jobStart, jobEnd, jobLiveness, reconcileJobs,
  recordGoalWork, stopGoal,
  acquireController, releaseController, renewController, controllerStatus,
  setPlan, updateMilestone, setCandidate, recordDecision, decisionValidity,
  startJob, endJob, readPlan, nextStep, setPlanBlocker, clearPlanBlocker,
  writeCheckpoint, latestCheckpoint,
  bindFiles, staleFiles, evidenceStale, producerOf, engineOf, candidateOf,
  dispatchSubtask, writeResumableRun, readResumableRun,
  addRecord, resolveProjectIdentity,
} from './helpers-lane2.js';
import { mutateGraph } from '../../../.claude/ukit/runtime/mission/graph.mjs';

afterEach(() => { teardownSharedDrives(); });

// --- row 089 — legitimate custom settings + ownership protections stay effective
it(title('089', SENTENCES['089'], 'driven: real goal.mjs/controller.mjs drives over a written orchestration config — a quota failure opens the CONFIGURED route cooldown (measured), a foreign controller lease fences dispatch and job writes, a non-holder renewal is refused, and takeover works after release'), { timeout: 300_000 }, async () => {
  expectRowIdentity('089');
  const { root } = missionProject('b46l2-089');
  writeJsonAt(root, '.ukit/storage/config.json', { orchestration: { routeCooldownMs: 45000 } });
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex', tier: 'lite' })).ok, true);
  const before = Date.now();
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'failed', sessionKey: 's1', resultText: 'quota exhausted (usage limit)' })).ok, true);
  const un = eventsOfKind(root, missionId, ['route.unavailable']);
  assert.equal(un.length, 1, 'the quota failure is recorded as first-class route state');
  assert.equal(un[0].data.tier, 'lite');
  assert.equal(un[0].data.reason, 'quota');
  const ms = un[0].data.until - before;
  assert.ok(ms >= 40000 && ms <= 50000, `the configured cooldown must be honored: measured ${ms} ms (configured 45000)`);
  console.log(`[b46-lane2:089] measured route cooldown from written config: ${ms} ms (configured 45000)`);
  // ownership protections on the Goal/hook surface: a foreign lease fences dispatch AND job writes
  assert.equal((await acquireController({ projectRoot: root, missionId, sessionKey: 's-A' })).ok, true);
  const fencedDispatch = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's-B', toolUseId: 'd2', engine: 'codex' });
  assert.equal(fencedDispatch.ok, false);
  assert.equal(fencedDispatch.reason, 'controller-held');
  assert.equal(fencedDispatch.controllerHeld, true);
  const fencedJob = await jobStart({ projectRoot: root, missionId, sessionKey: 's-B', taskId: 'sh-89', command: 'echo hi' });
  assert.equal(fencedJob.ok, false);
  assert.equal(fencedJob.reason, 'controller-held');
  assert.equal((await renewController({ projectRoot: root, missionId, sessionKey: 's-B' })).reason, 'not-holder', 'a non-holder cannot renew the lease');
  assert.equal((await releaseController({ projectRoot: root, missionId, sessionKey: 's-A' })).ok, true);
  const takeover = await acquireController({ projectRoot: root, missionId, sessionKey: 's-B' });
  assert.equal(takeover.ok, true, `takeover after release refused: ${JSON.stringify(takeover)}`);
  assert.equal(controllerStatus(root, missionId).held, true, 'the released lease is granted to the next session');
});

// --- row 090 — session-scoped controller lease traces into every slot/job/work row
it(title('090', SENTENCES['090'], 'driven: real controller/goal/plan drives — the grant carries its generation, the admitted slot stamps that generation and its tool-use id, the background launch and a session-started job land plan job.start rows with host ids and the producing session stamp, and Sol advise lands as goal work on the owning session'), { timeout: 300_000 }, async () => {
  expectRowIdentity('090');
  const { root } = missionProject('b46l2-090');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  const acq = await acquireController({ projectRoot: root, missionId, sessionKey: 's1' });
  assert.equal(acq.ok, true, `acquire failed: ${JSON.stringify(acq)}`);
  assert.ok(Number.isInteger(acq.generation) && acq.generation >= 1, `the grant names its generation (got ${JSON.stringify(acq)})`);
  const s = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex' });
  assert.equal(s.ok, true);
  const disp = eventsOfKind(root, missionId, ['dispatch']).filter((e) => e.data?.toolUseId === 'd1');
  assert.equal(disp.length, 1);
  assert.equal(disp[0].data.controllerGeneration, acq.generation, 'the admitted slot names the controller generation that admitted it');
  assert.equal(disp[0].data.toolUseId, 'd1');
  // background launch: the plan job is keyed by the dispatch host id
  const bg = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd2', engine: 'codex', background: true, description: 'background agent for row 090' });
  assert.equal(bg.ok, true);
  assert.equal(bg.jobStarted, true, `background plan job not started: ${JSON.stringify(bg)}`);
  const bgJob = eventsOfKind(root, missionId, ['job.start']).find((e) => e.data?.jobId === 'dispatch-d2');
  assert.ok(bgJob, `plan job for the background launch missing: ${JSON.stringify(eventsOfKind(root, missionId, ['job.start']).map((e) => e.data?.jobId))}`);
  assert.equal(bgJob.data.hostId, 'd2');
  assert.equal(bgJob.data.kind, 'dispatch');
  // a session-started plan job keeps its producing session + controller generation (V5-07 #151)
  assert.equal((await startJob({ projectRoot: root, missionId, jobId: 'j-090', kind: 'local-build', key: 'k', hostId: 'host-090', blocks: 'm', sessionKey: 's1' })).ok, true);
  const j090 = eventsOfKind(root, missionId, ['job.start']).find((e) => e.data?.jobId === 'j-090');
  assert.deepEqual(j090.data.by, { session: 's1', generation: acq.generation }, `job producer stamp: ${JSON.stringify(j090.data.by)}`);
  // Sol advise is goal work on the owning session's goal
  const w = await recordGoalWork({ projectRoot: root, sessionKey: 's1', work: { kind: 'sol', stage: 'advise', outcome: 'ok', ref: 'sol-1' } });
  assert.equal(w.ok, true, `recordGoalWork refused: ${JSON.stringify(w)}`);
  const gw = eventsOfKind(root, missionId, ['goal.work']).at(-1);
  assert.equal(gw.data.ref, 'sol-1');
  assert.equal(gw.sessionKey, 's1');
  const st = goalStatus(root, missionId, 's1');
  assert.ok(st.workTotal >= 1);
  assert.equal(st.work.at(-1).ref, 'sol-1', 'the folded goal view carries the work');
});

// --- row 093 — decision validity binds to candidate and requirement
it(title('093', SENTENCES['093'], 'driven: real plan.mjs drives — a recorded decision is valid against its candidate, a candidate change stales it and names the reason, re-recording rebinds it, and a decision naming a requirement the graph does not have live is reported not-live'), { timeout: 300_000 }, async () => {
  expectRowIdentity('093');
  const { root } = missionProject('b46l2-093');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await setPlan({ projectRoot: root, missionId, objective: 'b46 row 093 objective', milestones: [{ id: 'm1', title: 'first' }] })).ok, true);
  assert.equal((await setCandidate({ projectRoot: root, missionId, id: 'c1' })).ok, true);
  assert.equal((await recordDecision({ projectRoot: root, missionId, id: 'D-093', decision: 'use the existing store API for the row drive' })).ok, true);
  let dv = await decisionValidity({ projectRoot: root, missionId });
  let d = dv.find((x) => x.id === 'D-093');
  assert.ok(d, 'decisionValidity lists the recorded decision');
  assert.equal(d.valid, true, JSON.stringify(d));
  assert.deepEqual(d.reasons, []);
  assert.equal((await setCandidate({ projectRoot: root, missionId, id: 'c2' })).ok, true);
  dv = await decisionValidity({ projectRoot: root, missionId });
  d = dv.find((x) => x.id === 'D-093');
  assert.equal(d.valid, false, `the candidate change must stale the decision: ${JSON.stringify(d)}`);
  assert.ok(d.reasons.includes('candidate-changed'), `reasons: ${JSON.stringify(d.reasons)}`);
  assert.equal((await recordDecision({ projectRoot: root, missionId, id: 'D-093', decision: 'rebind after the candidate changed' })).ok, true);
  dv = await decisionValidity({ projectRoot: root, missionId });
  d = dv.find((x) => x.id === 'D-093');
  assert.equal(d.valid, true, `re-recording must rebind: ${JSON.stringify(d)}`);
  // requirement binding: seed ONE live requirement through the real graph mutation, then a decision
  // naming a requirement the graph does not have live is reported not-live while the live one stays valid
  let liveReqId = '';
  await mutateGraph({ projectRoot: root, missionId }, (g) => {
    const r = g.addRequirement({ text: 'row 093 live requirement for decision binding' });
    liveReqId = r?.id || '';
    return r;
  });
  assert.ok(/^R-\d+$/.test(liveReqId), `the graph mutation seeded a live requirement (got ${JSON.stringify(liveReqId)})`);
  assert.equal((await recordDecision({ projectRoot: root, missionId, id: 'D-093b', decision: 'depends on a requirement id that is not live', reqId: 'R-999' })).ok, true);
  dv = await decisionValidity({ projectRoot: root, missionId });
  const db = dv.find((x) => x.id === 'D-093b');
  assert.equal(db.valid, false, `an unknown requirement must stale the decision: ${JSON.stringify(db)}`);
  assert.ok(db.reasons.includes('requirement-not-live'), `reasons: ${JSON.stringify(db.reasons)}`);
  assert.equal((await recordDecision({ projectRoot: root, missionId, id: 'D-093c', decision: 'bound to the live seeded requirement', reqId: liveReqId })).ok, true);
  dv = await decisionValidity({ projectRoot: root, missionId });
  const dc = dv.find((x) => x.id === 'D-093c');
  assert.equal(dc.valid, true, `a decision naming a LIVE requirement stays valid: ${JSON.stringify(dc)}`);
});

// --- row 096 — typed refusals append nothing (validation before downstream effect)
it(title('096', SENTENCES['096'], 'driven: real goal.mjs/controller.mjs validation sweep over the live mission log — invalid dispatch/end/job calls and a mismatched controller claim are typed refusals that append NOTHING, proven by event counts before/after with a valid call as the positive control'), { timeout: 300_000 }, async () => {
  expectRowIdentity('096');
  const { root } = missionProject('b46l2-096');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  const count = () => eventsOf(root, missionId).length;
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex' })).ok, true);
  const before = count();
  assert.deepEqual(await dispatchStart({ missionId, sessionKey: 's1', toolUseId: 'x' }), { ok: false, reason: 'invalid' });
  assert.deepEqual(await dispatchStart({ projectRoot: root, sessionKey: 's1', toolUseId: 'x' }), { ok: false, reason: 'invalid' });
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'x', status: 'bogus', sessionKey: 's1' })).reason, 'invalid');
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'ghost', status: 'completed', sessionKey: 's1' })).reason, 'unknown-dispatch');
  assert.equal((await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 't', status: 'nope' })).reason, 'invalid');
  const claim = await acquireController({ projectRoot: root, missionId, sessionKey: 's2', claim: { task: 'M-other' } });
  assert.equal(claim.ok, false);
  assert.equal(claim.reason, 'identity-mismatch');
  assert.equal(controllerStatus(root, missionId).held, false, 'a refused claim grants nothing');
  assert.equal(count(), before, 'typed refusals must not append mission events');
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'completed', sessionKey: 's1' })).ok, true);
  assert.ok(count() > before, 'positive control: a valid call appends its events');
});

// --- row 097 — installed entry point serves memory recall
it(title('097', SENTENCES['097'], 'driven: real installed-copy drive — `ukit install --tools=none` into a temp consumer project, a persisted memory record carrying a probe keyword, then the installed `ukit memory recall` CLI returning the matched context'), { timeout: 300_000 }, async () => {
  expectRowIdentity('097');
  const { root, home } = missionProject('b46l2-097');
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home });
  assert.equal(inst.status, 0, `install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  // the shipped instruction files that tell the agent to reuse verified knowledge via recall are installed
  for (const f of ['CLAUDE.md', 'AGENTS.md']) {
    const txt = fs.readFileSync(path.join(root, f), 'utf8');
    assert.match(txt, /reuse verified knowledge first/, `${f} ships the reuse-first instruction`);
    assert.match(txt, /ukit memory recall/, `${f} names the recall command`);
  }
  // the memory record must bind to the project identity the CLI recall resolves: mint the identity
  // through the real resolver first, then the record write stamps that project id
  const identity = await resolveProjectIdentity(root, { homeDir: home, mint: true });
  assert.ok(identity && identity.projectId, `the installed project has a resolvable memory identity: ${JSON.stringify(identity)}`);
  await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'zebraquantum probe record for the row 097 recall drive', createdBy: 'b46-lane2-097', projectId: identity.projectId }, { homeDir: home });
  const rec = runUkit(['memory', 'recall', 'zebraquantum'], { cwd: root, home });
  assert.equal(rec.status, 0, `recall failed: ${(rec.stderr || rec.stdout).slice(-400)}`);
  assert.ok(!/disabled in|Runtime config is invalid/i.test(rec.stdout + rec.stderr), 'the installed config enables recall');
  assert.ok(rec.stdout.includes('zebraquantum'), `recall output names the matched record (got: ${rec.stdout.slice(0, 300)})`);
});

// --- row 099 — per-session goal isolation
it(title('099', SENTENCES['099'], 'driven: real goal.mjs two-session drive — each session folds only its own goal, a foreign end is refused and names the owning session, and goal work recorded by s2 never folds into s1'), { timeout: 300_000 }, async () => {
  expectRowIdentity('099');
  const { root } = missionProject('b46l2-099');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'dA', engine: 'codex' })).ok, true);
  const gA = goalStatus(root, missionId, 's1');
  assert.ok(gA && gA.goalId, 's1 drives goal A');
  assert.equal(goalStatus(root, missionId, 's2'), null, 's2 has no goal of its own yet');
  const foreign = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'dA', status: 'completed', sessionKey: 's2' });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.reason, 'foreign-dispatch');
  assert.equal(foreign.ownerSession, 's1', 'the refusal names the owning session');
  assert.equal(goalStatus(root, missionId, 's1').dispatches[0].status, 'running', 'the foreign end touched nothing');
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's2', toolUseId: 'dB', engine: 'codex' })).ok, true);
  const gB = goalStatus(root, missionId, 's2');
  assert.ok(gB && gB.goalId && gB.goalId !== gA.goalId, 's2 drives its own goal, not s1\'s');
  assert.equal((await recordGoalWork({ projectRoot: root, sessionKey: 's2', work: { kind: 'sol', stage: 'advise', outcome: 'ok', ref: 'r1' } })).ok, true);
  const fold2 = goalStatus(root, missionId, 's2');
  assert.equal(fold2.work.length, 1);
  assert.equal(fold2.work[0].ref, 'r1');
  const fold1 = goalStatus(root, missionId, 's1');
  assert.equal(fold1.work.length, 0, 's2 goal work never folds into s1');
  assert.equal(fold1.dispatches.length, 1);
  assert.equal(fold1.dispatches[0].toolUseId, 'dA', 's1 still sees exactly its own slot');
});

// --- row 100 — producer provenance and evidence staleness on real files
it(title('100', SENTENCES['100'], 'driven: real CLI evidence command under a held controller lease plus real evidence.mjs drives — the evidence.add row stamps kind/ref/producer(session+generation), dispatch rows carry the host engine, engineOf/producerOf follow the identity-first spine, file hashes bind and stale on modification, and an env change stales without touching files'), { timeout: 300_000 }, async () => {
  expectRowIdentity('100');
  const { root, home } = missionProject('b46l2-100');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  const acq = await acquireController({ projectRoot: root, missionId, sessionKey: 's1' });
  assert.equal(acq.ok, true);
  const ev = runUkit(['mission', 'plan', 'evidence', 'regression', 'ev-1', 'summary of the row 100 proof', '--session', 's1'], { cwd: root, home });
  assert.equal(ev.status, 0, `CLI evidence failed: ${(ev.stderr || ev.stdout).slice(-300)}`);
  const rows = eventsOfKind(root, missionId, ['evidence.add']).filter((e) => e.data?.ref === 'ev-1');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.kind, 'regression');
  assert.equal(rows[0].data.ok, true);
  assert.deepEqual(rows[0].data.by, { session: 's1', generation: acq.generation }, `producer stamp: ${JSON.stringify(rows[0].data.by)}`);
  // dispatch rows carry the host engine that launched them
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'omp' })).ok, true);
  const disp = eventsOfKind(root, missionId, ['dispatch']).at(-1);
  assert.equal(disp.engine, 'omp');
  assert.equal(disp.data.host, 'omp');
  // engineOf: explicit-but-unknown short-circuits to unknown; a single omp marker resolves omp; never guess
  assert.equal(engineOf({ UKIT_HOST: 'banana' }), 'unknown');
  assert.equal(engineOf({ OMP_SESSION_ID: 'sess' }), 'omp');
  assert.equal(engineOf({}), 'unknown');
  // producerOf: canonical producer stamp — 12-hex session digest, generation only when held, bounded command
  const p = producerOf({ sessionKey: 's1', controllerGeneration: acq.generation, command: 'mission verify all' });
  assert.equal(p.session, crypto.createHash('sha256').update('s1').digest('hex').slice(0, 12), 'the raw session key is never persisted, only its 12-hex digest');
  assert.equal(p.generation, acq.generation);
  assert.equal(p.command, 'mission verify all');
  assert.ok(typeof p.engine === 'string' && p.engine.length > 0);
  const pNoLease = producerOf({ sessionKey: 's1' });
  assert.equal(pNoLease.generation, undefined, 'generation binds only when a lease is held');
  // bindFiles on REAL files: sha1 hashes match a recompute; only the modified file goes stale
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.js'), 'alpha\n');
  fs.writeFileSync(path.join(root, 'src/b.js'), 'beta\n');
  const bound = bindFiles(root, ['src/a.js', 'src/b.js', 'src/a.js']);
  assert.deepEqual(bound.files, ['src/a.js', 'src/b.js'], 'binding dedupes and bounds the file list');
  assert.equal(bound.hashes['src/a.js'], crypto.createHash('sha1').update(fs.readFileSync(path.join(root, 'src/a.js'))).digest('hex'));
  const envNow = { platform: process.platform, arch: process.arch };
  assert.equal(evidenceStale(root, { files: bound.files, hashes: bound.hashes, env: envNow }, candidateOf(root), envNow), null, 'same env + unmodified files = not stale');
  fs.writeFileSync(path.join(root, 'src/b.js'), 'beta changed\n');
  assert.deepEqual(staleFiles(root, { files: bound.files, hashes: bound.hashes }), ['src/b.js'], 'only the modified file is named stale');
  assert.deepEqual(evidenceStale(root, { files: bound.files, hashes: bound.hashes, env: { platform: 'win32', arch: 'x64' } }, candidateOf(root), envNow), { reason: 'environment-changed', files: [] }, 'an env change stales the proof without touching any file');
});

// --- row 121 — worker assignment identity + nested/background inheritance
it(title('121', SENTENCES['121'], 'driven: real plan-dispatch + goal drives — the reserving attempt identity is the worker assignment on the canonical record, a nested launch carries BOTH its parent agent and subagent type on the slot row, and background dispatch and shell jobs land plan job.start rows keyed by their host ids'), { timeout: 300_000 }, async () => {
  expectRowIdentity('121');
  const { root } = missionProject('b46l2-121');
  writeResumableStageConfig(root);
  const rec = decompositionRecord('T-b46-121', [
    { id: 'T-b46-121.1', title: 'worker slice', deps: [] },
    { id: 'T-b46-121.2', title: 'review slice', deps: ['T-b46-121.1'] },
  ]);
  assert.equal((await writeResumableRun(root, rec, { config: { continuity: { resumableRun: { stage: 'on' } } } })).ok, true);
  const started = await dispatchSubtask(root, 'T-b46-121.1', { prompt: '[ukit-subtask T-b46-121.1] worker slice' }, { toolUseId: 'w1', sessionId: 's-worker' });
  assert.equal(started.ok, true);
  assert.equal(started.tracked, true);
  const after = (await readResumableRun(root, { taskId: 'T-b46-121' })).record;
  const dec = after.decisions.find((x) => x.type === 'decomposition');
  assert.deepEqual(dec.attempts['T-b46-121.1'], { toolUseId: 'w1', sessionId: 's-worker' }, 'the reserving attempt is the worker assignment');
  assert.deepEqual(dec.running, ['T-b46-121.1']);
  const { missionId: mid } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 's1', toolUseId: 'n1', engine: 'claude-code', subagentType: 'code-reviewer', parentAgent: 'agent-lead' })).ok, true);
  const nested = eventsOfKind(root, mid, ['dispatch']).filter((e) => e.data?.toolUseId === 'n1').at(-1);
  assert.equal(nested.data.subagentType, 'code-reviewer', 'the slot row names the nested agent type');
  assert.equal(nested.data.parentAgent, 'agent-lead', 'the slot row names the parent agent (nested inheritance)');
  const bg = await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 's1', toolUseId: 'bg-test-1', engine: 'codex', background: true, description: 'row 121 background agent' });
  assert.equal(bg.ok, true);
  assert.equal(bg.jobStarted, true);
  const bgJob = eventsOfKind(root, mid, ['job.start']).find((e) => e.data?.jobId === 'dispatch-bg-test-1');
  assert.ok(bgJob, 'the background dispatch has its plan job');
  assert.equal(bgJob.data.hostId, 'bg-test-1');
  const js = await jobStart({ projectRoot: root, missionId: mid, sessionKey: 's1', taskId: 'sh-test-1', command: 'echo row-121' });
  assert.equal(js.ok, true, `shell jobStart refused: ${JSON.stringify(js)}`);
  assert.equal(js.goalId, goalStatus(root, mid, 's1').goalId, 'the shell job attaches to the session goal');
  const shJob = eventsOfKind(root, mid, ['job.start']).find((e) => e.data?.jobId === 'bash-sh-test-1');
  assert.ok(shJob, 'the shell job has its plan job keyed by the host task id');
  assert.equal(shJob.data.hostId, 'sh-test-1');
  const goalJob = eventsOfKind(root, mid, ['goal.job']).find((e) => e.data?.taskId === 'sh-test-1');
  assert.ok(goalJob, 'the shell job is goal work');
  assert.equal(goalJob.data.kind, 'bash');
});

// --- row 141 — job liveness from real child processes; settle, success and stop semantics
it(title('141', SENTENCES['141'], 'driven: real spawned child processes — a live pid reads alive, a killed pid is settled failed by reconcile with a job.end row, a genuine completion reports success, and an owner-stopped job end records the cancelled disposition while keeping the genuine result'), { timeout: 300_000 }, async () => {
  expectRowIdentity('141');
  const { root } = missionProject('b46l2-141');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex' })).ok, true);
  // sh-1: a REAL live child process -> alive; kill it -> reconcile settles it failed
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120_000)'], { stdio: 'ignore' });
  const js1 = await jobStart({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-1', command: 'node sleeper', pid: child.pid });
  assert.equal(js1.ok, true, `jobStart failed: ${JSON.stringify(js1)}`);
  await new Promise((r) => setTimeout(r, 150));
  const live = jobLiveness({ projectRoot: root, missionId, sessionKey: 's1' }).find((j) => j.taskId === 'sh-1');
  assert.equal(live.liveness, 'alive', `liveness of the live pid: ${JSON.stringify(live)}`);
  assert.equal(live.pid, child.pid);
  const gone = new Promise((r) => { child.once('exit', r); }); child.kill('SIGKILL'); await gone;
  const settled = await reconcileJobs({ projectRoot: root, missionId, sessionKey: 's1' });
  const s1row = settled.find((j) => j.taskId === 'sh-1');
  assert.equal(s1row.settled, true, `reconcile must settle the provably dead job: ${JSON.stringify(s1row)}`);
  const end1 = eventsOfKind(root, missionId, ['job.end']).find((e) => e.data?.jobId === 'bash-sh-1');
  assert.ok(end1, 'the settled job has a job.end row');
  assert.equal(end1.data.outcome, 'failure', 'a provably dead job settles failed — silence never counts as success');
  // sh-2: genuine completion -> success
  assert.equal((await jobStart({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-2', command: 'echo done' })).ok, true);
  assert.equal((await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-2', status: 'completed' })).ok, true);
  const end2 = eventsOfKind(root, missionId, ['job.end']).find((e) => e.data?.jobId === 'bash-sh-2');
  assert.equal(end2.data.outcome, 'success');
  // sh-3: owner STOP, then a genuine completion end -> cancelled disposition, reported result kept
  assert.equal((await jobStart({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-3', command: 'echo later' })).ok, true);
  const stop = await stopGoal({ projectRoot: root, missionId, sessionKey: 's1' });
  assert.equal(stop.ok, true, `stopGoal failed: ${JSON.stringify(stop)}`);
  assert.equal((await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-3', status: 'completed' })).ok, true);
  const end3 = eventsOfKind(root, missionId, ['job.end']).find((e) => e.data?.jobId === 'bash-sh-3');
  assert.equal(end3.data.outcome, 'cancelled', 'the owner-stopped job records the cancelled disposition');
  assert.equal(end3.data.reported, 'success', 'the genuine host result is kept as evidence, never as authority to continue');
});

// --- row 161 — nextStep walks the whole plan lifecycle; checkpoint persists the folded state
it(title('161', SENTENCES['161'], 'driven: real plan.mjs/checkpoint.mjs drive — nextStep walks milestone start -> await-job -> blocked -> (clear, job end, milestone done) -> next milestone -> terminal complete, and the checkpoint persists the folded plan state (milestone statuses + next kind)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('161');
  const { root } = missionProject('b46l2-161');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  assert.equal((await setPlan({ projectRoot: root, missionId, objective: 'b46 row 161 objective', milestones: [{ id: 'm1', title: 'first' }, { id: 'm2', title: 'second', after: ['m1'] }] })).ok, true);
  let n = nextStep(readPlan(root, missionId));
  assert.equal(n.kind, 'milestone', JSON.stringify(n));
  assert.equal(n.milestone, 'm1', 'the first eligible milestone is next');
  assert.match(n.action, /m1/);
  // a running job gating m1 parks the plan: await-job
  assert.equal((await startJob({ projectRoot: root, missionId, jobId: 'j1', kind: 'local-build', key: 'k', hostId: 'h1', blocks: 'm1' })).ok, true);
  n = nextStep(readPlan(root, missionId));
  assert.equal(n.kind, 'await-job', JSON.stringify(n));
  assert.equal(n.jobs.length, 1);
  assert.equal(n.jobs[0].jobId, 'j1');
  // a global blocker (no milestone) blocks everything
  assert.equal((await setPlanBlocker({ projectRoot: root, missionId, id: 'b1', cause: 'release gate unmet' })).ok, true);
  n = nextStep(readPlan(root, missionId));
  assert.equal(n.kind, 'blocked', JSON.stringify(n));
  assert.equal(n.blockers.length, 1);
  // clear -> end the job -> m1 done -> the dependent m2 becomes eligible
  assert.equal((await clearPlanBlocker({ projectRoot: root, missionId, id: 'b1' })).ok, true);
  assert.equal((await endJob({ projectRoot: root, missionId, jobId: 'j1', outcome: 'success' })).ok, true);
  assert.equal((await updateMilestone({ projectRoot: root, missionId, id: 'm1', status: 'done' })).ok, true);
  n = nextStep(readPlan(root, missionId));
  assert.equal(n.kind, 'milestone', JSON.stringify(n));
  assert.equal(n.milestone, 'm2', 'the after-m1 milestone becomes eligible only once m1 is done');
  assert.equal((await updateMilestone({ projectRoot: root, missionId, id: 'm2', status: 'done' })).ok, true);
  n = nextStep(readPlan(root, missionId));
  assert.deepEqual(n, { kind: 'complete' }, 'all milestones done is terminal');
  // the checkpoint persists the folded plan state for the next caller
  await writeCheckpoint({ projectRoot: root, missionId, trigger: 'row-161' });
  const cp = latestCheckpoint(root, missionId);
  assert.ok(cp, 'a checkpoint file exists');
  const statuses = Object.fromEntries(cp.plan.milestones.map((m) => [m.id, m.status]));
  assert.equal(statuses.m1, 'done');
  assert.equal(statuses.m2, 'done');
  assert.equal(cp.plan.next, 'complete');
});
