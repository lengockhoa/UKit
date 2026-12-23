// V5-02 wave-5: closure is controlled by current applicable proof: invalidated obligations reopen alone, vendor or host
// "done" signals and partial work are intermediate, release obligations stay open until receipt + registry + consumer
// proof, an irrelevant historic publish mention is out of scope, and blockers name their resume trigger.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { dispatchStart, goalStatus, recordGoalWork } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { setPlan, setPlanBlocker, clearPlanBlocker, intendMutation, confirmMutation, recordRelease } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const record = (c, acId, ev) => mutateGraph(lib(c), (g) => g.recordEvidence(acId, { missionId: c.missionId, ...ev }));

// one prompt -> one requirement -> one task with `acs` ACs (none verified)
async function req(c, text, { acs = 1 } = {}) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 60) });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ids = [];
  for (let i = 0; i < acs; i += 1) ids.push(g.addAc({ taskId: t.id, reqId: rq.id }).id);
  await persistGraph(g, c);
  return { rq, taskId: t.id, acIds: ids };
}
const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };

describe('only invalidated obligations reopen', () => {
  // V5-02 #204 #401
  it('a change to one verified file reopens only the requirement whose proof covered it', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'a1'); write(c, 'src/b.js', 'b1');
    const one = await req(c, 'Add the CSV export.');
    const two = await req(c, 'Add the PDF export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'csv ok', files: ['src/a.js'] });
    await record(c, two.acIds[0], { kind: 'test', ref: 'pdf ok', files: ['src/b.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/a.js', 'a2');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: one.rq.id, files: ['src/a.js'] }]);
    expect(r.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(r.unverified).toEqual([]);
  });
  // V5-02 #204
  it('fresh proof for the reopened requirement restores closure without redoing the other', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'a1'); write(c, 'src/b.js', 'b1');
    const one = await req(c, 'Add the CSV export.');
    const two = await req(c, 'Add the PDF export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'csv ok', files: ['src/a.js'] });
    await record(c, two.acIds[0], { kind: 'test', ref: 'pdf ok', files: ['src/b.js'] });
    write(c, 'src/a.js', 'a2');
    await record(c, one.acIds[0], { kind: 'test', ref: 'csv ok again', files: ['src/a.js'] });
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    const ac2 = (await loadGraph(c)).state.acs[two.acIds[0]];
    expect(ac2.evidence).toHaveLength(1);
  });
  // V5-02 #406
  it('proof minted on another candidate than the current one is stale and closure waits', async () => {
    const c = await setup();
    const one = await req(c, 'Add the CSV export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'csv ok', candidate: { head: 'deadbeef', dirtySha: 'abc123' } });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: one.rq.id, files: [], reason: 'candidate-changed' }]);
    expect(r.items.join('\n')).toMatch(/stale evidence \(candidate-changed\)/);
  });
});

describe('intermediate observations are not closure', () => {
  // V5-02 #207
  it('partial implementation with one of two acceptance criteria verified keeps the requirement open', async () => {
    const c = await setup();
    const one = await req(c, 'Add the CSV export with a header row.', { acs: 2 });
    await record(c, one.acIds[0], { kind: 'test', ref: 'export ok' });
    const g = await loadGraph(c);
    expect(g.state.tasks[one.taskId].status).not.toBe('verified');
    const r = await check(c);
    expect(r.unverified).toEqual([{ id: one.rq.id, reason: 'unverified-ac' }]);
  });
  // V5-02 #207 #285
  it('a finished review turn and a vendor achieved message do not pass the open obligation', async () => {
    const c = await setup();
    const hook = (payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Add the CSV export to the reports page.' });
    await dispatchStart({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'w1', description: 'worker' });
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'review', outcome: 'APPROVED', ref: 'rv1' } });
    await hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Goal achieved: all tasks completed successfully.', ukit_prompt_origin: 'system' });
    await hook({ hook_event_name: 'Stop' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.length).toBeGreaterThan(0);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).not.toBeNull();
    expect(kinds(c, 'goal.close')).toHaveLength(0);
  });
  // V5-02 #207
  it('a success that went stale after a candidate change is not counted as proof', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'a1');
    const one = await req(c, 'Add the CSV export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'ok', files: ['src/a.js'] });
    write(c, 'src/a.js', 'a2');
    expect((await check(c)).requirements.satisfied).toBe(0);
  });
});

