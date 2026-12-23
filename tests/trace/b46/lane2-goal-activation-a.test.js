// @test-serial: it compares measured times
// Batch 46 lane 2 — file A of 2 — TEST rows (class=test) V5-02:041/061/068/070/071/073/078/079/080/088.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry points the plan
// design names (.claude/ukit/runtime/mission/{goal,controller,checkpoint,evidence}.mjs,
// dispatch-record.mjs + plan-dispatch.mjs, and src/cli/commands/mission.js through real bin/ukit
// child drives over temp project roots + temp HOMEs) and asserts every operative clause of the
// master sentence on the real run output. No registry/publish dependence.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity,
  missionProject, missionOf, eventsOf, eventsOfKind, writeResumableStageConfig, decompositionRecord,
  snapshotTree, treeDiff, teardownSharedDrives,
  runUkit, runUkitConcurrent, hrNs, hrMs, median, ROOT,
  ensureMission, goalStatus, dispatchStart, dispatchEnd, jobStart, jobEnd, recordGoalWork, closeGoal,
  acquireController, releaseController, controllerStatus,
  dispatchSubtask, completeSubtask, subtaskBudgetAdvice,
  writeResumableRun, readResumableRun, resumableRunPath,
  appendDispatchRecord, readDispatchRecords,
  missionDir,
} from './helpers-lane2.js';

afterEach(() => { teardownSharedDrives(); });

const CLI_CAPTURE = (root, home, text, session) => runUkit(['mission', 'capture', text, '--session', session], { cwd: root, home });
const CLI_DISPATCH = (root, home, args, session) => runUkit(['mission', 'dispatch', ...args, '--session', session], { cwd: root, home });

// --- V5-02:041 — task admission and owner-side dispatch: implementation + expected effect
it(title('041', SENTENCES['041'], 'driven: real installed CLI child drives — mission capture (admission of the owner prompt), first dispatch activates the goal (normal entry), an overlapping second dispatch is REFUSED by admission, all read back from the real event log'), { timeout: 300_000 }, async () => {
  expectRowIdentity('041');
  const { root, home } = missionProject('b46l2-041');
  // task admission: the owner prompt is admitted into a real mission with a ready task
  const cap = CLI_CAPTURE(root, home, 'b46 row 041 admission probe prompt with a concrete goal', 's1');
  assert.equal(cap.status, 0, `capture failed: ${(cap.stderr || cap.stdout).slice(-300)}`);
  assert.match(cap.stdout, /prompt captured/);
  const mid = missionOf(root);
  const prompts = eventsOfKind(root, mid, ['prompt']);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].data.origin, 'user');
  assert.equal(prompts[0].sessionKey, 's1');
  // the prompt TEXT lives in the journal rows (the event carries only origin + textSha256);
  // the store's jsonl writer appends the .jsonl suffix to the journal base name
  const journalPath = path.join(missionDir(root, mid), 'journal.jsonl');
  const jour = fs.readFileSync(journalPath, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    .find((r) => r.origin === 'user' && String(r.text || '').includes('041 admission probe'));
  assert.ok(jour, 'the owner work order is in the mission journal');
  assert.equal(prompts[0].data.textSha256, jour.textSha256, 'the admitted prompt event receipts the exact owner work order');
  // normal entry: NO goal exists before the first dispatch — the goal starts at the first admitted dispatch
  assert.equal(goalStatus(root, mid, 's1'), null, 'no goal before any dispatch (normal entry, not eager activation)');
  const start = CLI_DISPATCH(root, home, ['start', 'd1', 'owns src/owned.js for the row 041 drive', '--files', 'src/owned.js'], 's1');
  assert.equal(start.status, 0, `dispatch start failed: ${(start.stderr || start.stdout).slice(-300)}`);
  assert.match(start.stdout, /dispatch d1 on goal G-/);
  assert.match(start.stdout, /\(goal activated\)/);
  const st = goalStatus(root, mid, 's1');
  assert.ok(st && st.goalId, 'first admitted dispatch activated the goal');
  assert.match(st.goalId, /^G-/);
  assert.equal(st.dispatches.length, 1);
  const row = st.dispatches[0];
  assert.equal(row.toolUseId, 'd1');
  assert.equal(row.status, 'running', 'an admitted dispatch reserves its slot as running');
  assert.deepEqual(row.files, ['src/owned.js']);
  assert.equal(row.goalId, st.goalId, 'the dispatch is bound to the activated goal');
  // owner-side dispatch: the event log attributes the slot to the dispatching owner session
  const dispEvents = eventsOfKind(root, mid, ['dispatch']).filter((e) => e.data?.toolUseId === 'd1');
  assert.equal(dispEvents.length, 1);
  assert.equal(dispEvents[0].sessionKey, 's1');
  // admission eligibility effect: an overlapping second dispatch for the same file is REFUSED
  const second = CLI_DISPATCH(root, home, ['start', 'd2', 'overlaps src/owned.js', '--files', 'src/owned.js'], 's1');
  assert.equal(second.status, 1, 'an ineligible dispatch must be refused, not admitted');
  assert.match(second.stdout, /REFUSED/);
  const st2 = goalStatus(root, mid, 's1');
  const refused = st2.dispatches.find((d) => d.toolUseId === 'd2');
  assert.ok(refused, 'the refused attempt is still recorded (never silent)');
  assert.equal(refused.status, 'killed');
  assert.equal(refused.endReason, 'file-conflict', 'the refusal names why admission failed');
  // the owner naming rides the dispatch.end row of the real log (the fold keeps reason on the row, owner on the event)
  const refusedEnd = eventsOfKind(root, mid, ['dispatch.end']).filter((e) => e.data?.toolUseId === 'd2').at(-1);
  assert.ok(refusedEnd, 'the refusal is receipted as a dispatch.end row');
  assert.equal(refusedEnd.data.owner, 'd1', 'it names the running owner that holds the file');
  assert.equal(refusedEnd.data.file, 'src/owned.js', 'it names the contended file');
  // the refused attempt holds no slot: only d1 is running
  assert.equal(st2.dispatches.filter((d) => d.status === 'running').length, 1);
});

