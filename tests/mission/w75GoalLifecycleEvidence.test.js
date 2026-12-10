// V5-02 wave 7: first dispatch, races, unrelated goals, subordinate work and job replay, proven on the real hook path.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart, goalStatus, recordGoalWork } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const hookAs = (c, sid, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: sid, ...payload } });
const prompt = (c, text, sid = c.sessionKey) => hookAs(c, sid, { hook_event_name: 'UserPromptSubmit', prompt: text });
const agent = (c, id, sid = c.sessionKey) => hookAs(c, sid, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', subagent_type: 'g' } });
const bgLaunch = (c, id, taskId) => hookAs(c, c.sessionKey, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const notify = (c, taskId, status) => prompt(c, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const LONG = 'Refactor the payment module, update every caller, add regression tests and make sure the whole suite is green before you stop.';

describe('first dispatch and races', () => {
  // V5-02 #487
  it('an ordinary long request alone activates nothing and the first dispatch activates one goal owned by that prompt', async () => {
    const c = await setup();
    await prompt(c, LONG);
    expect(kinds(c, 'goal.activate')).toHaveLength(0);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
    await agent(c, 'toolu_1');
    const act = kinds(c, 'goal.activate');
    expect(act).toHaveLength(1);
    expect(act[0].sessionKey).toBe(c.sessionKey);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toBe(act[0].data.goalId);
    expect(g.promptId).toBeTruthy();
  });

  // V5-02 #488
  it('six racing first dispatches produce exactly one durable activation and six logical dispatches on one goal id', async () => {
    const c = await setup();
    await prompt(c, LONG);
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    await Promise.all(ids.map((id) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, cap: 8 })));
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
    const ds = kinds(c, 'dispatch');
    expect(ds).toHaveLength(6);
    expect(new Set(ds.map((e) => e.data.goalId)).size).toBe(1);
    expect(ds[0].data.goalId).toBe(kinds(c, 'goal.activate')[0].data.goalId);
  });

  // V5-02 #488
  it('replaying the same tool use id never creates a second logical dispatch', async () => {
    const c = await setup();
    await prompt(c, LONG);
    await Promise.all([agent(c, 'dup'), agent(c, 'dup'), agent(c, 'dup')]);
    await agent(c, 'dup');
    expect(kinds(c, 'dispatch')).toHaveLength(1);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });
});

describe('unrelated goals and subordinate work', () => {
  // V5-02 #490
  it('a distinct task starting in another session leaves the first active goal untouched and open', async () => {
    const c = await setup('sA');
    await prompt(c, LONG);
    await agent(c, 'a1');
    const before = goalStatus(c.projectRoot, c.missionId, 'sA');
    await prompt(c, 'Write release notes for the billing service and double check the wording.', 'sB');
    await agent(c, 'b1', 'sB');
    const after = goalStatus(c.projectRoot, c.missionId, 'sA');
    const other = goalStatus(c.projectRoot, c.missionId, 'sB');
    expect(other.goalId).not.toBe(before.goalId);
    expect(after.goalId).toBe(before.goalId);
    expect(after.stopped).toBeNull();
    expect(after.dispatches.map((d) => d.toolUseId)).toEqual(['a1']);
    expect(other.dispatches.map((d) => d.toolUseId)).toEqual(['b1']);
    expect(kinds(c, 'goal.close')).toHaveLength(0);
  });

  // V5-02 #491
  it('a subagent, a background shell job and a Sol call all advance the same root goal', async () => {
    const c = await setup();
    await prompt(c, LONG);
    await agent(c, 'toolu_a');
    await bgLaunch(c, 'tb1', 'bq1');
    const w = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'advise', ref: 'sol-1' } });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs).toHaveLength(1);
    expect(g.jobs[0].goalId).toBe(g.goalId);
    expect(g.work.at(-1)).toMatchObject({ goalId: g.goalId, kind: 'sol', stage: 'advise' });
    expect(w.goalId).toBe(g.goalId);
    expect(kinds(c, 'goal.activate')).toHaveLength(1);
  });
});

describe('job result used once', () => {
  // V5-02 #492
  it('a replayed launch and a repeated or contradicting notification end the job and its plan job exactly once', async () => {
    const c = await setup();
    await prompt(c, LONG);
    await agent(c, 'toolu_a');
    await bgLaunch(c, 'tb1', 'bq9');
    await bgLaunch(c, 'tb1', 'bq9');
    await notify(c, 'bq9', 'completed');
    await notify(c, 'bq9', 'completed');
    await notify(c, 'bq9', 'failed');
    expect(kinds(c, 'goal.job')).toHaveLength(1);
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
    expect(kinds(c, 'job.end')).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('completed');
    expect(kinds(c, 'job.end')[0].data).toMatchObject({ jobId: 'bash-bq9', outcome: 'success' });
  });
});

describe('Vietnamese outcome report', () => {
  const CLOSURE = { verdict: 'open', status: 'open', requirements: { satisfied: 4, total: 5 }, items: [{ id: 'R-5' }] };
  const VI = [
    'Đã làm: lần gọi đầu tiên kích hoạt đúng một Goal, các lần gọi song song không tạo thêm Goal.',
    'Đã kiểm chứng: 4/5 yêu cầu đã có bằng chứng; kết quả tác vụ nền chỉ được dùng một lần.',
    'Cần làm thêm: yêu cầu thứ năm còn mở.',
  ].join('\n');
  // V5-02 #486
  it('a Vietnamese report with concrete verified behavior passes and the English equivalent is rejected', () => {
    expect(checkOwnerReport({ reply: VI, closure: CLOSURE, releases: [] })).toEqual({ ok: true, findings: [] });
    const en = 'Done: the first call activates exactly one Goal. Verified: 4/5 requirements have evidence. Remaining: the fifth requirement is open.';
    expect(checkOwnerReport({ reply: en, closure: CLOSURE }).findings.map((f) => f.code)).toContain('wrong-language');
  });
});
