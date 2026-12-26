// V5-09 161-167: an owner STOP is durable canonical state; it survives a lost/new session, other sessions of the same
// task are blocked, an explicit work order resumes it, and an unrelated mission is not blocked by it.
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { readActive, writeJsonAtomicFile } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan, nextStep, startJob, intendMutation } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';

afterEach(cleanRoots);
const hook = (c, sid, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, sid, prompt) => hook(c, sid, { hook_event_name: 'UserPromptSubmit', prompt });
const denied = async (c, sid) => (await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: sid, tool_name: 'Agent' } })).stdout.includes('deny');
const midOf = (c, sid) => readActive(c.projectRoot).sessions[sid].missionId;
const fork = (c) => { const a = readActive(c.projectRoot); a.activeMissionId = null; writeJsonAtomicFile(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), a); };
const WORK = 'implement the export feature in src/export.js';

describe('owner STOP across session changes (V5-09 161-167)', () => {
  it('STOP is persisted as a journal prompt plus a checkpoint on disk, not only in memory', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    const mid = midOf(c, 'A');
    expect(listPrompts(c.projectRoot, mid).some((p) => p.origin === 'user' && p.ownerStop === true)).toBe(true);
    expect(latestCheckpoint(c.projectRoot, mid)?.trigger).toBe('owner-stop');
  });

  it('a brand-new session of the same task (lost host session, compaction, upgrade) is still stopped from disk alone', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    // session A is gone; a fresh session id attaches to the same mission and must read the STOP from the journal
    await say(c, 'NEW', 'what is the status?');
    expect(midOf(c, 'NEW')).toBe(midOf(c, 'A'));
    expect(await denied(c, 'NEW')).toBe(true);
    expect(readPlan(c.projectRoot, midOf(c, 'NEW'))?.ownerStop ?? { promptId: 'plan-less' }).toBeTruthy();
  });

  it('with a plan present, STOP makes the next step stopped and refuses new jobs and mutations for every session', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    const mid = midOf(c, 'A');
    const { setPlan } = await import('../../template_project/.claude/ukit/runtime/mission/plan.mjs');
    await setPlan({ projectRoot: c.projectRoot, missionId: mid, objective: 'export', milestones: [{ id: 'M1', title: 'x' }] });
    await say(c, 'A', 'dừng lại');
    expect(nextStep(readPlan(c.projectRoot, mid)).kind).toBe('stopped');
    expect(await startJob({ projectRoot: c.projectRoot, missionId: mid, jobId: 'j', kind: 'tests', candidate: 'c' })).toMatchObject({ ok: false, reason: 'owner-stop' });
    expect(await intendMutation({ projectRoot: c.projectRoot, missionId: mid, id: 'p', action: 'git push' })).toMatchObject({ ok: false, reason: 'owner-stop' });
  });

  it('a second session of the same task is blocked too, and its resume order lifts the STOP for the task', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'B', 'also tidy the export docs');
    await say(c, 'A', 'stop');
    expect(await denied(c, 'B')).toBe(true);
    await say(c, 'B', 'tiếp tục');
    expect(await denied(c, 'A')).toBe(false);
    expect(await denied(c, 'B')).toBe(false);
  });

  it('the plan and the command guard keep refusing the stopped session, and one they cannot name, after another session got new work', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    await say(c, 'B', 'Add a sum function to src/math.js.');
    const missionId = midOf(c, 'A');
    expect(midOf(c, 'B')).toBe(missionId);
    const push = (sessionKey, id) => intendMutation({ projectRoot: c.projectRoot, missionId, id, action: 'git push', sessionKey });
    const job = (sessionKey, jobId) => startJob({ projectRoot: c.projectRoot, missionId, jobId, kind: 'tests', candidate: 'c', sessionKey });
    const guard = async (key) => { const out = []; await runMission({ projectRoot: c.projectRoot, argv: ['guard', 'git push', '--session', key], log: (l) => out.push(l) }); process.exitCode = 0; return out.join('\n').includes('owner STOP is in effect'); };
    for (const key of ['A', 'nobody']) {
      expect(await push(key, `p-${key}`), key).toMatchObject({ ok: false, reason: 'owner-stop' });
      expect(await job(key, `j-${key}`), key).toMatchObject({ ok: false, reason: 'owner-stop' });
      expect(await guard(key), key).toBe(true);
    }
    expect((await push('B', 'p-B')).reason).not.toBe('owner-stop');
    expect(await guard('B')).toBe(false);
    await say(c, 'A', 'tiếp tục');
    expect((await push('A', 'p-A2')).reason).not.toBe('owner-stop');
    expect(await guard('A')).toBe(false);
    expect(await guard('nobody')).toBe(false);
  });

  it('new work ordered in another session does not wake the stopped one; "continue" there or an order here does', async () => {
    for (const lift of [['B', 'tiếp tục'], ['A', 'sửa tiếp src/export.js']]) {
      const c = await setup('A');
      await say(c, 'A', WORK);
      await say(c, 'A', 'stop');
      await say(c, 'B', 'Add a sum function to src/math.js.');
      expect([await denied(c, 'A'), await denied(c, 'B')]).toEqual([true, false]);
      await say(c, ...lift);
      expect(await denied(c, 'A'), lift.join()).toBe(false);
    }
  });

  it('an acknowledgement or a status question from another session is not an explicit resume', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    await say(c, 'B', 'ok');
    await say(c, 'B', 'đang làm gì vậy?');
    expect(await denied(c, 'A')).toBe(true);
    expect(await denied(c, 'B')).toBe(true);
  });

  it('an unrelated authorized task in another mission keeps working while the stopped task stays blocked', async () => {
    const c = await setup('A');
    await say(c, 'A', WORK);
    await say(c, 'A', 'stop');
    fork(c);
    await say(c, 'OTHER', 'Add a CSV export to the reports page.');
    expect(midOf(c, 'OTHER')).not.toBe(midOf(c, 'A'));
    expect(await denied(c, 'OTHER')).toBe(false);
    expect(await denied(c, 'A')).toBe(true);
    // and the unrelated mission can still start jobs
    expect((await startJob({ projectRoot: c.projectRoot, missionId: midOf(c, 'OTHER'), jobId: 'jo', kind: 'tests', candidate: 'c' })).ok).toBe(true);
  });
});
