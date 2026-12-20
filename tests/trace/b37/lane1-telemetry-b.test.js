// @test-size medium
// Batch 37 lane 1, file B — reassessment + reference rows (V5-19): 051, 112, 173, 189, 195.
// Mostly in-process mission/telemetry drives; rows 051 and 173 add a small number of real
// `node bin/ukit telemetry` CLI child runs (read-only timeline; delayed-sink collect/status) —
// real child processes ⇒ honest medium resource profile.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { dispatchEnd, dispatchStart, _foldFullForTest, foldCached, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { decisionValidity, recordDecision, readPlan, setCandidate, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { recordHookTiming, sweepTelemetryDir, telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import { startSpan, traceIdFor } from '../../../template_project/.claude/ukit/runtime/hook-span.mjs';
import { buildTimeline } from '../../../src/core/observability/support/timeline.js';
import {
  MID, eventsFileOf, expectRowIdentity, missionDirOf, mkTmp, parseJsonl, readMissionEvents, rowsOf,
  runUkitTelemetry, seedMission, sha256File, teardownSharedDrives, title, walkFiles,
} from './lane1-helpers.mjs';

afterEach(teardownSharedDrives);

const CAND = 'c'.repeat(64); // a real-shaped 64-hex candidate fingerprint for decision binding

async function decisionPlan(root) {
  await setPlan({ projectRoot: root, missionId: MID, objective: 'b37 lane1 reassessment rows', scope: 'owner events + gate observations', sessionKey: 's1' });
  await setCandidate({ projectRoot: root, missionId: MID, id: CAND, version: '9.9.9', sessionKey: 's1' });
}

it(title('051', 'driven on the real reassessment path: the owner routing decision is recorded on the mission plan, the affected-caller set then grows (the read-only telemetry timeline CLI joins the goal.mjs dispatch caller without changing one byte of the store), and the SAME decision id is re-recorded as a rebinding reassessment — both decision events retained in order, validity re-derived on the live plan'), async () => {
  expectRowIdentity(expect, '051', title('051', ''));
  const root = mkTmp('b37b-051-');
  seedMission(root);
  await decisionPlan(root);

  // the chosen change: owner event progression routed through the goal.mjs dispatch chain
  await recordDecision({ projectRoot: root, missionId: MID, id: 'd-owner-route', decision: 'route owner event progression through the goal.mjs dispatch chain (dispatchStart/jobStart/jobEnd/dispatchEnd)', scope: 'goal.mjs dispatch chain', reqId: 'V5-19:051', sessionKey: 's1' });
  // one real caller exercises the choice (owner dispatch leg)
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-call1', description: 'first caller leg' });
  expect(st.ok).toBe(true);
  const eventsBefore = sha256File(eventsFileOf(root));

  // the affected-caller set grows: a second REAL caller — the read-only timeline CLI over the same fold
  expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: 'b37-051-row', elapsedMs: 2, outcome: 'ok' })).toBe(true);
  const tl = runUkitTelemetry(['timeline', '--limit', '5'], { root, home: root });
  expect(tl.status).toBe(0);
  // the read-only caller changed no mission-store byte
  expect(sha256File(eventsFileOf(root))).toBe(eventsBefore);

  // reassessment after the caller expansion: the SAME decision id is re-recorded (rebinding)
  await recordDecision({ projectRoot: root, missionId: MID, id: 'd-owner-route', decision: 'reassessed after caller expansion: the telemetry timeline CLI now reads the owner fold as a second caller; routing unchanged, scope extended to the timeline read surface', scope: 'goal.mjs dispatch chain + timeline read surface', reqId: 'V5-19:051', sessionKey: 's1' });

  // both decision events retained in order; the second names the expanded caller set
  const decEvents = readMissionEvents(root).filter((e) => e.kind === 'decision.record' && e.data.id === 'd-owner-route');
  expect(decEvents.length).toBe(2);
  expect(decEvents[0].data.scope).toBe('goal.mjs dispatch chain');
  expect(decEvents[1].data.scope).toContain('timeline');
  expect(readPlan(root, MID).decisions.at(-1).id).toBe('d-owner-route');

  // validity is re-derived on the live plan for the current candidate
  const validity = await decisionValidity({ projectRoot: root, missionId: MID });
  const v = validity.find((x) => x.id === 'd-owner-route');
  expect(v.valid).toBe(true);
}, 30000);

