// V5-08: omp background Bash (details.async {state, jobId}) attaches to the Goal as a plan job; fail-open.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ompAsyncInfo, isBackgroundBashResult } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { HOOK_EVENT_MAP } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

afterEach(cleanRoots);
const NONE = { code: 0, stdout: '', stderr: '' };
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ukit_harness: 'omp', ...payload } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', subagent_type: 'g' } });
// Same shape ukit-bridge runToolResult builds: details carried into tool_output + tool_response.
const ompResult = (c, jobId, state, event = 'PostToolUse') => {
  const details = { async: { state, jobId } };
  const out = { output: 'x', stdout: 'x', isError: event === 'PostToolUseFailure', details };
  return hook(c, { hook_event_name: event, tool_name: 'Bash', tool_use_id: `t-${jobId}-${state}`, tool_input: { command: 'yarn test' }, tool_output: out, tool_response: { ...out, content: [] }, tool_result: { details } });
};
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const withGoal = async () => { const c = await setup(); await prompt(c, 'Run the full test suite and fix failures.'); await agent(c, 'toolu_a'); return c; };

describe('omp background Bash as goal job', () => {
  it('running ack starts a job with the host job id; completed result ends it', async () => {
    const c = await withGoal();
    expect(await ompResult(c, 'bg_1', 'running')).toEqual(NONE);
    let g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs[0]).toMatchObject({ taskId: 'bg_1', kind: 'bash', status: 'running' });
    expect(kinds(c, 'job.start')[0].data).toMatchObject({ jobId: 'bash-bg_1', hostId: 'bg_1' });
    await ompResult(c, 'bg_1', 'completed');
    g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs[0].status).toBe('completed');
    expect(kinds(c, 'job.end')[0].data.outcome).toBe('success');
  });
  it('the running omp job is an open goal job (restore source)', async () => {
    const c = await withGoal();
    await ompResult(c, 'bg_7', 'running');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs.some((j) => j.taskId === 'bg_7')).toBe(true);
  });
  it.each([['failed', 'failure', 'PostToolUseFailure'], ['cancelled', 'cancelled', 'PostToolUse']])('terminal state %s -> outcome %s', async (state, outcome, event) => {
    const c = await withGoal();
    await ompResult(c, 'bg_2', 'running');
    await ompResult(c, 'bg_2', state, event);
    expect(kinds(c, 'job.end')[0].data.outcome).toBe(outcome);
  });
  it('replayed end and duplicate start do not double-apply', async () => {
    const c = await withGoal();
    await ompResult(c, 'bg_3', 'running');
    await ompResult(c, 'bg_3', 'running');
    await ompResult(c, 'bg_3', 'completed');
    await ompResult(c, 'bg_3', 'completed');
    expect(kinds(c, 'job.start')).toHaveLength(1);
    expect(kinds(c, 'job.end')).toHaveLength(1);
  });
  it('end for an unknown job, or a launch with no goal, is a silent no-op', async () => {
    const c = await withGoal();
    expect(await ompResult(c, 'bg_9', 'completed')).toEqual(NONE);
    expect(kinds(c, 'job.end')).toHaveLength(0);
    const fresh = await setup();
    expect(await ompResult(fresh, 'bg_4', 'running')).toEqual(NONE);
    expect(kinds(fresh, 'job.start')).toHaveLength(0);
  });
  it('foreground omp Bash and odd async shapes are ignored', async () => {
    const c = await withGoal();
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'f1', tool_input: { command: 'ls' }, tool_output: { output: 'a', details: { wallTimeMs: 3 } } });
    await ompResult(c, 'bg_5', 'weird');
    await ompResult(c, '', 'running');
    expect(kinds(c, 'job.start')).toHaveLength(0);
  });
  it('malformed payloads fail open', async () => {
    const c = await withGoal();
    expect(await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_output: { details: { async: 'running' } } })).toEqual(NONE);
    expect(await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_output: null, tool_response: 5 })).toEqual(NONE);
  });
  it('payload parsing helpers', () => {
    expect(ompAsyncInfo({ tool_output: { details: { async: { state: 'Running', jobId: 'bg_1' } } } })).toEqual({ jobId: 'bg_1', state: 'running' });
    expect(ompAsyncInfo({})).toBeNull();
    expect(isBackgroundBashResult({ tool_name: 'Read', hook_event_name: 'PostToolUse', tool_output: { details: { async: { state: 'running', jobId: 'b' } } } })).toBe(false);
    expect(isBackgroundBashResult({ tool_name: 'Bash', hook_event_name: 'PostToolUseFailure', tool_output: { details: { async: { state: 'running', jobId: 'b' } } } })).toBe(false);
  });
  it('async:true finite call with only the observed "Backgrounded as job" text attaches; a named service does not', async () => {
    const c = await withGoal();
    const out = { output: 'Backgrounded as job bg_20', details: {} };
    const call = (input, id) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'sleep 60', ...input }, tool_output: out, tool_response: { ...out, content: [{ type: 'text', text: out.output }] } });
    await call({ name: 'svc' }, 'n1');
    await call({}, 'n2');
    expect(kinds(c, 'job.start')).toHaveLength(0);
    await call({ async: true }, 'n3');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0]).toMatchObject({ taskId: 'bg_20', kind: 'bash', status: 'running' });
  });
  it('omp bridge routes Bash tool results to mission-capture', () => {
    expect(HOOK_EVENT_MAP.tool_result.Bash).toContain('mission-capture.mjs');
  });
});
