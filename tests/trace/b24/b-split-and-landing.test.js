// @test-size medium
// b24 lane B: (V5-04:082) the scheduler splits work by real outputs (write targets derived from the brief), dependencies (plan `after`)
// and write ownership (file-conflict naming the owner) through the real dispatch hook + plan runtime; (V5-04:343) the shared owner's
// file change is really landed (git blob in the destination) before the dependent dispatch is admitted. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { makeFixture, commitInSource, land, git } from '../../orchestration/w103LandCleanupHarness.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, readPlan, nextStep, updateMilestone } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const fixtures = [];
afterEach(() => { cleanRoots(); while (fixtures.length) fixtures.pop().cleanup(); });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, text, files) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: text, prompt: text, subagent_type: 'general', run_in_background: true, ...(files ? { files } : {}) } });
const endAgent = (c, id) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: `<task-notification><tool-use-id>${id}</tool-use-id><status>completed</status></task-notification>` });
const denied = (r) => { try { return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === 'deny'; } catch { return false; } };
const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const endOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id);

describe('b24 lane B: work split and shared-owner landing', () => {
  it('[V5-04:082] work is split by real outputs (files named in the brief), dependencies (milestone after) and write ownership (second writer of an owned file waits)', async () => {
    const c = await setup();
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'Build the receipt feature.' });
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'receipt', milestones: [{ id: 'M-dep', title: 'dependent', after: ['M-contract'] }, { id: 'M-contract', title: 'contract' }, { id: 'M-ind', title: 'independent' }] });
    // dependencies: the dependent is listed FIRST yet withheld until the contract it follows is done (without the check M-dep would win)
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).milestone).toBe('M-contract');
    // outputs: write targets come from the brief (no explicit files field); a read-only mention is not an output
    expect(denied(await pre(c, 'w-contract', 'Edit src/contract.js to print two decimals.'))).toBe(false);
    expect(dispatchOf(c, 'w-contract').data.files).toEqual(['src/contract.js']);
    expect(denied(await pre(c, 'r-1', 'Read src/contract.js and summarise it.'))).toBe(false);
    expect(dispatchOf(c, 'r-1').data.files ?? []).toEqual([]);
    expect(denied(await pre(c, 'w-ind', 'Update the changelog entry in src/independent.js now'))).toBe(false);
    expect(dispatchOf(c, 'w-ind').data.files).toEqual(['src/independent.js']);
    // write ownership: a writer of the owned output waits and the denial names the owner and file
    expect(denied(await pre(c, 'w-dep', 'Implement src/dependent.js and update src/contract.js callers.'))).toBe(true);
    expect(endOf(c, 'w-dep').data).toMatchObject({ reason: 'file-conflict', owner: 'w-contract', file: 'src/contract.js' });
    // once the owner is done and its milestone accepted the dependent output is offered and admitted
    await endAgent(c, 'w-contract');
    await updateMilestone({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'M-contract', status: 'done' });
    await endAgent(c, 'r-1');
    await endAgent(c, 'w-ind');
    await updateMilestone({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'M-ind', status: 'done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).milestone).toBe('M-dep');
    expect(denied(await pre(c, 'w-dep2', 'Implement src/dependent.js and update src/contract.js callers.'))).toBe(false);
    expect(dispatchOf(c, 'w-dep2').data.files).toEqual(['src/dependent.js', 'src/contract.js']);
  });

  it('[V5-04:343] the shared owner file change lands in the destination (real git landing) before the dependent dispatch is admitted; the dependent is refused while the owner runs', async () => {
    const c = await setup();
    const fx = makeFixture(); fixtures.push(fx);
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: 'Change formatPrice in src/contract.js and render it in src/dependent.js.' });
    const NEW = 'export const formatPrice = (c) => `$${(c / 100).toFixed(2)}`;\n';
    fs.mkdirSync(path.join(fx.src, 'src'), { recursive: true });
    expect(denied(await pre(c, 'w-contract', 'Edit src/contract.js', ['src/contract.js']))).toBe(false);
    // before the owner is done the dependent (needs the shared file) cannot be dispatched
    expect(denied(await pre(c, 'w-dep', 'Edit src/dependent.js using src/contract.js', ['src/dependent.js', 'src/contract.js']))).toBe(true);
    expect(endOf(c, 'w-dep').data).toMatchObject({ reason: 'file-conflict', owner: 'w-contract', file: 'src/contract.js' });
    expect(fs.existsSync(path.join(fx.dst, 'src/contract.js'))).toBe(false); // nothing landed yet
    // the owner's change lands: assert the change itself (git blob + working file + receipt), not only the order
    commitInSource(fx, { 'src/contract.js': NEW });
    const landed = land(fx, ['src/contract.js']);
    expect(landed.out).toMatchObject({ status: 'landed' });
    expect(fs.readFileSync(path.join(fx.dst, 'src/contract.js'), 'utf8')).toBe(NEW);
    expect(JSON.parse(fs.readFileSync(landed.receiptPath, 'utf8')).status).toBe('landed');
    await endAgent(c, 'w-contract');
    // only now is the dependent admitted, and the destination already holds the owner's bytes at that moment
    const before = fs.readFileSync(path.join(fx.dst, 'src/contract.js'), 'utf8');
    expect(denied(await pre(c, 'w-dep2', 'Edit src/dependent.js using src/contract.js', ['src/dependent.js', 'src/contract.js']))).toBe(false);
    expect(before).toBe(NEW);
    expect(dispatchOf(c, 'w-dep2').ts).toBeGreaterThanOrEqual(endOf(c, 'w-contract').ts);
    expect(git(fx.common, 'rev-parse', '--git-dir')).toBeTruthy();
  });
});
