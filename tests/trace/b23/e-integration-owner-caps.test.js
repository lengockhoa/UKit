// @test-size small
// b23 lane E: ONE primary integration owner (controller lease with fencing generation) while the task-wide worker cap and a lower omp host limit
// bind its dispatches, through the real capture hook and the lease runtime. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController, controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const writeConfig = (c, cfg) => { const d = path.join(c.projectRoot, '.ukit', 'storage'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify(cfg)); };
const hook = (c, payload, sid) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, sid) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (c, id, sid, harness = null) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...(harness ? { ukit_harness: harness } : {}), tool_input: { description: `review module ${id}`, prompt: `Review module ${id}.`, subagent_type: 'general', run_in_background: true } }, sid);
const denyOf = (r) => { try { const o = JSON.parse(r.stdout).hookSpecificOutput; return o?.permissionDecision === 'deny' ? o.permissionDecisionReason : null; } catch { return null; } };
const starts = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
const running = (c) => starts(c).filter((e) => !readEvents(c.projectRoot, c.missionId).some((x) => x.kind === 'dispatch.end' && x.data.toolUseId === e.data.toolUseId));

describe('one primary integration owner under the worker cap and host limits', () => {
  it('[V5-09:015][V5-01:015] the lease holder is the only dispatcher; the lower omp host limit (2) caps it, a second session of the task is refused without taking a slot, and after the lease expires exactly one new holder (next generation) takes over while the old one is fenced out', async () => {
    const c = await setup('primary');
    writeConfig(c, { orchestration: { hostSubagentLimits: { omp: 2 } } });
    await say(c, 'Review every module of the reports service.', 'primary');
    const t0 = Date.now();
    expect(await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'primary', ttlMs: 1000, now: t0 - 3600000 })).toMatchObject({ ok: true, generation: 1 });
    // the grant has expired: the first dispatching session becomes the holder; nothing else is admitted meanwhile
    expect(denyOf(await agent(c, 'p1', 'primary', 'omp'))).toBeNull();
    const held = controllerStatus(c.projectRoot, c.missionId);
    expect(held).toMatchObject({ active: true, owner: 'primary', generation: 2 });
    expect(denyOf(await agent(c, 'p2', 'primary', 'omp'))).toBeNull();
    expect(denyOf(await agent(c, 'p3', 'primary', 'omp'))).toContain('2 subagents already running for this task (omp host limit)');
    expect(denyOf(await agent(c, 's1', 'secondary', 'omp'))).toContain('Another session holds the controller lease');
    expect(running(c).map((e) => e.data.toolUseId).sort()).toEqual(['p1', 'p2']);
    expect(starts(c).filter((e) => e.data.toolUseId === 'p1' || e.data.toolUseId === 'p2').every((e) => e.data.controllerGeneration === 2 && e.data.cap === 2)).toBe(true);
    // holder dies: its lease expires; exactly one new holder, next generation, and the old holder is refused
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'primary', ttlMs: 1000, now: t0 - 3600000 });
    expect(denyOf(await agent(c, 's2', 'secondary', 'omp'))).toBeNull(); // the expired lease passes to the first session that dispatches
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ active: true, owner: 'secondary', generation: 3 });
    expect(denyOf(await agent(c, 'p4', 'primary', 'omp'))).toContain('Another session holds the controller lease');
  });

  it('[V5-09:015][V5-01:015] cap-and-host-limit: one lease holder, mixed hosts: the lower omp host limit (2) binds omp dispatches, the task-wide cap of 8 binds Claude Code dispatches whose own host limit (8) is not lower, and a second session adds no worker', async () => {
    const c = await setup('primary');
    writeConfig(c, { orchestration: { hostSubagentLimits: { omp: 2, claude: 8 } } });
    await say(c, 'Review every module of the reports service.', 'primary');
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'primary' })).ok).toBe(true);
    // lower effective host limit: omp stops at 2 although the task-wide cap would allow 8
    expect(denyOf(await agent(c, 'o1', 'primary', 'omp'))).toBeNull();
    expect(denyOf(await agent(c, 'o2', 'primary', 'omp'))).toBeNull();
    expect(denyOf(await agent(c, 'o3', 'primary', 'omp'))).toContain('2 subagents already running for this task (omp host limit)');
    // task-wide cap: the Claude host limit is not lower, so the cap of 8 applies (2 omp workers already count toward it)
    for (let i = 1; i <= 6; i++) expect(denyOf(await agent(c, `k${i}`, 'primary', 'claude'))).toBeNull();
    expect(running(c)).toHaveLength(8);
    const d = denyOf(await agent(c, 'k7', 'primary', 'claude'));
    expect(d).toContain('8 subagents already running for this task');
    expect(d).not.toContain('host limit');
    // a lower host limit still binds omp once the lease holder is at the cap, and a second session adds no worker
    expect(denyOf(await agent(c, 'o4', 'primary', 'omp'))).toContain('subagents already running for this task');
    expect(denyOf(await agent(c, 'x1', 'secondary', 'claude'))).toContain('Another session holds the controller lease');
    expect(running(c)).toHaveLength(8);
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 'primary', generation: 1 });
  });
});
