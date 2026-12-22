// omp starts a session for each worker and that session loads the same bridge. In an installed run the worker's brief was
// captured as an owner prompt and added eleven requirements to the mission.
import { afterEach, expect, it } from 'vitest';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, feed, loadGraph, setup } from './_wp3-helpers.js';

afterEach(cleanRoots);
const reqs = async (c) => Object.keys((await loadGraph({ projectRoot: c.projectRoot, missionId: c.missionId })).state.reqs).length;

it('a worker session prompt adds no owner request and cannot lift an owner STOP', async () => {
  const c = await setup();
  await feed(c, 'Fix add() in src/a.js so it returns the sum');
  const before = await reqs(c);
  const prompts = () => readEventsOfKinds(c.projectRoot, c.missionId, ['prompt']).length;
  const had = prompts();
  const say = (prompt, more) => captureStep({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, ukit_harness: 'omp', prompt, ...more } });
  await say('Create src/c.js with sub(a, b). Do not commit. README.md stays untouched.', { session_id: 'worker-1', ukit_subagent_session: true });
  expect(await reqs(c)).toBe(before);
  expect(prompts()).toBe(had);
  await say('STOP. Do not start anything else.');
  const stopped = () => readEventsOfKinds(c.projectRoot, c.missionId, ['goal.stop', 'goal.resume', 'prompt']).map((e) => e.kind);
  const held = stopped();
  await say('Continue the task and finish src/a.js.', { ukit_subagent_session: true });
  expect(stopped()).toEqual(held);
  await say('Also add mul(a, b) to src/b.js');
  expect(await reqs(c)).toBeGreaterThan(before);
});