// --- V5-02:061 — atomic first dispatch: ownership, Goal binding, operation reservation
it(title('061', SENTENCES['061'], 'driven: real concurrent CLI children racing one dispatch id (exactly one reservation), CLI reuse-of-ended-id refusal, and a module-level cap drive showing the reserved slot refuses a second operation'), { timeout: 300_000 }, async () => {
  expectRowIdentity('061');
  const { root, home } = missionProject('b46l2-061');
  assert.equal(CLI_CAPTURE(root, home, 'b46 row 061 atomic dispatch probe prompt', 's1').status, 0);
  const mid = missionOf(root);
  // operation reservation is ATOMIC: two real CLI children racing the same tool-use id collapse to ONE reservation
  const racers = await runUkitConcurrent([
    ['mission', 'dispatch', 'start', 'cc1', 'concurrent racer one', '--session', 's1'],
    ['mission', 'dispatch', 'start', 'cc1', 'concurrent racer two', '--session', 's1'],
  ], { cwd: root, home });
  for (const r of racers) assert.equal(r.status, 0, `racer failed: ${(r.stderr || r.stdout).slice(-200)}`);
  const cc1 = eventsOfKind(root, mid, ['dispatch']).filter((e) => e.data?.toolUseId === 'cc1');
  assert.equal(cc1.length, 1, `the race must land exactly one reservation event (got ${cc1.length})`);
  const stR = goalStatus(root, mid, 's1');
  assert.equal(stR.dispatches.filter((d) => d.toolUseId === 'cc1').length, 1, 'one reserved slot, not two');
  assert.equal(stR.dispatches[0].status, 'running');
  // task ownership + Goal binding: the reservation names its owning session and its goal
  assert.equal(cc1[0].sessionKey, 's1');
  const goalId = stR.goalId;
  assert.equal(cc1[0].data.goalId, goalId);
  assert.equal(cc1[0].data.startedAt > 0, true, 'the reservation records its start (slot held from now)');
  // the reservation survives the end: a used id can never be reserved again by the installed CLI
  assert.equal(CLI_DISPATCH(root, home, ['end', 'cc1', 'completed'], 's1').status, 0);
  const reuse = CLI_DISPATCH(root, home, ['start', 'cc1', 'reuse of an ended id'], 's1');
  assert.equal(reuse.status, 1);
  assert.match(reuse.stdout, /already used \(completed\)/);
  // module-level admission of the reserved-slot effect: cap 1 leaves no slot for a second operation
  const first = await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 's1', toolUseId: 'm1', cap: 1, engine: 'codex' });
  assert.equal(first.ok, true);
  assert.equal(first.goalId, goalStatus(root, mid, 's1').goalId, 'Goal binding on the module surface too');
  const over = await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 's1', toolUseId: 'm2', cap: 1, engine: 'codex' });
  assert.equal(over.ok, true, 'the call itself is answered, but the operation is not admitted');
  assert.equal(over.overCap, true);
  assert.equal(over.running, 1);
  assert.equal(over.cap, 1);
  const overRow = goalStatus(root, mid, 's1').dispatches.find((d) => d.toolUseId === 'm2');
  assert.equal(overRow.status, 'killed');
  assert.equal(overRow.endReason, 'over-cap', 'the refused operation is closed at once so it holds no slot');
});

