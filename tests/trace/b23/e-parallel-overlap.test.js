// @test-size small
// b23 lane E: parallel assignments are used when dependencies, write scopes AND resource budgets allow useful overlap. The plan scheduler names the
// dependency-free work, the real dispatch hook admits it beside a running job, and each limit is held back by the component that owns it: the dispatch hook
// holds back an overlapping write scope and a second heavy job, the plan scheduler withholds the milestone whose dependency is unmet
// (M4 is listed BEFORE M3, so dropping the dependency check would change the pick). 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, startJob, readPlan, nextStep, updateMilestone } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleReport } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, prompt, files) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: prompt, prompt, subagent_type: 'general', run_in_background: true, ...(files ? { files } : {}) } });
const decision = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision; } catch { return 'none'; } };
const endReason = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id)?.data.reason;
const running = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();

describe('parallel assignments only where dependencies, write scopes and resource budgets allow', () => {
  it('[V5-03:014] the scheduler picks the dependency-free milestone beside a running job; the dispatch hook runs disjoint scopes and one heavy job in parallel, and serializes an overlapping scope and a second heavy job; the scheduler withholds the earlier-listed milestone whose dependency is unmet', async () => {
    const c = await setup();
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'Ship the reports feature in three milestones.' });
    const T0 = Date.now();
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'reports', milestones: [{ id: 'M1', title: 'data layer' }, { id: 'M2', title: 'api' }, { id: 'M4', title: 'e2e', after: ['M2'] }, { id: 'M3', title: 'ui', after: ['M1'] }] });
    await updateMilestone({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'M1', status: 'done' });
    await startJob({ projectRoot: c.projectRoot, missionId: c.missionId, jobId: 'j-api', kind: 'test', blocks: 'M2', now: T0, deadlineMs: 600000 });
    // dependency: M2 is running a job; M3 (after done M1) is free, M4 (after unfinished M2) is not
    const step = nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 1 }));
    expect(step.kind).toBe('await-job');
    expect(step.ready.milestone).toBe('M3');
    expect(step.ready.milestone).not.toBe('M4'); // M4 is listed first and not done-gated: only its unmet `after: [M2]` keeps it out
    expect(step.jobs.map((j) => j.blocks)).toEqual(['M2']);
    // the scheduler's pick runs beside the job: disjoint write scopes + a first heavy job are admitted together
    expect(decision(await pre(c, 'ui1', `${step.ready.action}: edit src/ui/panel.js`, ['src/ui/panel.js']))).toBe('none');
    expect(decision(await pre(c, 'ui2', 'Edit src/ui/theme.js for the panel.', ['src/ui/theme.js']))).toBe('none');
    expect(decision(await pre(c, 'h1', 'Run the full test suite for the data layer.'))).toBe('none');
    expect(running(c)).toEqual(['h1', 'ui1', 'ui2']);
    // write scope: an overlapping scope waits for its owner
    expect(decision(await pre(c, 'ui3', 'Edit src/ui/panel.js and src/ui/index.js.', ['src/ui/panel.js', 'src/ui/index.js']))).toBe('deny');
    expect(endReason(c, 'ui3')).toBe('file-conflict');
    // resource budget: a second heavy job is held back by the heavy budget while the first runs
    expect(decision(await pre(c, 'h2', 'Run the full test suite for the ui.'))).toBe('deny');
    expect(endReason(c, 'h2')).toBe('heavy-cap');
    expect(running(c)).toEqual(['h1', 'ui1', 'ui2']);
    expect(scheduleReport({ projectRoot: c.projectRoot, missionId: c.missionId })).toMatchObject({ peakConcurrency: 3, admitted: 3 });
  });
});
