// Seen in an installed Claude Code run: the session ended its turn to wait for its own running suite, and the mission gate
// blocked it twice, so it polled a job whose result would have woken it. The gate must release while that job runs and
// ask for the open items again once it has ended.
import { afterEach, describe, expect, it } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { evaluateMissionGate } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, feed, setup } from './_wp3-helpers.js';

afterEach(cleanRoots);
const hook = (c, p) => runHook({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, ...p } });
const bg = (c, id) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `t-${id}`, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', backgroundTaskId: id } });
const gate = (c, sid = c.sessionKey) => evaluateMissionGate({ merged: { decision: null }, projectRoot: c.projectRoot, payload: { session_id: sid } });
async function ctx() {
  const c = await setup(); await feed(c, 'Fix src/invoice.js rounding and run the suite');
  await hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', tool_input: { description: 'w', subagent_type: 'general-purpose', prompt: 'Fix the rounding rule in src/invoice.js.' } });
  await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'w1', tool_input: {}, tool_response: { content: [{ type: 'text', text: 'done' }] } });
  return c;
}

describe('the mission gate and a job of the same session', () => {
  it('lets the turn end while the job runs, without calling the work complete', async () => {
    const c = await ctx(); await bg(c, 'bg1');
    const r = await gate(c);
    expect(r.decision).not.toBe('block'); expect(r.systemMessage).toMatch(/waiting on 1 background job\(s\) of this session \(bg1\)/); expect(r.systemMessage).toMatch(/stay open and unverified/);
    expect((await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).verdict).toBe('not-closable');
  });
  it('asks for the open items again once the job has ended', async () => {
    const c = await ctx(); await bg(c, 'bg1');
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'TaskStop', tool_use_id: 'k', tool_input: { task_id: 'bg1' }, tool_response: { message: 'Successfully stopped task: bg1', task_id: 'bg1', task_type: 'local_bash' } });
    expect(readEventsOfKinds(c.projectRoot, c.missionId, ['goal.job.end'])).toHaveLength(1);
    expect((await gate(c)).decision).toBe('block');
  });
  it('a job of one session does not excuse another session', async () => {
    const c = await ctx(); await bg(c, 'bg1');
    expect((await gate(c, 'other')).systemMessage || '').not.toMatch(/waiting on/);
  });
});