// --- V5-02:068 — atomic first dispatch owner keeps canonical state; other roles scoped evidence
it(title('068', SENTENCES['068'], 'driven: real plan-dispatch drives over a stored decomposition record — the reserving attempt owns completion, a foreign attempt is refused without touching canonical state, and the advisory budget advice stays scoped (no canonical write)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('068');
  const { root } = missionProject('b46l2-068');
  writeResumableStageConfig(root);
  const rec = decompositionRecord('T-b46-068', [
    { id: 'T-b46-068.1', title: 'worker slice owned by w1', deps: [] },
    { id: 'T-b46-068.2', title: 'dependent slice', deps: ['T-b46-068.1'] },
  ]);
  const written = await writeResumableRun(root, rec, { config: { continuity: { resumableRun: { stage: 'on' } } } });
  assert.equal(written.ok, true, `record write failed: ${JSON.stringify(written)}`);
  // the owner reserves the operation: its attempt identity is recorded in canonical state
  const started = await dispatchSubtask(root, 'T-b46-068.1', { prompt: '[ukit-subtask T-b46-068.1] worker slice' }, { toolUseId: 'w1', sessionId: 's-owner' });
  assert.equal(started.ok, true, `dispatch refused: ${JSON.stringify(started)}`);
  assert.equal(started.tracked, true);
  assert.ok(started.budget && typeof started.budget.role === 'string', 'the dispatch carries advisory budget evidence');
  const afterStart = (await readResumableRun(root, { taskId: 'T-b46-068' })).record;
  const dec = afterStart.decisions.find((d) => d.type === 'decomposition');
  assert.deepEqual(dec.attempts['T-b46-068.1'], { toolUseId: 'w1', sessionId: 's-owner' }, 'canonical state records the owning attempt');
  assert.deepEqual(dec.running, ['T-b46-068.1']);
  // a foreign role CANNOT mutate canonical state: its completion is refused, record untouched
  const foreign = await completeSubtask(root, 'T-b46-068.1', { success: true, toolUseId: 'w9', sessionId: 's-foreign' });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.reason, 'attempt-mismatch');
  const afterForeign = (await readResumableRun(root, { taskId: 'T-b46-068' })).record;
  const decForeign = afterForeign.decisions.find((d) => d.type === 'decomposition');
  assert.deepEqual(decForeign.running, ['T-b46-068.1'], 'foreign completion moved nothing out of running');
  assert.deepEqual(decForeign.attempts, dec.attempts, 'foreign role did not rewrite the owner attempt');
  assert.deepEqual(decForeign.done, [], 'foreign role did not mark the slice done');
  // other roles still contribute SCOPED evidence: the advisory budget verdict is computed for a role
  // without writing anything canonical
  const advice = subtaskBudgetAdvice(decForeign.tasks[0], { subagent_type: 'feature-implementer', prompt: '[ukit-subtask T-b46-068.2] x' });
  assert.ok(advice && typeof advice === 'object' && typeof advice.role === 'string' && advice.role.length > 0, 'scoped budget evidence names the role it was computed for');
  const beforeAdvice = fs.readFileSync(resumableRunPath(root, 'T-b46-068'), 'utf8');
  void subtaskBudgetAdvice(decForeign.tasks[1], { subagent_type: 'code-reviewer' });
  assert.equal(fs.readFileSync(resumableRunPath(root, 'T-b46-068'), 'utf8'), beforeAdvice, 'advisory evidence writes nothing canonical');
  // the owner completes its own operation: canonical state advances
  const ownerDone = await completeSubtask(root, 'T-b46-068.1', { success: true, toolUseId: 'w1', sessionId: 's-owner' });
  assert.equal(ownerDone.ok, true, `owner completion refused: ${JSON.stringify(ownerDone)}`);
  const afterDone = (await readResumableRun(root, { taskId: 'T-b46-068' })).record;
  const decDone = afterDone.decisions.find((d) => d.type === 'decomposition');
  assert.deepEqual(decDone.done, ['T-b46-068.1']);
  assert.deepEqual(decDone.running, [], 'the owner attempt is released from running on completion');
  assert.equal(decDone.attempts['T-b46-068.1'], undefined, 'the completed attempt no longer holds the reservation');
});

