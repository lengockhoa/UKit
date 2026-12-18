// V5-04 wave 8: the slot record binds root goal, task, parent, candidate, worktree, controller and host identity;
// a lower per-host adapter limit stays effective and its controlling bound is recorded.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { resolveEffectiveCap, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setCandidate, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { validateRuntimeConfig } from '../../src/core/runtimeConfig.js';

afterEach(cleanRoots);
const setup = async (config = null) => {
  const c = await baseSetup();
  await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'parallel work', milestones: [{ id: 'm1' }] });
  if (config) { fs.mkdirSync(path.join(c.projectRoot, '.ukit', 'storage'), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'config.json'), JSON.stringify(config)); }
  return c;
};
const writeConfig = (c, config) => fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'config.json'), JSON.stringify(config));
const pre = (c, id, { harness, cwd, agentId, input = {} } = {}) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...(harness ? { ukit_harness: harness } : {}), ...(cwd ? { cwd } : {}), ...(agentId ? { agent_id: agentId } : {}), tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } } });
const disp = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const denyReason = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput?.permissionDecisionReason : '');

describe('slot record identity', () => {
  // V5-04 #63
  it('binds root goal, task, parent agent, candidate, worktree, controller generation and host on the slot record', async () => {
    const c = await setup();
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-7', version: '9.9.9' });
    const lease = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    const wt = fs.mkdtempSync(path.join(c.projectRoot, 'wt-'));
    await pre(c, 'n1', { harness: 'omp', cwd: wt, agentId: 'agent-parent-1' });
    const d = disp(c, 'n1');
    const goal = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(d.data.goalId).toBe(goal.goalId);
    expect(d.data.candidate).toBe('cand-7');
    expect(d.data.controllerGeneration).toBe(lease.generation);
    expect(d.data.host).toBe('omp');
    expect(d.engine).toBe('omp');
    expect(d.data.worktree).toBe(fs.realpathSync(wt));
    expect(d.data.parentAgent).toBe('agent-parent-1');
  });

  // V5-04 #63
  it('records the launching host per engine: claude by default, codex when the adapter says codex', async () => {
    const c = await setup();
    await pre(c, 'h-claude');
    await pre(c, 'h-codex', { harness: 'codex' });
    expect(disp(c, 'h-claude').data.host).toBe('claude');
    expect(disp(c, 'h-codex').data.host).toBe('codex');
  });

  // V5-04 #63
  it('a top-level launch carries no parent agent while a nested launch names its parent', async () => {
    const c = await setup();
    await pre(c, 'top');
    await pre(c, 'child', { agentId: 'agent-top' });
    expect(disp(c, 'top').data.parentAgent).toBeUndefined();
    expect(disp(c, 'child').data.parentAgent).toBe('agent-top');
    // nested launches are counted in the same aggregate as top-level ones
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((x) => x.status === 'running')).toHaveLength(2);
  });

  // V5-04 #63
  it('two worktrees launch two slots each bound to its own realpath directory', async () => {
    const c = await setup();
    const a = fs.mkdtempSync(path.join(c.projectRoot, 'wa-'));
    const b = fs.mkdtempSync(path.join(c.projectRoot, 'wb-'));
    await pre(c, 'wa', { cwd: a });
    await pre(c, 'wb', { cwd: b });
    expect(disp(c, 'wa').data.worktree).toBe(fs.realpathSync(a));
    expect(disp(c, 'wb').data.worktree).toBe(fs.realpathSync(b));
    expect(disp(c, 'wa').data.worktree).not.toBe(disp(c, 'wb').data.worktree);
  });
});

