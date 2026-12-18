// Wave 6 (N=1): V5-05 effective worker route derived from the host native observation, and Goal identity across background / stop / resume.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus, stopGoal, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { missionDir, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const CFG = { orchestration: {} };
const IMPL = 'Implement the change in app.js and add a unit test';
const pre = (c, id, input, more = {}) => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, ...more } });
const post = (c, id, response) => dispatchStep({ projectRoot: c.projectRoot, config: CFG, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: {}, tool_response: response } });
const view = (c, id) => goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === id);
const endOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);

describe('effective worker route from native observation', () => {
  // V5-05 #67
  it('a host that serves a different class than the lane tier is recorded as a transformed route with the derived effective tier', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'impl', prompt: IMPL, model: 'sonnet' });
    expect(view(c, 'a').tier).toBe('code');
    await post(c, 'a', { content: 'ok', model: 'claude-opus-5' });
    expect(endOf(c, 'a').data.observedTier).toBe('smart');
    expect(view(c, 'a')).toMatchObject({ tier: 'code', observedModel: 'claude-opus-5', effectiveTier: 'smart', routeTransformed: true });
  });
  // V5-05 #67
  it('an observation in the requested class is not flagged transformed and an unknown model derives no tier', async () => {
    const c = await setup();
    await pre(c, 'b', { description: 'impl', prompt: IMPL });
    await post(c, 'b', { content: 'ok', model: 'claude-sonnet-5' });
    expect(view(c, 'b')).toMatchObject({ effectiveTier: 'code', routeTransformed: false });
    await pre(c, 'c', { description: 'impl2', prompt: `${IMPL} in lib.js` });
    await post(c, 'c', { content: 'ok', model: 'vendor-x-1' });
    const v = view(c, 'c');
    expect(v.observedModel).toBe('vendor-x-1');
    expect(v.effectiveTier).toBeUndefined();
    expect(v.routeTransformed).toBeUndefined();
  });
  // V5-05 #67
  it('with no native observation nothing is derived, the requested lane tier stays the only claim', async () => {
    const c = await setup();
    await pre(c, 'd', { description: 'impl', prompt: IMPL });
    await post(c, 'd', { content: 'ok' });
    const v = view(c, 'd');
    expect(v.status).toBe('completed');
    expect(v.observedModel).toBeUndefined();
    expect(v.effectiveTier).toBeUndefined();
  });
  // V5-05 #67
  it('the derived effective route survives a rebuild of the fold from the journal', async () => {
    const c = await setup();
    await pre(c, 'e', { description: 'impl', prompt: IMPL });
    await post(c, 'e', { content: 'ok', model: 'claude-haiku-4-5' });
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), { force: true });
    expect(view(c, 'e')).toMatchObject({ tier: 'code', effectiveTier: 'lite', routeTransformed: true });
  });
});

describe('Goal identity across background work, stop and resume', () => {
  // V5-05 #8
  it('one Goal id is kept by a background dispatch, an owner stop, a resume and a later dispatch', async () => {
    const c = await setup();
    await pre(c, 'bg', { description: 'impl', prompt: IMPL, run_in_background: true });
    const goalId = goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId;
    expect(view(c, 'bg').goalId).toBe(goalId);
    const stop = await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(stop.goalId).toBe(goalId);
    expect(stop.running.map((r) => r.toolUseId)).toEqual(['bg']);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeTruthy();
    expect((await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey })).resumed).toBe(true);
    await pre(c, 'after', { description: 'impl', prompt: 'Implement the change in other.js and add a unit test' });
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toBe(goalId);
    expect(g.stopped).toBeFalsy();
    expect(g.dispatches.find((d) => d.toolUseId === 'after').goalId).toBe(goalId);
    expect(g.dispatches.find((d) => d.toolUseId === 'bg').status).toBe('killed');
  });
});
