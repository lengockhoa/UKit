// @test-size medium
// V5-02: the native Goal state is checked before the goal attaches (#102), recorded with the adapter version, operation,
// binding and limits (#287, #092), and each Stop records the single continuation owner (#086 #284) without changing it.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { dispatchStart, goalStatus, goalSupport, NATIVE_GOAL_LIMITS } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordStopContinuation } from '../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const COND = 'all acceptance criteria of task T-1 are verified';
const rec = (o) => JSON.stringify({ timestamp: '2026-12-15T01:00:00Z', version: '2.1.332', entrypoint: 'cli', isSidechain: false, ...o });
function transcript(...records) {
  const f = path.join(mkRoot(), 's.jsonl');
  fs.writeFileSync(f, `${records.join('\n')}\n`);
  return f;
}
const setRec = rec({ type: 'system', subtype: 'local_command', content: `<local-command-stdout>Goal set: ${COND}</local-command-stdout>`, commandRun: { command: 'goal', args: COND } });
const metRec = rec({ type: 'attachment', attachment: { type: 'goal_status', met: true, condition: COND } });
const pre = (c, id, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config: {}, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { description: `work ${id}`, subagent_type: 'general' }, ...more } });

describe('goal support from the observed native state (#082 #092 #102)', () => {
  it('records native mode only when the host goal was read as active', () => {
    const base = { available: true, verified: true, operation: 'transcript:goal_status', version: '2.1.332' };
    expect(goalSupport('claude', { ...base, state: { status: 'active', condition: COND } })).toMatchObject({ mode: 'native', continuationOwner: 'host-native-goal', nativeState: { status: 'active', condition: COND }, limits: NATIVE_GOAL_LIMITS });
    expect(goalSupport('claude', { ...base, state: { status: 'none' } })).toMatchObject({ mode: 'ukit-continuation', continuationOwner: 'ukit-executor', fallbackReason: 'native-goal-not-set', probe: 'transcript:goal_status' });
    expect(goalSupport('codex', { ...base, verified: false, state: { status: 'unknown', reason: 'thread-not-found' } })).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-state-unknown' });
    expect(goalSupport('omp', { available: false, verified: false, operation: 'none', state: { status: 'unobservable' } })).toMatchObject({ fallbackReason: 'native-unavailable' });
  });
  it('probes lazily: once at activation, never on later dispatches', async () => {
    const c = await setup();
    let probes = 0;
    const nativeGoal = () => { probes += 1; return { available: true, verified: true, operation: 'transcript:goal_status', state: { status: 'none' } }; };
    await dispatchStart({ ...c, toolUseId: 'a', engine: 'claude', nativeGoal });
    await dispatchStart({ ...c, toolUseId: 'b', engine: 'claude', nativeGoal });
    expect(probes).toBe(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support.fallbackReason).toBe('native-goal-not-set');
  });
  it('a probe that throws falls back without blocking the dispatch', async () => {
    const c = await setup();
    const r = await dispatchStart({ ...c, toolUseId: 'a', engine: 'claude', nativeGoal: () => { throw new Error('boom'); } });
    expect(r.ok).toBe(true);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support.fallbackReason).toBe('native-goal-not-probed');
  });
});

describe('dispatch step reads the host goal through the adapter (#282 #287)', () => {
  it('Claude: an active /goal in the session transcript binds the UKit goal in native mode', async () => {
    const c = await setup();
    const r = await pre(c, 'x1', { transcript_path: transcript(setRec) });
    expect(r.ok).toBe(true);
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'goal.activate');
    expect(ev.data.support).toMatchObject({ host: 'claude', adapterVersion: 2, mode: 'native', operation: 'transcript:goal_status', nativeVersion: '2.1.332', nativeState: { status: 'active', condition: COND } });
    expect(ev.data.goalId).toBe(r.goalId);
  });
  it('Claude: a session without /goal stays on the UKit continuation and says why', async () => {
    const c = await setup();
    await pre(c, 'x1', { transcript_path: transcript(rec({ type: 'user', message: { content: 'hi' } })) });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-set', limits: expect.arrayContaining(['no-native-goal-set-by-owner']) });
  });
  it('omp: the goal records that the native state is unobservable', async () => {
    const c = await setup();
    await pre(c, 'x1', { ukit_harness: 'omp' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support).toMatchObject({ host: 'omp', mode: 'ukit-continuation', fallbackReason: 'native-unavailable', nativeState: { status: 'unobservable' } });
  });
  it('Codex: the CLI pre-probed app-server state is used', async () => {
    const c = await setup();
    await pre(c, 'x1', { ukit_harness: 'codex', ukit_native_goal: { host: 'codex', status: 'active', condition: COND, version: '0.172.0' } });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support).toMatchObject({ host: 'codex', mode: 'native', operation: 'app-server:thread/goal/get', nativeVersion: '0.172.0' });
  });
});

describe('Stop records the one continuation owner (#086 #284)', () => {
  const stop = (c, transcriptPath, merged) => recordStopContinuation({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, transcript_path: transcriptPath }, merged });
  const conts = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.continuation');
  it('UKit block wins and the active native goal is recorded as an input', async () => {
    const c = await setup();
    const d = await stop(c, transcript(setRec), { decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    expect(d.owner).toBe('ukit-stop-gate');
    expect(conts(c)[0].data).toMatchObject({ owner: 'ukit-stop-gate', inputs: ['ukit-stop:block(mission-gate)', 'native-goal:active'], terminalOutcome: 'CONTINUE_REQUIRED', native: { status: 'active' } });
  });
  it('a UKit release leaves the host goal evaluator as the owner', async () => {
    const c = await setup();
    expect((await stop(c, transcript(setRec), { terminalOutcome: 'COMPLETE_AND_STOP' })).owner).toBe('host-native-goal');
  });
  it('a native met verdict is recorded but never as closure, and replays are deduplicated', async () => {
    const c = await setup();
    const t = transcript(setRec, metRec);
    await stop(c, t, { terminalOutcome: 'COMPLETE_AND_STOP' });
    await stop(c, t, { terminalOutcome: 'COMPLETE_AND_STOP' });
    expect(conts(c)).toHaveLength(1);
    expect(conts(c)[0].data).toMatchObject({ owner: 'none', nativeMetIsNotClosure: true });
  });
  it('records nothing for sessions without /goal, without a mission, or on other hosts', async () => {
    const c = await setup();
    expect(await stop(c, transcript(rec({ type: 'user', message: { content: 'x' } })), {})).toBeNull();
    expect(await recordStopContinuation({ projectRoot: c.projectRoot, payload: { ukit_harness: 'codex', transcript_path: transcript(setRec) }, merged: {} })).toBeNull();
    let reads = 0;
    const readImpl = () => { reads += 1; return { status: 'active' }; };
    expect(await recordStopContinuation({ projectRoot: mkRoot(), payload: { transcript_path: transcript(setRec) }, merged: {}, readImpl })).toBeNull();
    expect(reads).toBe(0); // no mission: the transcript is never scanned
    expect(conts(c)).toHaveLength(0);
  });
});
