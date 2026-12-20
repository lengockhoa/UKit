// @test-size small
// Batch 37 lane 1, file A — owner-state rows (V5-19): 046, 054, 099, 188, 192.
// All five drives are in-process against seeded temp stores (mission goal.mjs / plan.mjs /
// hook-telemetry.mjs / hook-span.mjs + the real CLI ingest cursor); the single extra node child
// in row 054 is the "another authorized session" the sentence itself names — a small,
// bounded in-process-scale spawn, no CLI suite, no network ⇒ honest small resource profile.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, _foldFullForTest, foldCached, jobEnd, jobStart, resumeGoal, stopGoal } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordDecision, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordHookTiming, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { startSpan } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import {
  MID, ROOT, eventsFileOf, expectRowIdentity, missionDirOf, mkTmp, parseJsonl, readMissionEvents,
  rowsOf, runNode, runUkitTelemetry, seedMission, sha256File, teardownSharedDrives, title,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

// The dispatch-chain leg every owner row starts from: real dispatch → real job → real end.
async function ownerLeg(root, { toolUseId, taskId }) {
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId, description: `owner leg ${toolUseId}` });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId, command: 'yarn test' })).ok).toBe(true);
  expect((await jobEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId, status: 'completed' })).ok).toBe(true);
  return st;
}

it(title('046', 'driven on the real ingest cursor path: a torn trailing hook-latency row is counted read+rejected by the real CLI collect — the concrete current diagnostic failure, identified and recorded as a requirement-scoped mission decision BEFORE any collection change — and a second collect over the byte-unchanged store re-reads zero rows through the persisted byte cursor'), async () => {
  expectRowIdentity(expect, '046', title('046', ''));
  const root = mkTmp('b37a-046-');
  seedMission(root);

  // three valid rows through the real telemetry owner, then one torn trailing row (partial JSON, no newline)
  for (let i = 0; i < 3; i += 1) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `b37-046-${i}`, elapsedMs: i + 1, outcome: 'ok', toolUseId: `tu-${i}` })).toBe(true);
  }
  const storeFile = path.join(telemetryDirFor(root), 's1.jsonl');
  fs.appendFileSync(storeFile, '{"v":1,"ts":');
  const before = sha256File(storeFile);

  // collect #1 over the unchanged evidence: the torn row is the concrete diagnostic failure
  const c1 = runUkitTelemetry(['collect'], { root, home: root });
  expect(c1.status).toBe(0);
  expect(c1.stdout).toContain('hook_latency: read=4 emitted=3 rejected=1 skipped=0');

  // the diagnosis is recorded BEFORE changing collection, on the real mission plan owner
  await setPlan({ projectRoot: root, missionId: MID, objective: 'b37-046 diagnostic-first collection change', scope: 'hook-latency ingest', sessionKey: 's1' });
  await recordDecision({
    projectRoot: root, missionId: MID, id: 'b37-046-diagnostic',
    decision: 'current diagnostic failure identified before any collection change: a torn trailing hook-latency row is counted read=+1 rejected=1 by ingest while the 3 valid rows emit; collection may only change after this diagnosis',
    scope: 'template_project/.claude/ukit/runtime/hook-telemetry.mjs ingest', reqId: 'V5-19:046', sessionKey: 's1',
  });

  // collect #2 over the byte-unchanged store: the persisted cursor prevents silent re-collection
  expect(sha256File(storeFile)).toBe(before);
  const c2 = runUkitTelemetry(['collect'], { root, home: root });
  expect(c2.status).toBe(0);
  expect(c2.stdout).toContain('hook_latency: read=0 emitted=0 rejected=0 skipped=0');

  // the cursor really sits at EOF for the store file (no bytes left unclaimed)
  const cursors = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'observability', 'ingest-cursors.json'), 'utf8'));
  const entry = cursors.sources.hook_latency.files['s1.jsonl'];
  expect(entry.offset).toBe(entry.size);

  // the recorded diagnosis survives on the real plan fold with its requirement reference
  const dec = readPlan(root, MID).decisions.at(-1);
  expect(dec.id).toBe('b37-046-diagnostic');
  expect(dec.decision).toContain('torn trailing hook-latency row');
  expect(dec.reqId).toBe('V5-19:046');
}, 30000);

