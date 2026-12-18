// @test-size medium
// V5-04 W5-4: STOP with active nested work and a queued (denied) child, owned-only cancellation, late results kept at
// their origin, rejoin with running children, nested starts at one free slot and at full occupancy (installed hook path).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readPlan, setPlan, setCandidate } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';

afterEach(cleanRoots);
const setup = async (k) => { const c = await baseSetup(k); await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'parallel work', milestones: [{ id: 'm1' }] }); return c; };
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, sid) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (c, id, bg = true, sid) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: bg } }, sid);
const notify = (c, id, status = 'completed', sid) => say(c, `<task-notification><tool-use-id>${id}</tool-use-id><status>${status}</status></task-notification>`, sid);
const denied = (r) => Boolean(r.stdout) && JSON.parse(r.stdout).hookSpecificOutput?.permissionDecision === 'deny';
const ctxOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext || '' : '');
const running = (c, sid = c.sessionKey) => (goalStatus(c.projectRoot, c.missionId, sid)?.dispatches || []).filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();
const job = (c, id) => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === `dispatch-${id}`);
const cfgCap = (c, n) => {
  // project config lowers the cap so full occupancy is reachable cheaply
  return import('node:fs').then((fs) => { const p = `${c.projectRoot}/.ukit/storage`; fs.mkdirSync(p, { recursive: true }); fs.writeFileSync(`${p}/config.json`, JSON.stringify({ orchestration: { maxConcurrentSubagents: n } })); });
};

describe('STOP with active nested work and a queued child', () => {
  // V5-04 #402
  it('stops a root with active nested work; the queued (cap-denied) child is never started and holds no slot', async () => {
    const c = await setup();
    await cfgCap(c, 2);
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'root');
    await agent(c, 'nested');
    const queued = await agent(c, 'queued');
    expect(denied(queued)).toBe(true);
    const out = ctxOf(await say(c, 'stop'));
    expect(out).toContain('root');
    expect(out).toContain('nested');
    expect(out).not.toContain('queued');
    const retry = await agent(c, 'queued-retry');
    expect(denied(retry)).toBe(true);
    expect(JSON.parse(retry.stdout).hookSpecificOutput.permissionDecisionReason).toMatch(/Owner STOP/);
    expect(running(c)).toEqual(['nested', 'root']);
  });

  // V5-04 #204
  it('the STOP names only owned active work: ended and foreign-session children are not listed', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'mine-live');
    await agent(c, 'mine-done', false);
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'mine-done', tool_response: { content: 'done' } });
    await say(c, 'implement the import feature in src/import.js', 'other');
    await agent(c, 'theirs', true, 'other');
    const out = ctxOf(await say(c, 'stop'));
    expect(out).toMatch(/TaskStop by id\): mine-live/);
    expect(out).not.toContain('mine-done');
    expect(out).not.toContain('theirs');
    expect(running(c, 'other')).toEqual(['theirs']);
  });

  // V5-04 #206
  it('a late result after STOP is kept on its originating job and candidate, never applied as success', async () => {
    const c = await setup();
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-one' });
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'late');
    await say(c, 'stop');
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-two' });
    await notify(c, 'late', 'completed');
    const j = job(c, 'late');
    expect(j).toMatchObject({ status: 'cancelled', reported: 'success', candidate: 'cand-one', key: 'late' });
    expect(j.stale).toBe(true);
    const d = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'late');
    expect(d.data.candidate).toBe('cand-one');
  });

  // V5-04 #408
  it('discriminates STOP, failure and takeover: each path yields its own distinct disposition', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'fails');
    await notify(c, 'fails', 'failed');
    await agent(c, 'stopped');
    await say(c, 'stop');
    await notify(c, 'stopped', 'completed');
    expect(job(c, 'fails').status).toBe('failure');
    expect(job(c, 'stopped')).toMatchObject({ status: 'cancelled', reported: 'success' });
    const { acquireController } = await import('../../template_project/.claude/ukit/runtime/mission/controller.mjs');
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other' });
    await say(c, 'implement the import feature in src/import.js', 'other');
    const r = await agent(c, 'fenced');
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason).toMatch(/controller lease/);
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch' && e.data.toolUseId === 'fenced')).toHaveLength(0);
  });

  // V5-04 #210
  it('STOP keeps supported input semantics: a resumed owner request admits work again, notification still ends it', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'a1');
    await say(c, 'stop');
    expect(denied(await agent(c, 'a2'))).toBe(true);
    await say(c, 'continue with the export feature now');
    expect(denied(await agent(c, 'a3'))).toBe(false);
    await notify(c, 'a3', 'completed');
    expect(job(c, 'a3').status).toBe('success');
  });
});

describe('nested occupancy and rejoin', () => {
  // V5-04 #265
  it('a nested start with one free slot is admitted and at full occupancy is denied naming the cap', async () => {
    const c = await setup();
    await cfgCap(c, 3);
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'root');
    await agent(c, 'n1');
    expect(denied(await agent(c, 'n2'))).toBe(false);
    const full = await agent(c, 'n3');
    expect(denied(full)).toBe(true);
    expect(JSON.parse(full.stdout).hookSpecificOutput.permissionDecisionReason).toBe('3 subagents already running for this task; wait for one to finish or run it inline.');
    expect(running(c)).toEqual(['n1', 'n2', 'root']);
  });

  // V5-04 #244
  it('a ninth request is denied, then admitted once a slot opens through a notification', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    for (let i = 0; i < 8; i++) expect(denied(await agent(c, `w${i}`))).toBe(false);
    expect(denied(await agent(c, 'ninth'))).toBe(true);
    await notify(c, 'w3');
    expect(denied(await agent(c, 'ninth-again'))).toBe(false);
    expect(running(c)).toHaveLength(8);
  });

  // V5-04 #266
  it('a rejoining session sees the existing root and nested children running with a do-not-relaunch next action', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'root');
    await agent(c, 'nested');
    const { text } = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'rejoined' });
    expect(text).toMatch(/\[from a previous session\]/);
    expect(text).toMatch(/- root \[running, background\].*await its result \(do not relaunch\)/);
    expect(text).toMatch(/- nested \[running, background\].*await its result \(do not relaunch\)/);
  });

  // V5-04 #8
  it('the goal identity is the same for dispatch, background shell job and their plan jobs', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await agent(c, 'g1');
    await hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'b1', tool_input: { command: 'npx eslint src', run_in_background: true }, tool_response: 'Command running in background with ID: bsh9' });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs.map((j) => [j.taskId, j.goalId])).toEqual([['bsh9', g.goalId]]);
    expect(g.dispatches[0].goalId).toBe(g.goalId);
    const plan = readPlan(c.projectRoot, c.missionId).jobs;
    expect(plan.find((j) => j.jobId === 'dispatch-g1').owner).toBe(g.goalId);
    expect(plan.find((j) => j.jobId === 'bash-bsh9').owner).toBe(g.goalId);
  });
});
