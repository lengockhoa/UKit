// Sol review goals accumulate: consecutive `/ukit:sol-review <goal>` commands and a host `/goal` condition on an
// open Sol task all stay in force, reach the reviewer bundle, and surface in the Stop-gate obligations.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
let tmp; let SID; let seq = 0;

beforeEach(() => {
  SID = `sol-goals-${process.pid}-${++seq}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solgoals-')));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const activate = (goal, taskId) => {
  expect(sol.writeActivation(tmp, { sessionId: SID, goal, details: {} })).toBe(true);
  sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: taskId, expectedGoal: goal });
};
const goalsOf = (taskId) => sol.taskGoals(sol.readSolState(tmp, SID).tasks[taskId]).map((g) => g.text);

describe('sol-review goals accumulate', () => {
  it('a second /ukit:sol-review on an open task carries the first goal forward', () => {
    activate('goal A', 't1');
    activate('goal B', 't2');
    expect(goalsOf('t2')).toEqual(['goal A', 'goal B']);
    expect(sol.readSolState(tmp, SID).tasks.t1.supersededBy).toBe('t2');
    expect(sol.solObligations(tmp, SID, 't2').goals).toEqual(['goal A', 'goal B']);
  });

  it('three commands in a row keep all goals, without duplicates', () => {
    activate('goal A', 't1');
    activate('goal B', 't2');
    activate('goal A', 't3');
    expect(goalsOf('t3')).toEqual(['goal A', 'goal B']);
  });

  it('a cancelled or ĐẠT-approved task does not carry its goals', () => {
    activate('goal A', 't1');
    sol.cancelSession(tmp, SID, 'test');
    activate('goal B', 't2');
    expect(goalsOf('t2')).toEqual(['goal B']);
  });

  it('host /goal joins the open Sol task; clear and non-goal prompts are ignored', () => {
    activate('goal A', 't1');
    const meta = 'A session-scoped Stop hook is now active with condition: "ship and publish". Briefly acknowledge the goal, then start.';
    expect(sol.hostGoalCondition(meta)).toBe('ship and publish');
    expect(sol.hostGoalCondition('/goal clear')).toBeNull();
    expect(sol.hostGoalCondition('fix the login bug')).toBeNull();
    expect(sol.hostGoalCondition('<command-name>/goal</command-name>\n<command-args>run tests</command-args>')).toBe('run tests');
    expect(sol.addTaskGoal(tmp, { sessionId: SID, taskInstanceId: 't1', text: 'ship and publish' })).toBe(true);
    expect(sol.addTaskGoal(tmp, { sessionId: SID, taskInstanceId: 't1', text: 'ship and publish' })).toBe(false);
    expect(goalsOf('t1')).toEqual(['goal A', 'ship and publish']);
    const section = sol.goalsSection(sol.readSolState(tmp, SID).tasks.t1);
    expect(section).toContain('OWNER GOALS FOR THIS SOL TASK');
    expect(section).toContain('[/goal] ship and publish');
    expect(section).toContain('[/ukit:sol-review] goal A');
  });

  it('host /goal never attaches to an inactive task', () => {
    activate('goal A', 't1');
    sol.cancelSession(tmp, SID, 'test');
    expect(sol.addTaskGoal(tmp, { sessionId: SID, taskInstanceId: 't1', text: 'x' })).toBe(false);
  });

  it('legacy state without a goals array still reports its single goal', () => {
    expect(sol.taskGoals({ goal: 'old goal' })).toEqual([{ text: 'old goal', source: 'sol-review' }]);
    expect(sol.taskGoals({ goal: '' })).toEqual([]);
  });

  it('empty-arg fallback onto a cancelled task id does not revive its goals', () => {
    activate('goal A', 't1');
    sol.cancelSession(tmp, SID, 'test');
    expect(sol.writeActivation(tmp, { sessionId: SID, goal: 'goal B', details: {} })).toBe(true);
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 't1' });
    expect(goalsOf('t1')).toEqual(['goal B']);
  });

  it('a new host /goal replaces the previous host goal; /goal clear drops it; sol-review goals stay', () => {
    activate('goal A', 't1');
    sol.addTaskGoal(tmp, { sessionId: SID, taskInstanceId: 't1', text: 'host 1' });
    sol.addTaskGoal(tmp, { sessionId: SID, taskInstanceId: 't1', text: 'host 2' });
    expect(goalsOf('t1')).toEqual(['goal A', 'host 2']);
    expect(sol.isHostGoalClear('/goal clear')).toBe(true);
    expect(sol.isHostGoalClear('/goal ship it')).toBe(false);
    expect(sol.clearHostGoals(tmp, { sessionId: SID, taskInstanceId: 't1' })).toBe(true);
    expect(goalsOf('t1')).toEqual(['goal A']);
  });
});
