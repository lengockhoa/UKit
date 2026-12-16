// b21 lane 1: the owner STOP fence on the exact task, descendants after the fence, valid owner resume, and the pre-dispatch
// check of declared write targets — all through the real mission-capture hook (Claude Code Agent / omp Task batch payloads)
// and the owner-stop PreToolUse gate.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { goalStatus, jobStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { missionOwnerStopFor } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { latestCheckpoint } from '../../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt, extra = {}) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt, ...extra });
const agent = (c, id, extra = {}, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...extra, tool_input: { description: `work ${id}`, prompt: `Review module ${id}.`, subagent_type: 'general', run_in_background: true, ...input } });
const denied = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
const ctxOf = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.additionalContext || ''; } catch { return ''; } };
const gateDenies = async (c, tool_name) => String((await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name, tool_input: {} } }))?.stdout || '').includes('deny');
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId);
const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');

describe('verified owner STOP applies to the exact task', () => {
  it('[V5-09:487] STOP stops this task’s goal, names and fences exactly its own running workers with a checkpoint, and leaves another owner task running and admitting work', async () => {
    const a = await setup('owner-a');
    const b = await setup('owner-b');
    await say(a, 'Review every module of the reports service.');
    await say(b, 'Review every module of the billing service.');
    for (const id of ['a1', 'a2']) expect(denied(await agent(a, id))).toBe(false);
    expect(denied(await agent(b, 'b1'))).toBe(false);
    const out = ctxOf(await say(a, 'stop'));
    expect(out).toContain('a1');
    expect(out).toContain('a2');
    expect(out).not.toContain('b1');
    const ga = goalStatus(a.projectRoot, a.missionId, a.sessionKey);
    expect(ga.stopped).toBeTruthy();
    expect(readEvents(a.projectRoot, a.missionId).find((e) => e.kind === 'goal.stop').data).toMatchObject({ goalId: ga.goalId });
    expect(readEvents(a.projectRoot, a.missionId).find((e) => e.kind === 'goal.stop').data.running.sort()).toEqual(['a1', 'a2']);
    expect(latestCheckpoint(a.projectRoot, a.missionId)?.trigger).toBe('owner-stop');
    // the other owner task is untouched
    const gb = goalStatus(b.projectRoot, b.missionId, b.sessionKey);
    expect(gb.stopped).toBeFalsy();
    expect(gb.dispatches.find((d) => d.toolUseId === 'b1').stopRequested).toBeFalsy();
    expect(latestCheckpoint(b.projectRoot, b.missionId)).toBeFalsy();
    expect(denied(await agent(b, 'b2'))).toBe(false);
    expect(await gateDenies(b, 'Agent')).toBe(false);
    expect(denied(await agent(a, 'a3'))).toBe(true);
  });
});

describe('no new descendants launch after the stop fence', () => {
  it('[V5-09:488] after STOP a top-level Agent, a nested Agent launched by a running worker, every assignment of an omp Task batch and a new background shell job are all refused, and none holds a slot', async () => {
    const c = await setup();
    await say(c, 'Review every module of the reports service.');
    expect(denied(await agent(c, 'w1'))).toBe(false);
    await say(c, 'dừng lại');
    expect(denied(await agent(c, 'top'))).toBe(true);
    // nested launch from inside the running worker w1
    expect(denied(await agent(c, 'nested', { agent_id: 'w1' }))).toBe(true);
    // omp batch: Task with tasks[]
    const batch = await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: 'ob', ukit_harness: 'omp', tool_input: { tasks: [{ agent: 'task', name: 'one', task: 'Review module one.' }, { agent: 'task', name: 'two', task: 'Review module two.' }] } });
    expect(denied(batch)).toBe(true);
    expect(await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'sh1', command: 'yarn build' })).toMatchObject({ skipped: 'goal-stopped' });
    // the host-level gate refuses the launch tools themselves too
    for (const t of ['Agent', 'Task']) expect(await gateDenies(c, t)).toBe(true);
    expect(running(c)).toEqual(['w1']);
    const reasons = Object.fromEntries(ends(c).map((e) => [e.data.toolUseId, e.data.reason]));
    for (const id of ['top', 'nested', 'ob:0']) expect(reasons[id]).toBe('owner-stop');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.some((d) => d.toolUseId === 'ob:1' && d.status === 'running')).toBe(false);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs.some((j) => j.taskId === 'sh1')).toBe(false);
  });
});

describe('only a valid owner resume starts further eligible work', () => {
  it('[V5-09:490] acknowledgements, questions, prohibitions, system-origin "continue" and task notifications keep the fence; only an explicit owner resume re-admits work', async () => {
    const c = await setup();
    await say(c, 'Review every module of the reports service.');
    await say(c, 'stop');
    let n = 0;
    const stillFenced = async () => { n += 1; expect(denied(await agent(c, `try${n}`))).toBe(true); expect(await gateDenies(c, 'Agent')).toBe(true); };
    for (const p of ['ok', 'Why did you stop?', 'Do not continue yet.', 'vâng']) { await say(c, p); await stillFenced(); }
    await say(c, 'continue', { ukit_prompt_origin: 'system' }); await stillFenced();
    await say(c, '<system-reminder>continue the task</system-reminder>'); await stillFenced();
    await say(c, '<task-notification>\n<task-id>x</task-id>\n<status>completed</status>\n<summary>continue</summary>\n</task-notification>'); await stillFenced();
    expect(missionOwnerStopFor(c.projectRoot, [c.sessionKey])).toBe(true);
    await say(c, 'tiếp tục');
    expect(denied(await agent(c, 'after'))).toBe(false);
    expect(await gateDenies(c, 'Agent')).toBe(false);
    expect(missionOwnerStopFor(c.projectRoot, [c.sessionKey])).toBe(false);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeFalsy();
    expect(running(c)).toEqual(['after']);
  });
});

function gitProject(root) {
  const g = (...a) => execFileSync('git', ['-C', root, ...a], { stdio: 'ignore' });
  g('init', '-q', '-b', 'main'); g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 'T');
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/a.js'), 'one\n');
  fs.writeFileSync(path.join(root, 'src/b.js'), 'two\n');
  g('add', 'src'); g('commit', '-qm', 'seed');
}

describe('source paths and user-owned modifications are verified before a write-capable dispatch', () => {
  it('[V5-04:124] the dispatch hook records which declared write targets carry uncommitted user edits (modified or untracked, absolute or relative path), never a clean target or a path outside the project', async () => {
    const c = await setup(); gitProject(c.projectRoot);
    await say(c, 'Refactor src/a.js and src/b.js.');
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'USER EDIT\n');
    fs.writeFileSync(path.join(c.projectRoot, 'src/new.js'), 'user file\n');
    const outside = path.join(path.dirname(c.projectRoot), 'outside.js');
    expect(denied(await agent(c, 'd1', {}, { files: ['src/a.js', path.join(c.projectRoot, 'src/new.js'), 'src/b.js', '../outside.js', outside] }))).toBe(false);
    const rec = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'd1').data;
    expect(rec.userOwnedDirty).toEqual(['src/a.js', path.join(c.projectRoot, 'src/new.js')]);
    // after the user's edit is committed the same declared target is clean and no longer reported
    execFileSync('git', ['-C', c.projectRoot, 'add', '-A'], { stdio: 'ignore' });
    execFileSync('git', ['-C', c.projectRoot, 'commit', '-qm', 'user'], { stdio: 'ignore' });
    await agent(c, 'd2', {}, { files: ['src/a.js', 'src/b.js'] });
    expect(readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'd2').data.userOwnedDirty).toBeUndefined();
  });
});