it(title('112', 'driven on the three reassessment triggers over the real fold cache: replay (same toolUseId re-fired) produces no duplicate dispatch event, stale evidence (a new owner event after the cached fold) forces a rebuild that carries it, and no-progress (nothing new between passes) reuses the cached view byte-for-byte — with a tampered cache anchor rebuilding to exactly the exported full fold'), async () => {
  expectRowIdentity(expect, '112', title('112', ''));
  const root = mkTmp('b37b-112-');
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't9', description: 'replay leg' });
  expect(st.ok).toBe(true);

  // replay: the same toolUseId fired again is one dispatch, never two
  const replay = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't9', description: 'replayed fire' });
  expect(replay.ok).toBe(true);
  const dispEvents = readMissionEvents(root).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 't9');
  expect(dispEvents.length).toBe(1);

  // first fold establishes the findings; the cache is written
  const foldFile = path.join(missionDirOf(root), 'goal-fold.json');
  const v1 = foldCached(root, MID, 's1');
  expect(v1).toEqual(_foldFullForTest(readMissionEvents(root), 's1'));
  const bytes1 = sha256File(foldFile);

  // stale evidence: a new owner event lands after the cached fold → the next fold must carry it
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-late', command: 'yarn test' })).ok).toBe(true);
  const v2 = foldCached(root, MID, 's1');
  expect(v2.jobs).toEqual(expect.arrayContaining([expect.objectContaining({ taskId: 'bash-late' })]));
  expect(v2).toEqual(_foldFullForTest(readMissionEvents(root), 's1'));
  expect(sha256File(foldFile)).not.toBe(bytes1);

  // no-progress: nothing new between passes → identical view, cache bytes untouched
  const bytes2 = sha256File(foldFile);
  const v3 = foldCached(root, MID, 's1');
  expect(v3).toEqual(v2);
  expect(sha256File(foldFile)).toBe(bytes2);

  // tampered cache (corrupted anchor) → doubtful read rebuilds to the authoritative full fold
  const snap = JSON.parse(fs.readFileSync(foldFile, 'utf8'));
  fs.writeFileSync(foldFile, JSON.stringify({ ...snap, anchorId: 'corrupted-anchor' }));
  const v4 = foldCached(root, MID, 's1');
  expect(v4).toEqual(_foldFullForTest(readMissionEvents(root), 's1'));
}, 30000);

it(title('173', 'driven on the real bounded-storage owner: recordHookTiming with a per-call byte cap rotates the session store keeping the newest rows under the cap, the exported sweepTelemetryDir evicts the oldest session file beyond maxFiles, and the delayed sink moves rows to the observability segments only when the real CLI collect runs'), async () => {
  expectRowIdentity(expect, '173', title('173', ''));
  const root = mkTmp('b37b-173-');
  seedMission(root);

  // bounded storage: 60 appends under a 1024-byte per-call cap → rotation keeps the newest rows in bound
  const MAX = 1024;
  for (let i = 0; i < 60; i += 1) {
    expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: `bounded-${i}`, elapsedMs: i + 1, outcome: 'ok', maxBytes: MAX })).toBe(true);
  }
  const dir = telemetryDirFor(root);
  const storeFile = path.join(dir, 's1.jsonl');
  expect(fs.statSync(storeFile).size).toBeLessThanOrEqual(MAX);
  const kept = parseJsonl(storeFile);
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.length).toBeLessThan(60);
  expect(kept.at(-1).hook).toBe('bounded-59'); // newest rows retained
  expect(kept.some((r) => r.hook === 'bounded-0')).toBe(false); // oldest rotated away

  // sweep across two session files: the exported entry point evicts the OLDEST beyond maxFiles
  expect(recordHookTiming({ projectRoot: root, sessionId: 's2', event: 'PreToolUse', tool: 'Bash', hook: 's2-row', elapsedMs: 1, outcome: 'ok' })).toBe(true);
  const older = new Date(Date.now() - 60000);
  fs.utimesSync(storeFile, older, older); // s1 provably older on disk
  expect(fs.existsSync(path.join(dir, 's2.jsonl'))).toBe(true);
  sweepTelemetryDir(dir, { maxFiles: 1 });
  const remaining = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')).sort();
  expect(remaining).toEqual(['s2.jsonl']); // the newest session file survives, the oldest is evicted

  // delayed sink: the surviving rows sit in the store until the real collect moves them
  expect(recordHookTiming({ projectRoot: root, sessionId: 's2', event: 'PreToolUse', tool: 'Bash', hook: 'sink-row', elapsedMs: 2, outcome: 'ok' })).toBe(true);
  const segDir = path.join(root, '.ukit', 'storage', 'observability', 'segments');
  expect(walkFiles(segDir).length).toBe(0); // nothing collected yet
  const c = runUkitTelemetry(['collect'], { root, home: root });
  expect(c.status).toBe(0);
  const m = c.stdout.match(/hook_latency: read=(\d+) emitted=(\d+) rejected=(\d+) skipped=(\d+)/);
  expect(m, `collect must report hook_latency coverage, got: ${c.stdout}`).toBeTruthy();
  expect(Number(m[1])).toBeGreaterThanOrEqual(2);
  expect(Number(m[2])).toBeGreaterThanOrEqual(2);
  // the sink now really holds the collected records
  const status = runUkitTelemetry(['status', '--json'], { root, home: root });
  expect(status.status).toBe(0);
  const sj = JSON.parse(status.stdout);
  expect(sj.segments.records).toBeGreaterThanOrEqual(2);
  expect(walkFiles(segDir).length).toBeGreaterThan(0);
}, 30000);