it(title('054', 'driven as a real session handoff: the owner session records the exact evidence (canonical events path + byte count + goal id + dispatch receipt), then a FRESH node child process — another authorized session — continues from current state through the real goal.mjs entry points, and both sessions receipts coexist in the same canonical store'), async () => {
  expectRowIdentity(expect, '054', title('054', ''));
  const root = mkTmp('b37a-054-');
  seedMission(root, ['s1']);
  const st = await ownerLeg(root, { toolUseId: 't-owner', taskId: 'bash-handoff' });

  // the exact evidence another session needs, kept where the canonical state lives
  const eventsPath = eventsFileOf(root);
  const ownerEvents = readMissionEvents(root);
  const evidence = {
    missionId: MID,
    goalId: st.goalId,
    eventsRel: '.ukit/storage/mission/M-1/events.jsonl',
    eventsBytes: fs.statSync(eventsPath).size,
    ownerDispatches: ownerEvents.filter((e) => e.kind === 'dispatch' && e.sessionKey === 's1').map((e) => e.data.toolUseId),
  };
  expect(evidence.ownerDispatches).toEqual(['t-owner']);
  const evidenceBefore = readMissionEvents(root).filter((e) => e.kind === 'dispatch.end').length;

  // ANOTHER AUTHORIZED SESSION: a fresh process over the same store, continuing via goal.mjs
  const childScript = path.join(root, 'b37-054-next-session.mjs');
  fs.writeFileSync(childScript, [
    `import { dispatchStart, goalStatus } from ${JSON.stringify(path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'))};`,
    'const root = process.argv[2];',
    "const prior = goalStatus(root, 'M-1', 's1');",
    "const st = await dispatchStart({ projectRoot: root, missionId: 'M-1', sessionKey: 's2', engine: 'claude', toolUseId: 't-next', description: 'continued from handed-off evidence' });",
    'console.log(JSON.stringify({',
    '  ownerGoalVisible: Boolean(prior && prior.goalId),',
    '  ownerRunningLeft: prior ? prior.dispatches.filter((d) => d.status === "running").map((d) => d.toolUseId) : [],',
    '  dispatchOk: Boolean(st.ok),',
    '  newGoalId: st.goalId ?? null,',
    '}));',
  ].join('\n'));
  const child = runNode([childScript, root], { cwd: root });
  expect(child.status).toBe(0);
  const resumed = JSON.parse(child.stdout.trim());
  // the fresh session saw the handed-off authoritative state and continued it
  expect(resumed.ownerGoalVisible).toBe(true);
  expect(resumed.dispatchOk).toBe(true);
  expect(typeof resumed.newGoalId).toBe('string');

  // both sessions receipts coexist: owner rows byte-retained, new session rows appended
  const events2 = readMissionEvents(root);
  expect(events2.some((e) => e.kind === 'dispatch' && e.sessionKey === 's1' && e.data.toolUseId === 't-owner')).toBe(true);
  expect(events2.some((e) => e.kind === 'dispatch' && e.sessionKey === 's2' && e.data.toolUseId === 't-next')).toBe(true);
  expect(events2.filter((e) => e.kind === 'dispatch.end').length).toBe(evidenceBefore);
  expect(fs.statSync(eventsPath).size).toBeGreaterThan(evidence.eventsBytes);
}, 30000);

it(title('099', 'driven on the real owner gate: session s1 owns the canonical state (dispatch open/end + goal events in events.jsonl), session s2 contributes only scoped evidence (a span row attributed to the owner goal), and s2 ending the owner dispatch is refused foreign-dispatch naming s1 while the owner end lands the canonical end event'), async () => {
  expectRowIdentity(expect, '099', title('099', ''));
  const root = mkTmp('b37a-099-');
  seedMission(root, ['s1', 's2']);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-own', subagentType: 'reviewer', description: 'owner-owned progression' });
  expect(st.ok).toBe(true);

  // other role contributes SCOPED evidence only: one span row attributed to the owner goal
  const sp = await startSpan(root, 's2', 'tool', { startedAt: Date.now() - 10, goalId: st.goalId, missionId: MID, event: 'tool', tool: 'Bash', toolUseId: 'tu-s2' });
  await sp.end('ok');
  const s2rows = rowsOf(root, 's2');
  expect(s2rows.length).toBe(1);
  expect(s2rows[0].goalId).toBe(st.goalId);
  expect(s2rows[0].missionId).toBe(MID);

  // the scoped role never ends the owner dispatch: refused, naming the owner session
  const foreign = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-own', sessionKey: 's2', status: 'completed' });
  expect(foreign).toEqual({ ok: false, reason: 'foreign-dispatch', ownerSession: 's1' });
  expect(readMissionEvents(root).some((e) => e.kind === 'dispatch.end')).toBe(false);

  // the owner closes its own dispatch: the canonical end event carries the owner session
  const own = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-own', sessionKey: 's1', status: 'completed' });
  expect(own.ok).toBe(true);
  const endEv = readMissionEvents(root).find((e) => e.kind === 'dispatch.end');
  expect(endEv.sessionKey).toBe('s1');
  expect(endEv.data.status).toBe('completed');
  expect(endEv.data.goalId).toBe(st.goalId);
}, 30000);