// --- V5-02:070 — dependencies resolved BEFORE ownership/binding/reservation acts
it(title('070', SENTENCES['070'], 'driven: real plan-dispatch dependency gate (deps-pending refusal names the missing prerequisite, then admits after it resolves) and the controller-lease prerequisite (dispatch refuses while a foreign lease is held, works once released)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('070');
  const { root } = missionProject('b46l2-070a');
  writeResumableStageConfig(root);
  const rec = decompositionRecord('T-b46-070', [
    { id: 'T-b46-070.1', title: 'prerequisite slice', deps: [] },
    { id: 'T-b46-070.2', title: 'gated slice', deps: ['T-b46-070.1'] },
  ]);
  assert.equal((await writeResumableRun(root, rec, { config: { continuity: { resumableRun: { stage: 'on' } } } })).ok, true);
  // the dependency is named BEFORE any ownership is granted: the gated slice refuses with its missing prerequisite
  const gated = await dispatchSubtask(root, 'T-b46-070.2', null, { toolUseId: 'w2', sessionId: 's1' });
  assert.equal(gated.ok, false);
  assert.equal(gated.reason, 'deps-pending');
  assert.deepEqual(gated.missing, ['T-b46-070.1'], 'the refusal names exactly which prerequisite is unresolved');
  const midGate = (await readResumableRun(root, { taskId: 'T-b46-070' })).record;
  assert.deepEqual(midGate.decisions.find((d) => d.type === 'decomposition').running, [], 'no reservation while the prerequisite stands');
  // prerequisite resolves -> the same reservation is now admitted
  assert.equal((await dispatchSubtask(root, 'T-b46-070.1', null, { toolUseId: 'w1', sessionId: 's1' })).ok, true);
  assert.equal((await completeSubtask(root, 'T-b46-070.1', { success: true, toolUseId: 'w1', sessionId: 's1' })).ok, true);
  const admitted = await dispatchSubtask(root, 'T-b46-070.2', null, { toolUseId: 'w2', sessionId: 's1' });
  assert.equal(admitted.ok, true, `gated slice still refused after its prerequisite resolved: ${JSON.stringify(admitted)}`);
  assert.equal(admitted.tracked, true);
  // second prerequisite family (Goal dispatch): a foreign controller lease defers admission until released
  const { root: groot } = missionProject('b46l2-070b');
  await ensureMission({ projectRoot: groot, sessionKey: 'sA' });
  const gmid = missionOf(groot);
  const acq = await acquireController({ projectRoot: groot, missionId: gmid, sessionKey: 'sA' });
  assert.equal(acq.ok, true, `controller acquire failed: ${JSON.stringify(acq)}`);
  assert.equal(controllerStatus(groot, gmid).held, true, 'the lease is visible to the admission gate');
  const deferred = await dispatchStart({ projectRoot: groot, missionId: gmid, sessionKey: 'sB', toolUseId: 'p1', engine: 'codex' });
  assert.equal(deferred.ok, false, 'a foreign lease defers the dispatch');
  assert.equal(deferred.reason, 'controller-held');
  assert.equal(deferred.controllerHeld, true);
  const rel = await releaseController({ projectRoot: groot, missionId: gmid, sessionKey: 'sA' });
  assert.equal(rel.ok, true, `release failed: ${JSON.stringify(rel)}`);
  const admittedStart = await dispatchStart({ projectRoot: groot, missionId: gmid, sessionKey: 'sB', toolUseId: 'p1', engine: 'codex' });
  assert.equal(admittedStart.ok, true, `dispatch still refused after the prerequisite resolved: ${JSON.stringify(admittedStart)}`);
  assert.equal(admittedStart.activated, true, 'the deferred start activates the caller goal once admitted');
});

