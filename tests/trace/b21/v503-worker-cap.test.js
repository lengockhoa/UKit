// b21 lane 4 — one primary integration owner + the task-wide worker cap + lower effective host
// limits, through the real dispatch hook (mission-capture.mjs → hooks.mjs → goal.dispatchStart)
// and the real controller lease / role-flow selection.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { selectRoleFlow } from '../../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const setup = async (config) => {
  const c = await baseSetup();
  fs.mkdirSync(path.join(c.projectRoot, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
  return c;
};
const pre = (c, id, harness) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...(harness ? { ukit_harness: harness } : {}), tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } } });
const denyReason = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecisionReason : '');
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);

describe('V5-03/V5-05 one integration owner, task-wide worker cap and lower host limits', () => {
  it('[V5-03:015][V5-05:015] the Director is the single integration owner (lease holder dispatches, another session is refused; QC only on the integrated candidate), the task-wide cap of 8 denies the ninth worker, and a lower host limit (codex 3) is the effective cap while a higher one (omp 12) is ignored', async () => {
    const cfg = { orchestration: { hostSubagentLimits: { codex: 3, omp: 12 } } };

    // one primary integration owner: role flow puts integration + canonical state on the Director, QC targets the integrated candidate
    const rf = selectRoleFlow({ newBehavior: true, testsChanged: true });
    expect(rf.director).toEqual({ role: 'Director', owns: ['integration', 'canonical-state'], integratesBefore: 'QC' });
    expect(rf.flow.find((f) => f.role === 'QC')).toMatchObject({ status: 'run', target: 'integrated-candidate' });
    expect(rf.flow.filter((f) => f.role === 'Director')).toHaveLength(0); // the owner is never a worker role
    // a second session cannot become a parallel owner: with the lease held, only the holder may dispatch
    const own = await setup(cfg);
    expect((await acquireController({ projectRoot: own.projectRoot, missionId: own.missionId, sessionKey: own.sessionKey })).ok).toBe(true);
    const other = await dispatchStart({ projectRoot: own.projectRoot, missionId: own.missionId, sessionKey: 'other-session', toolUseId: 'x1', cap: 8 });
    expect(other).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect((await dispatchStart({ projectRoot: own.projectRoot, missionId: own.missionId, sessionKey: own.sessionKey, toolUseId: 'x2', cap: 8 })).ok).toBe(true);

    // task-wide cap: Claude Code admits eight, the ninth is denied with the cap reason
    const cl = await setup(cfg);
    for (let i = 0; i < 8; i++) expect((await pre(cl, `cl${i}`)).stdout).toBe('');
    expect(denyReason(await pre(cl, 'cl8'))).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');

    // lower effective host limit: codex 3 → the fourth codex dispatch is denied and the record names the controlling bound
    const cx = await setup(cfg);
    for (let i = 0; i < 3; i++) expect((await pre(cx, `cx${i}`, 'codex')).stdout).toBe('');
    expect(denyReason(await pre(cx, 'cx3', 'codex'))).toBe('3 subagents already running for this task (codex host limit); wait for one to finish or run it inline.');
    expect(disp(cx, 'cx0').data).toMatchObject({ cap: 3, capBound: 'host:codex' });

    // counterfactual: a host limit above the task cap never raises it — omp still stops at eight
    const om = await setup(cfg);
    for (let i = 0; i < 8; i++) expect((await pre(om, `om${i}`, 'omp')).stdout).toBe('');
    expect(denyReason(await pre(om, 'om8', 'omp'))).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
    expect(disp(om, 'om0').data.cap).toBe(8);
  });
});
