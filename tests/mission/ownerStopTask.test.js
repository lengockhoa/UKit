// V5-09: owner STOP covers the whole task (goal, dispatches, checkpoint); only an explicit order resumes.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { standingOwnerStop } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { readEvents, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id, bg = true) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: bg } });
const ctxOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '');
const standing = (c) => Boolean(standingOwnerStop(listPrompts(c.projectRoot, c.missionId)));
const gateDeny = async (c) => {
  const r = await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent' } });
  return r.stdout.includes('deny');
};

describe('owner STOP on the whole task', () => {
  it('a STOP recorded while the dispatch waits for the mission lock refuses that dispatch', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    let pending; let recording;
    const held = await withMissionLock(c.projectRoot, c.missionId, async () => {
      pending = dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'racer', description: 'racer', background: true });
      // The journal line is written synchronously before recordPrompt awaits the lock for its event.
      recording = recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'dừng lại', ownerStop: true });
      await new Promise((r) => setTimeout(r, 50));
    }, { deadlineMs: 2000 });
    expect(held.ok).toBe(true);
    const r = await pending; await recording;
    expect(r.ownerStop).toBe(true);
    const end = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data?.toolUseId === 'racer');
    expect(end?.data?.reason ?? end?.data?.status).toMatch(/owner-stop/);
  });
  it('STOP lists running dispatches, writes a checkpoint, stops the goal', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'bg1'); await agent(c, 'fg1', false);
    const out = ctxOf(await say(c, 'stop'));
    expect(out).toContain('[owner STOP]');
    expect(out).toContain('TaskStop');
    expect(out).toContain('bg1');
    expect(out).toContain('fg1');
    expect(latestCheckpoint(c.projectRoot, c.missionId)?.trigger).toBe('owner-stop');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.stopped).toBeTruthy();
    expect(g.dispatches.every((d) => d.stopRequested)).toBe(true);
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'goal.stop');
    expect(ev.data.running.sort()).toEqual(['bg1', 'fg1']);
  });
  it('journal STOP blocks the gate and a new background dispatch job', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'bg1');
    await say(c, 'dừng lại');
    expect(standing(c)).toBe(true);
    expect(await gateDeny(c)).toBe(true);
    const r = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'late', description: 'late', background: true });
    expect(r.jobStarted).toBe(false);
    expect(r.jobReason).toBe('owner-stop');
    expect(r.ownerStop).toBe(true);
    // The refused dispatch is closed at once and holds no slot.
    const end = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'late');
    expect(end.data).toMatchObject({ status: 'killed', reason: 'owner-stop' });
  });
  it('the mission hook denies a new subagent (foreground too) under a standing journal STOP; a resume allows it', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await say(c, 'stop');
    const d = JSON.parse((await agent(c, 'fg-late', false)).stdout).hookSpecificOutput;
    expect(d).toMatchObject({ permissionDecision: 'deny' });
    expect(d.permissionDecisionReason).toMatch(/Owner STOP is in effect/);
    await say(c, 'tiếp tục');
    expect((await agent(c, 'fg-next', false)).stdout).not.toContain('deny');
  });
  it.each(["what's the status?", 'ok', 'okay', 'ừ', 'được', 'yes', '👍', 'dạ ok nhé', 'đang làm gì vậy?', "don't publish anything"])('"%s" does not lift the STOP', async (q) => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await say(c, 'stop');
    await say(c, q);
    expect(standing(c)).toBe(true);
    expect(await gateDeny(c)).toBe(true);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
  });
  it.each(['tiếp tục', 'ok tiếp tục đi', 'continue', 'làm tiếp đi', 'resume the export work', 'go on'])('"%s" lifts the STOP', async (t) => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'bg1');
    await say(c, 'stop');
    await say(c, t);
    expect(standing(c)).toBe(false);
    expect(await gateDeny(c)).toBe(false);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.stopped).toBeNull();
    expect(g.dispatches[0].status).toBe('killed');
  });
  it('a stop-requested background job ends cancelled when its notification arrives', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'bg1');
    await say(c, 'stop');
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>bg1</tool-use-id><status>completed</status></task-notification>' });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end').map((e) => e.data.outcome)).toEqual(['cancelled']);
  });
  it('fails open: no mission data and a broken journal never throw or block', async () => {
    const c = await setup();
    expect((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: 'nobody' } })).code).toBe(0);
    await say(c, 'stop');
    const dir = path.join(c.projectRoot, '.ukit');
    fs.rmSync(dir, { recursive: true, force: true });
    expect(await gateDeny({ ...c, sessionKey: 'other' })).toBe(false);
    expect((await say(c, 'stop')).code).toBe(0);
  });
});