// --- V5-02:071 — caching/config/abstraction decided by ACTUAL measured workflow impact
it(title('071', SENTENCES['071'], 'driven: real measured workflow over a ~360-event mission log — the shipped goal fold cache measured warm vs full rebuild (median wall ms, identical folded view) and the mission dir checked for speculative extra caches'), { timeout: 300_000 }, async () => {
  expectRowIdentity('071');
  const { root } = missionProject('b46l2-071');
  await ensureMission({ projectRoot: root, sessionKey: 's1' });
  const mid = missionOf(root);
  // build a REAL event log through the real entry points: 60 dispatch slots + ends + 240 work records
  for (let i = 0; i < 60; i += 1) {
    const s = await dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 's1', toolUseId: `dm${i}`, engine: 'codex', description: `measured dispatch ${i}` });
    assert.equal(s.ok, true, `dispatch ${i} failed: ${JSON.stringify(s)}`);
    const e = await dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: `dm${i}`, status: 'completed', sessionKey: 's1' });
    assert.equal(e.ok, true);
    for (let k = 0; k < 4; k += 1) {
      const w = await recordGoalWork({ projectRoot: root, sessionKey: 's1', work: { kind: 'sol', stage: 'advise', outcome: 'ok', counts: { calls: 1 }, ref: `r-${i}-${k}` } });
      assert.equal(w.ok, true, `work ${i}/${k} failed: ${JSON.stringify(w)}`);
    }
  }
  const view = goalStatus(root, mid, 's1');
  assert.equal(view.dispatches.length, 60);
  assert.equal(view.workTotal, 240, 'every work record is accounted (workTotal)');
  assert.equal(view.work.length, 50, 'the fold keeps the bounded recent window (WORK_KEEP)');
  // MEASURED workflow impact of the ONE shipped abstraction (the goal fold cache):
  // warm cached read vs full log rebuild, medians over real runs.
  void goalStatus(root, mid, 's1'); // warm the shipped cache once before measuring
  const warmRuns = []; const fullRuns = [];
  for (let i = 0; i < 9; i += 1) {
    let t = hrNs(); const warm = goalStatus(root, mid, 's1'); warmRuns.push(hrMs(t));
    // sessionKey null is the full-rebuild path: every call re-reads and re-folds the whole goal event log
    t = hrNs(); const full = goalStatus(root, mid, null); fullRuns.push(hrMs(t));
    assert.deepEqual(warm, full, 'cached fold and full rebuild must fold the SAME view');
  }
  const warmMedian = median(warmRuns);
  const fullMedian = median(fullRuns);
  assert.ok(warmMedian < fullMedian, `the cache must pay for itself on the real log: warm median ${warmMedian} ms vs full median ${fullMedian} ms`);
  console.log(`[b46-lane2:071] measured fold medians over the real log: warm ${warmMedian} ms vs full rebuild ${fullMedian} ms (warm runs ${warmRuns.join(',')}, full runs ${fullRuns.join(',')})`);
  // no speculative extra caching/config artifact: the mission dir holds only the store's own docs
  const known = new Set(['events.jsonl', 'journal.jsonl', 'meta.json', 'graph.json', 'bindings.json', 'language.json', 'goal-fold.json', 'plan-fold.json', 'claims', 'checkpoints']);
  for (const name of fs.readdirSync(missionDir(root, mid))) {
    assert.ok(known.has(name), `unexpected artifact outside the store's own docs: ${name}`);
  }
  assert.ok(fs.existsSync(path.join(missionDir(root, mid), 'goal-fold.json')), 'the fold cache is the shipped goal-fold.json');
});

// --- V5-02:073 — the sole owning component of the persistent dispatch effect
it(title('073', SENTENCES['073'], 'driven: behavioral foreign-session write refusal on the live effect + code evidence that the reservation/effect rows are appended only inside goal.mjs (single ownership site; plan-dispatch and controller never write mission events)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('073');
  const { root } = missionProject('b46l2-073');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  const started = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex' });
  assert.equal(started.ok, true);
  // other roles cannot write the persistent effect: a foreign session's end is refused and names the owner
  const foreign = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'failed', sessionKey: 's-other' });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.reason, 'foreign-dispatch');
  assert.equal(foreign.ownerSession, 's1');
  assert.equal(goalStatus(root, missionId, 's1').dispatches[0].status, 'running', 'the refused writer changed nothing');
  // code evidence: the reservation row has ONE append site (goal.mjs dispatchStart), the end row two, both in goal.mjs
  const goalSrc = fs.readFileSync(path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'), 'utf8');
  const countOf = (needle) => goalSrc.split(needle).length - 1;
  assert.equal(countOf("batch.push({ kind: 'dispatch'"), 1, 'exactly one site appends the dispatch reservation row');
  assert.equal(countOf("kind: 'dispatch.end'"), 2, 'the end effect is written only inside goal.mjs (start-time refusal + dispatchEnd)');
  assert.equal(countOf("kind: 'dispatch.async'"), 1, 'the async-launch effect is written only inside goal.mjs');
  for (const other of [['plan-dispatch.mjs', 'plan-dispatch.mjs'], ['controller.mjs', path.join('mission', 'controller.mjs')], ['checkpoint.mjs', path.join('mission', 'checkpoint.mjs')]]) {
    const src = fs.readFileSync(path.join(ROOT, '.claude', 'ukit', 'runtime', other[1]), 'utf8');
    assert.equal((src.split('appendEvent').length - 1), 0, `${other[0]} must not write mission events (sole owner is goal.mjs)`);
  }
  // the dispatch slot record also lives only in the mission store (no parallel persistent effect)
  const rec = await appendDispatchRecord(root, { ts: Date.now(), kind: 'dispatch', requestKey: 'b46-073', lane: 'handoff', requestedTier: 'code' });
  assert.equal(rec, true);
  const rows = await readDispatchRecords(root);
  assert.equal(rows.filter((r) => r.requestKey === 'b46-073').length, 1, 'the advisory dispatch-record lane is a separate bounded JSONL, not a second mission store');
  const dispRow = eventsOfKind(root, missionId, ['dispatch']).filter((e) => e.data?.toolUseId === 'd1');
  assert.equal(dispRow.length, 1, 'the canonical reservation stays in the single mission event log');
});