describe('exactly one root closure', () => {
  // V5-02 #327 #46 #245
  it('a task done without any worker is recorded as completed, once, and only with its proof', async () => {
    const c = await setup(); const { acIds } = await req(c, 'Fix the label of the save button.');
    const json = async () => JSON.parse(await cli(c, 'close-check', '--close', '--json'));
    expect(await json()).toMatchObject({ verdict: 'not-closable', goalClosed: false });
    expect(kinds(c, 'goal.close')).toHaveLength(0); expect(continuationEfficiency(lib(c)).completion.closed).toBe(false);
    await record(c, acIds[0], { kind: 'test', ref: 'tests/a.test.js', exitCode: 0 });
    expect(await json()).toMatchObject({ verdict: 'closable', goalClosed: true });
    expect(await json()).toMatchObject({ verdict: 'closable', goalClosed: false });
    expect(kinds(c, 'goal.close').map((e) => e.data)).toEqual([{ goalId: null, reason: 'closure-verified' }]);
    expect(continuationEfficiency(lib(c)).completion).toMatchObject({ closed: true, turnsToCompletion: 1 });
  });

  it('a short eligible request closes its Goal once, in one turn, when its evidence is complete', async () => {
    const c = await setup('codex');
    const one = await req(c, 'Fix the typo in the README title.');
    await dispatchStart({ ...lib(c), sessionKey: 'codex', toolUseId: 'w1', description: 'fix typo' });
    expect(await cli(c, 'close-check', '--close')).not.toMatch(/goal closed/);
    expect(kinds(c, 'goal.close')).toHaveLength(0);
    process.exitCode = 0;
    await record(c, one.acIds[0], { kind: 'test', ref: 'readme lint ok' });
    expect(await cli(c, 'close-check', '--close')).toMatch(/goal closed \(closure-verified\)/);
    expect(await cli(c, 'close-check', '--close')).not.toMatch(/goal closed/);
    expect(kinds(c, 'goal.close')).toHaveLength(1);
    expect(kinds(c, 'goal.close')[0].data.reason).toBe('closure-verified');
    expect(continuationEfficiency(lib(c)).completion).toMatchObject({ closed: true, turnsToCompletion: 1 });
  });
});

describe('release obligations', () => {
  // V5-02 #404
  it('a development task whose input only mentions an earlier npm publish carries no release obligation', async () => {
    const c = await setup();
    const one = await req(c, 'The last release was published to npm by CI; now add the CSV export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'ok' });
    const r = await check(c);
    expect(r.releaseScope).toEqual({ applicable: false, requirement: one.rq.id, reason: 'historic-release-mention' });
    expect(r.release).toBeUndefined();
    expect(r.verdict).toBe('closable');
  });
  // V5-02 #206 #405 #401
  it('a real release stays open through receipt, registry and consumer proof in order', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship 2.0.0', milestones: [{ id: 'M1', title: 'publish' }] });
    const one = await req(c, 'Publish 2.0.0 to npm and run ukit update in a consumer project.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'release verify PASS' });
    expect((await check(c)).release).toMatchObject({ code: 'release-receipt-missing', requirement: one.rq.id });
    await intendMutation({ ...lib(c), id: 'pub', action: 'npm publish', target: 'npm' });
    expect((await check(c)).release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub' });
    await confirmMutation({ ...lib(c), id: 'pub', outcome: 'success', ref: 'npm notice + 2.0.0' });
    expect((await check(c)).release).toMatchObject({ code: 'release-registry-proof-missing', missing: ['registry'] });
    await recordRelease({ ...lib(c), version: '2.0.0', verifiedRef: 'npm view = 2.0.0' });
    expect((await check(c)).release).toMatchObject({ code: 'release-consumer-proof-missing', missing: ['consumer'] });
    await recordRelease({ ...lib(c), version: '2.0.0', verifiedRef: 'npm view = 2.0.0', consumerRef: 'ukit update ok' });
    const done = await check(c);
    expect(done.release).toBeUndefined();
    expect(done.verdict).toBe('closable');
  });
  // V5-02 #405 #459 #497
  it('an unavailable release prerequisite is named with its cause and the safe resume trigger', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'M1', title: 'publish' }] });
    const one = await req(c, 'Add the CSV export.');
    await record(c, one.acIds[0], { kind: 'test', ref: 'ok' });
    await setPlanBlocker({ ...lib(c), id: 'npm-auth', cause: 'npm token expired', prerequisite: 'owner renews the npm token' });
    await setPlanBlocker({ ...lib(c), id: 'ci', cause: 'CI runner offline' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.items).toContain('plan blocker npm-auth: npm token expired; resume when: owner renews the npm token');
    expect(r.items).toContain('plan blocker ci: CI runner offline; resume trigger not recorded');
    await clearPlanBlocker({ ...lib(c), id: 'npm-auth' });
    await clearPlanBlocker({ ...lib(c), id: 'ci' });
    expect((await check(c)).verdict).toBe('closable');
  });
});