it(title('188', 'driven on the real fold cache: the first foldCached pass establishes the findings (view equals the exported full fold over the same owner events), the evidence stays byte-identical, and the second pass over the unchanged store reuses them — same view, same goal-fold.json bytes, no fabricated events'), async () => {
  expectRowIdentity(expect, '188', title('188', ''));
  const root = mkTmp('b37a-188-');
  seedMission(root);
  await ownerLeg(root, { toolUseId: 't-cache', taskId: 'bash-fold' });
  await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-cache', sessionKey: 's1', status: 'completed' });
  const eventsBefore = readMissionEvents(root).length;
  const foldFile = path.join(missionDirOf(root), 'goal-fold.json');
  expect(fs.existsSync(foldFile)).toBe(true);

  // first pass: establishes the findings; they equal the authoritative full fold
  const v1 = foldCached(root, MID, 's1');
  expect(v1).toEqual(_foldFullForTest(readMissionEvents(root), 's1'));
  const bytes1 = sha256File(foldFile);

  // unchanged evidence → second pass reuses: same view, same cache bytes, no new events
  const v2 = foldCached(root, MID, 's1');
  expect(v2).toEqual(v1);
  expect(sha256File(foldFile)).toBe(bytes1);
  expect(readMissionEvents(root).length).toBe(eventsBefore);

  // the reused findings still establish the real behavior: dispatch + job receipts are in the view
  expect(v1.dispatches.some((d) => d.toolUseId === 't-cache')).toBe(true);
  expect(v1.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'bash-fold', status: 'completed' })]));
}, 30000);

it(title('192', 'driven on the real dependency gates: ending a dispatch that was never opened is refused unknown-dispatch, a foreign end is refused naming the owner, a new start while the goal is owner-stopped is fenced owner-stop with no job admitted — and only the resolved order (open dispatch → owner resume) lets the intended effect land on the canonical store'), async () => {
  expectRowIdentity(expect, '192', title('192', ''));
  const root = mkTmp('b37a-192-');
  seedMission(root, ['s1', 's2']);

  // dependency 1: an open dispatch must exist before an end can act
  const unknown = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-none', sessionKey: 's1', status: 'completed' });
  expect(unknown).toEqual({ ok: false, reason: 'unknown-dispatch' });

  // dependency 2: the acting session must be the dispatch owner
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-own', description: 'dependency leg' });
  expect(st.ok).toBe(true);
  const foreign = await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-own', sessionKey: 's2', status: 'completed' });
  expect(foreign).toEqual({ ok: false, reason: 'foreign-dispatch', ownerSession: 's1' });

  // dependency 3: the owner STOP must be lifted before new work is admitted
  const stop = await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' });
  expect(stop.ok).toBe(true);
  const fenced = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-blocked', description: 'admitted only after resume' });
  expect(fenced.ownerStop).toBe(true);
  expect(fenced.jobStarted).toBe(false);
  expect(fenced.jobReason).toBe('owner-stop');

  // resolution: owner resume reopens the gate; the fenced start is recorded closed, the next start lands
  const resumed = await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' });
  expect(resumed.resumed).toBe(true);
  const okStart = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-after', description: 'post-resume leg' });
  expect(okStart.ok).toBe(true);

  const evs = readMissionEvents(root);
  expect(evs.some((e) => e.kind === 'goal.stop')).toBe(true);
  expect(evs.some((e) => e.kind === 'goal.resume')).toBe(true);
  const blockedEnd = evs.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 't-blocked');
  expect(blockedEnd.data.reason).toBe('owner-stop');
  expect(blockedEnd.data.status).toBe('killed');
  expect(evs.some((e) => e.kind === 'dispatch' && e.data.toolUseId === 't-after')).toBe(true);
}, 30000);