// --- V5-02:078 — verified result or precise outstanding prerequisite handed to the next caller
it(title('078', SENTENCES['078'], 'driven: real goal.mjs drives — a completed dispatch hands its verified result (status/endedAt/observedModel) through goalStatus, and refused/blocked starts hand precise prerequisites (route-blocked, file-conflict owner, route cooldown until)'), { timeout: 300_000 }, async () => {
  expectRowIdentity('078');
  const { root } = missionProject('b46l2-078');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  // verified result handed on: completed status, end time and the host-observed model are readable by the next caller
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex', model: 'requested-model' })).ok, true);
  const end1 = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'completed', sessionKey: 's1', observedModel: 'gpt-6-luna' });
  assert.equal(end1.ok, true);
  const d1 = goalStatus(root, missionId, 's1').dispatches.find((d) => d.toolUseId === 'd1');
  assert.equal(d1.status, 'completed');
  assert.ok(Number.isFinite(d1.endedAt) && d1.endedAt > 0, 'the end time is part of the handed-off result');
  assert.equal(d1.observedModel, 'gpt-6-luna', 'the effective model the host reported is handed on (not the requested one)');
  assert.equal(d1.model, 'requested-model', 'the row also carries what was requested');
  // precise outstanding prerequisite 1: no eligible route -> the row names route-blocked
  const blocked = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd2', engine: 'codex', routeBlocked: { preferred: 'lite', reason: 'no-eligible-worker' } });
  assert.equal(blocked.ok, true);
  assert.equal(blocked.routeBlocked, true);
  const d2 = goalStatus(root, missionId, 's1').dispatches.find((d) => d.toolUseId === 'd2');
  assert.equal(d2.status, 'killed');
  assert.equal(d2.endReason, 'route-blocked', 'the next caller reads WHY no work started');
  // precise outstanding prerequisite 2: a file conflict names the owning dispatch and the file
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd0', engine: 'codex', files: ['src/gate.js'] })).ok, true);
  const conflicted = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd3', engine: 'codex', files: ['src/gate.js'] });
  assert.equal(conflicted.fileConflict, true);
  assert.equal(conflicted.owner, 'd0');
  assert.equal(conflicted.file, 'src/gate.js');
  const d3 = goalStatus(root, missionId, 's1').dispatches.find((d) => d.toolUseId === 'd3');
  assert.equal(d3.endReason, 'file-conflict');
  // precise outstanding prerequisite 3: a failed tier hands the cooldown window to the next caller
  assert.equal((await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd4', engine: 'codex', tier: 'lite' })).ok, true);
  const before = Date.now();
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd4', status: 'failed', sessionKey: 's1', resultText: 'rate limit exceeded (429)' })).ok, true);
  const un = eventsOfKind(root, missionId, ['route.unavailable']);
  assert.equal(un.length, 1, 'the route state is recorded as a first-class event for the next caller');
  assert.equal(un[0].data.tier, 'lite');
  assert.equal(un[0].data.reason, 'capacity');
  assert.ok(un[0].data.until > before, 'the prerequisite carries a concrete retry-at time');
  // the next real caller consumes all of it through the same read API
  const next = goalStatus(root, missionId, 's1');
  assert.equal(next.dispatches.find((d) => d.toolUseId === 'd0').status, 'running', 'the still-running d0 is the open work the next caller must respect');
  assert.equal(next.dispatches.find((d) => d.toolUseId === 'd1').status, 'completed');
});