it(title('189', 'driven through the real reference chain: a requirement- and task-scoped decision is recorded, then the owner events and gate observations all change (dispatch open/end, job start, span rows, hook-timing rows), and the decision event in events.jsonl still carries every explicit reference byte-for-byte'), async () => {
  expectRowIdentity(expect, '189', title('189', ''));
  const root = mkTmp('b37b-189-');
  seedMission(root);
  await decisionPlan(root);

  await recordDecision({ projectRoot: root, missionId: MID, id: 'd-refs', decision: 'keep dispatch spans attributed to the owner goal through the dispatch chain', scope: 'goal.mjs + hook-span.mjs', reqId: 'V5-19', taskId: 'T-189', candidate: CAND, sessionKey: 's1' });
  const decBefore = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'd-refs');
  expect(decBefore.data.reqId).toBe('V5-19');
  expect(decBefore.data.scope).toBe('goal.mjs + hook-span.mjs');
  expect(decBefore.data.taskId).toBe('T-189');
  expect(decBefore.data.candidate).toBe(CAND);

  // owner events change: real dispatch chain
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-refs', description: 'reference-change leg' });
  expect(st.ok).toBe(true);
  expect((await jobStart({ projectRoot: root, missionId: MID, sessionKey: 's1', taskId: 'bash-refs', command: 'yarn test' })).ok).toBe(true);
  expect((await dispatchEnd({ projectRoot: root, missionId: MID, toolUseId: 't-refs', sessionKey: 's1', status: 'completed' })).ok).toBe(true);

  // gate observations change: span row + hook-timing rows through their real owners
  const sp = await startSpan(root, 's1', 'dispatch:worker', { startedAt: Date.now() - 10, goalId: st.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-refs' });
  await sp.end('ok');
  expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PreToolUse', tool: 'Bash', hook: 'b37-189-a', elapsedMs: 3, outcome: 'ok' })).toBe(true);
  expect(recordHookTiming({ projectRoot: root, sessionId: 's1', event: 'PostToolUse', tool: 'Bash', hook: 'b37-189-b', elapsedMs: 4, outcome: 'ok' })).toBe(true);

  // the decision event is byte-for-byte unchanged by all of that change
  const decAfter = readMissionEvents(root).find((e) => e.kind === 'decision.record' && e.data.id === 'd-refs');
  expect(decAfter).toEqual(decBefore);
  expect(decAfter.data.reqId).toBe('V5-19');
  expect(decAfter.data.scope).toBe('goal.mjs + hook-span.mjs');
  expect(decAfter.data.taskId).toBe('T-189');
  expect(decAfter.data.candidate).toBe(CAND);
  // and the folded plan still resolves the same references
  const d = readPlan(root, MID).decisions.at(-1);
  expect(d.id).toBe('d-refs');
  expect(d.reqId).toBe('V5-19');
  expect(d.scope).toBe('goal.mjs + hook-span.mjs');
}, 30000);

it(title('195', 'driven on the ownership boundary: goal.mjs owns the persistent effect (dispatch events in the mission store), hook-span owns the observation row attributed to that same goal, the row trace equals hook-span traceIdFor(session|goal|mission), and the two stores stay separate — the timeline folds only telemetry rows while events.jsonl stays the canonical owner'), async () => {
  expectRowIdentity(expect, '195', title('195', ''));
  const root = mkTmp('b37b-195-');
  seedMission(root);
  const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't-own', subagentType: 'worker', description: 'ownership boundary leg' });
  expect(st.ok).toBe(true);
  // hook-span resolves the goal context from the goal fold cache: prime it from the owner events
  foldCached(root, MID, 's1');

  // the persistent effect owner: the dispatch event in the mission store
  const disp = readMissionEvents(root).find((e) => e.kind === 'dispatch');
  expect(disp.sessionKey).toBe('s1');
  expect(disp.data.goalId).toBe(st.goalId);

  // the observation owner: a span row attributed to the same goal, trace derived by hook-span
  const tid = traceIdFor({ sessionId: 's1', goalId: st.goalId, missionId: MID });
  const sp = await startSpan(root, 's1', 'dispatch:worker', { startedAt: Date.now() - 8, goalId: st.goalId, missionId: MID, event: 'dispatch', tool: 'Agent', toolUseId: 'tu-own' });
  await sp.end('ok');
  const row = rowsOf(root, 's1').at(-1);
  expect(row.goalId).toBe(st.goalId);
  expect(row.missionId).toBe(MID);
  expect(row.traceId).toBe(tid);

  // the timeline folds the telemetry-store rows under that owner trace
  const tl = buildTimeline({ projectRoot: root });
  const trace = tl.traces.find((t) => t.session === 's1');
  expect(trace.traceId).toBe(tid);
  expect(trace.goalId).toBe(st.goalId);
  expect(trace.missionId).toBe(MID);
  expect(trace.hooks.length).toBeGreaterThan(0);

  // two stores, two owners: mission events live only in the mission dir, observation rows only in hook-latency
  expect(fs.existsSync(eventsFileOf(root))).toBe(true);
  expect(fs.existsSync(path.join(telemetryDirFor(root), 's1.jsonl'))).toBe(true);
  expect(readMissionEvents(root).some((e) => e.kind === 'dispatch')).toBe(true);
  expect(rowsOf(root, 's1').length).toBe(1);
}, 30000);
