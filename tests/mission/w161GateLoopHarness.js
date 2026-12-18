// Shared helpers for the wave-16 plan-gate (false continuation loop) proofs.
import { cleanRoots, setup } from './_wp3-helpers.js';
import { setPlan, setCandidate, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import * as store from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { evaluatePlanGate, MISSION_GATE_MAX_SAME } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

export { cleanRoots, setup, store, readPlan, MISSION_GATE_MAX_SAME };
export const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
export async function planned(milestones = [{ id: 'M1', title: 'impl' }]) {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'export', milestones });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}
// One Stop of the host: returns the merged decision of the plan lane.
export const stopOnce = (c, now = Date.now()) => evaluatePlanGate({ merged: { decision: 'allow' }, projectRoot: c.projectRoot, missionId: c.missionId, store, now });
export const verdictOf = (o) => (o?.decision === 'block' ? 'block' : /SUSPENDED/.test(o?.systemMessage || '') ? 'suspended' : 'other');