// --- V5-02:079 — installed entry point trace to the owning caller
it(title('079', SENTENCES['079'], 'driven: real bin/ukit child drives from a temp consumer project — start traces to the owning caller (goal + session attribution in the log), a foreign end is refused naming the owning session, and the owner end lands through the same entry point'), { timeout: 300_000 }, async () => {
  expectRowIdentity('079');
  const { root, home } = missionProject('b46l2-079');
  assert.equal(CLI_CAPTURE(root, home, 'b46 row 079 installed entry trace probe prompt', 's1').status, 0);
  const mid = missionOf(root);
  // the package entry point (bin/ukit) reaches the owning caller: the reservation is attributed to s1
  const start = CLI_DISPATCH(root, home, ['start', 'd1', 'brief driven through the installed CLI'], 's1');
  assert.equal(start.status, 0, `CLI dispatch failed: ${(start.stderr || start.stdout).slice(-300)}`);
  assert.match(start.stdout, /dispatch d1 on goal G-/);
  const row = eventsOfKind(root, mid, ['dispatch']).filter((e) => e.data?.toolUseId === 'd1');
  assert.equal(row.length, 1);
  assert.equal(row[0].sessionKey, 's1', 'the owning session from the CLI drive is the caller of record');
  assert.equal(row[0].engine, 'codex', 'the host engine that launched it is traced on the row');
  // a caller that does NOT own the operation is refused by name through the same entry point
  const foreign = CLI_DISPATCH(root, home, ['end', 'd1', 'completed'], 's-other');
  assert.equal(foreign.status, 1);
  assert.match(foreign.stdout, /foreign-dispatch/);
  assert.match(foreign.stdout, /s1/, 'the refusal names the owning session');
  // the owning caller completes the operation through the same installed entry point
  const ownerEnd = CLI_DISPATCH(root, home, ['end', 'd1', 'completed'], 's1');
  assert.equal(ownerEnd.status, 0, `owner end failed: ${(ownerEnd.stderr || ownerEnd.stdout).slice(-300)}`);
  assert.match(ownerEnd.stdout, /dispatch d1 completed/);
  assert.equal(goalStatus(root, mid, 's1').dispatches.find((d) => d.toolUseId === 'd1').status, 'completed');
  // the CLI drive itself is receipted in the same mission log (trace reaches the owning mission)
  const receipts = eventsOfKind(root, mid, ['cli.command']);
  assert.ok(receipts.length >= 2, 'each CLI call left its audit receipt in the owning mission');
  assert.ok(receipts.some((r) => String(r.data?.command || '').includes('dispatch start')), 'the start receipt is on the log');
});

// --- V5-02:080 — the real schema and entry points (no parallel schema)
it(title('080', SENTENCES['080'], 'driven: real CLI dispatch drives over the mission store — dispatch rows share the one event schema/segment with prompt and CLI rows, the drive adds only the store\'s own docs (no parallel dispatch store), and the shipped reuse instruction is present'), { timeout: 300_000 }, async () => {
  expectRowIdentity('080');
  const { root, home } = missionProject('b46l2-080');
  assert.equal(CLI_CAPTURE(root, home, 'b46 row 080 schema reuse probe prompt', 's1').status, 0);
  const mid = missionOf(root);
  const before = snapshotTree(missionDir(root, mid));
  assert.equal(CLI_DISPATCH(root, home, ['start', 'd1', 'schema probe dispatch'], 's1').status, 0);
  assert.equal(CLI_DISPATCH(root, home, ['end', 'd1', 'completed'], 's1').status, 0);
  const after = snapshotTree(missionDir(root, mid));
  const diff = treeDiff(before, after);
  // the store's own docs are the ONLY artifacts a dispatch drive produces
  const known = new Set(['events.jsonl', 'journal.jsonl', 'meta.json', 'graph.json', 'bindings.json', 'language.json', 'goal-fold.json', 'plan-fold.json', 'claims', 'checkpoints']);
  for (const rel of [...diff.added, ...diff.changed]) {
    assert.ok(known.has(rel), `unexpected write outside the store's own schema: ${rel}`);
  }
  assert.deepEqual(diff.removed, [], 'nothing is removed — the store only appends');
  assert.ok(diff.added.includes('goal-fold.json') || diff.changed.includes('goal-fold.json'), 'the fold cache is the store\'s own doc, not a parallel store');
  // ONE schema: dispatch rows, prompt rows and CLI receipts share the same event envelope
  const events = eventsOf(root, mid);
  const base = ['seq', 'id', 'ts', 'kind', 'sessionKey', 'engine', 'data'];
  for (const kind of ['prompt', 'dispatch', 'dispatch.end', 'cli.command']) {
    const rows = events.filter((e) => e.kind === kind);
    assert.ok(rows.length >= 1, `${kind} rows present`);
    for (const r of rows) for (const k of base) assert.ok(k in r, `${kind} row missing the shared envelope field ${k}`);
  }
  const disp = events.find((e) => e.kind === 'dispatch');
  assert.ok(/^[0-9a-f]{40}$/.test(disp.id), 'each row carries the store dedupe identity (sha1 of kind|dedupeKey) as its id');
  assert.equal(disp.missionId, mid, 'rows carry the owning mission');
  assert.equal(disp.v, 1, 'the shared envelope is versioned');
  assert.equal(disp.seq > 0 && Number.isInteger(disp.seq), true);
  // no parallel dispatch store: the reservations live in the ONE segment file
  assert.ok(fs.existsSync(path.join(missionDir(root, mid), 'events.jsonl')));
  assert.equal(fs.readdirSync(missionDir(root, mid)).some((n) => /^events\.\d+\.jsonl$/.test(n)), false, 'no rotated/parallel dispatch segment in a bounded run');
  // the shipped reuse instruction the slice follows is present in both installed instruction files
  for (const f of ['CLAUDE.md', 'AGENTS.md']) {
    const txt = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.match(txt, /reuse existing code/, `${f} carries the shipped reuse instruction`);
  }
});