describe('lower host adapter limit', () => {
  // V5-04 #47
  it('resolveEffectiveCap keeps a lower per-host limit and ignores a higher one', () => {
    const cfg = { orchestration: { maxConcurrentSubagents: 8, hostSubagentLimits: { codex: 3, omp: 12 } } };
    expect(resolveEffectiveCap(cfg, 'codex')).toEqual({ cap: 3, bound: 'host:codex' });
    expect(resolveEffectiveCap(cfg, 'omp')).toEqual({ cap: 8, bound: 'max' });
    expect(resolveEffectiveCap(cfg, 'claude')).toEqual({ cap: 8, bound: 'max' });
    expect(resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 2, hostSubagentLimits: { codex: 5 } } }, 'codex')).toEqual({ cap: 2, bound: 'config' });
  });

  // V5-04 #47
  it('a codex adapter limit of 3 denies the fourth codex dispatch while claude still admits eight', async () => {
    const c = await setup({ orchestration: { hostSubagentLimits: { codex: 3 } } });
    for (let i = 0; i < 3; i++) expect((await pre(c, `cx${i}`, { harness: 'codex' })).stdout).toBe('');
    const r = await pre(c, 'cx3', { harness: 'codex' });
    expect(denyReason(r)).toBe('3 subagents already running for this task (codex host limit); wait for one to finish or run it inline.');
    const c2 = await setup({ orchestration: { hostSubagentLimits: { codex: 3 } } });
    for (let i = 0; i < 8; i++) expect((await pre(c2, `cl${i}`)).stdout).toBe('');
    expect(denyReason(await pre(c2, 'cl8'))).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
  });

  // V5-04 #243
  it('records the controlling bound on every slot record of a lower-capacity host', async () => {
    const c = await setup({ orchestration: { hostSubagentLimits: { omp: 2 } } });
    await pre(c, 'o1', { harness: 'omp' });
    await pre(c, 'o2', { harness: 'omp' });
    await pre(c, 'o3', { harness: 'omp' });
    expect(disp(c, 'o1').data).toMatchObject({ cap: 2, capBound: 'host:omp', host: 'omp' });
    const end = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'o3');
    expect(end.data.reason).toBe('over-cap');
    expect(disp(c, 'o3').data.capBound).toBe('host:omp');
  });

  // V5-04 #306
  it('a lower limit applied during a run only gates new admissions and running work stays eligible', async () => {
    const c = await setup({ orchestration: {} });
    for (let i = 0; i < 4; i++) await pre(c, `b${i}`, { harness: 'omp' });
    writeConfig(c, { orchestration: { hostSubagentLimits: { omp: 2 } } });
    const r = await pre(c, 'b4', { harness: 'omp' });
    expect(denyReason(r)).toContain('(omp host limit)');
    const runningIds = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((x) => x.status === 'running').map((x) => x.toolUseId);
    expect(runningIds).toEqual(['b0', 'b1', 'b2', 'b3']);
    // another host on the same task is not bound by the omp limit
    writeConfig(c, { orchestration: { hostSubagentLimits: { omp: 2 } } });
    expect((await pre(c, 'claude-1')).stdout).toBe('');
  });

  // V5-04 #50
  it('a capability change between two admissions is read at the second admission, not cached from the first', async () => {
    const c = await setup({ orchestration: { hostSubagentLimits: { codex: 1 } } });
    await pre(c, 'k0', { harness: 'codex' });
    expect(denyReason(await pre(c, 'k1', { harness: 'codex' }))).toContain('codex host limit');
    writeConfig(c, { orchestration: { hostSubagentLimits: { codex: 4 } } });
    expect((await pre(c, 'k2', { harness: 'codex' })).stdout).toBe('');
    expect(disp(c, 'k2').data).toMatchObject({ cap: 4, capBound: 'host:codex' });
  });

  // V5-04 #47
  it('config validation accepts a per-host limit in 1..8 and rejects unknown hosts or out-of-range values', () => {
    const ok = validateRuntimeConfig({ orchestration: { hostSubagentLimits: { codex: 3, omp: null } } });
    const bad = validateRuntimeConfig({ orchestration: { hostSubagentLimits: { codex: 0, gemini: 2 } } });
    const text = (r) => JSON.stringify(r);
    expect(text(ok)).not.toContain('hostSubagentLimits');
    expect(text(bad)).toContain('orchestration.hostSubagentLimits.codex must be null or an integer between 1 and 8.');
    expect(text(bad)).toContain('orchestration.hostSubagentLimits.gemini is not a supported host');
  });
});
