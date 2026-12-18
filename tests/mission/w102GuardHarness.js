// Shared helpers for the wave-10 (N=2) STOP / guard / release proofs.
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, setCandidate, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

export { cleanRoots, setup };
export const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
export const plan = (c) => readPlan(c.projectRoot, c.missionId);
export const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
export const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
export const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
// a mission with a real work order, a plan and a candidate c1 (STOP is not on)
export async function workMission(gates) {
  const c = await setup('s1');
  await say(c, 'implement the export feature in src/export.js');
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }], ...(gates ? { releaseGates: gates } : {}) });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}