// --- V5-02:088 — supported input and failure semantics preserved (regression test)
it(title('088', SENTENCES['088'], 'driven: real goal.mjs regression sweep over existing inputs and failure modes — invalid args, invalid status, unknown dispatch, foreign end, duplicate end, unknown job, and the valid happy path all keep their recorded behavior'), { timeout: 300_000 }, async () => {
  expectRowIdentity('088');
  const { root } = missionProject('b46l2-088');
  const { missionId } = await ensureMission({ projectRoot: root, sessionKey: 's1' });
  // invalid inputs are typed refusals (never silent ok, never throws)
  assert.deepEqual(await dispatchStart({ missionId }), { ok: false, reason: 'invalid' });
  assert.deepEqual(await dispatchStart({ projectRoot: root }), { ok: false, reason: 'invalid' });
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'nope', status: 'completed', sessionKey: 's1' })).reason, 'unknown-dispatch');
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'x', status: 'bogus' })).reason, 'invalid');
  assert.equal((await dispatchEnd({ projectRoot: root, missionId, toolUseId: '' })).reason, 'invalid');
  assert.equal((await jobStart({ projectRoot: root, missionId, sessionKey: 's1' })).reason, 'invalid', 'jobStart without a taskId is a typed refusal');
  assert.equal((await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'ghost', status: 'bogus' })).reason, 'invalid');
  // happy path still behaves as before, then the recorded failure modes on the live rows
  const s = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', toolUseId: 'd1', engine: 'codex' });
  assert.equal(s.ok, true);
  assert.equal(s.activated, true, 'first dispatch still activates the goal (existing input semantics)');
  const e1 = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'completed', sessionKey: 's1' });
  assert.deepEqual(e1, { ok: true, duplicate: false });
  const e2 = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'completed', sessionKey: 's1' });
  assert.deepEqual(e2, { ok: true, duplicate: true }, 'a replayed end is idempotent, exactly as recorded');
  const foreign = await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'd1', status: 'completed', sessionKey: 's-other' });
  assert.equal(foreign.reason, 'foreign-dispatch');
  assert.equal(foreign.ownerSession, 's1');
  // job failure modes on the goal surface
  const started = await jobStart({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-88', command: 'echo hi' });
  assert.equal(started.ok, true, `valid jobStart refused: ${JSON.stringify(started)}`);
  const dup = await jobStart({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-88', command: 'echo hi' });
  assert.equal(dup.duplicate, true, 'a repeated host task id is a duplicate, not a second job');
  assert.equal((await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'ghost-job', status: 'completed' })).skipped, 'unknown-job');
  const ended = await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-88', status: 'completed' });
  assert.equal(ended.ok, true);
  const again = await jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'sh-88', status: 'completed' });
  assert.equal(again.duplicate, true, 'a repeated job end is idempotent');
  // the goal close path keeps its semantics: a second close on a closed goal closes nothing
  const c1 = await closeGoal({ projectRoot: root, missionId, sessionKey: 's1', reason: 'b46 row 088 close-mode probe' });
  assert.equal(c1.closed, true);
  const c2 = await closeGoal({ projectRoot: root, missionId, sessionKey: 's1', reason: 'b46 row 088 close-mode probe' });
  assert.equal(c2.closed, false, 'the goal is gone; a second close is a no-op, not an error');
});
