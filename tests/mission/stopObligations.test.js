// V5-09 / V5-06: STOP with a late result + resume, dev vs release obligations, uncertain publish ack, reusable check.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { closureCheck, wantsPublish } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { clearPlanBlocker, confirmMutation, foldPlan, intendMutation, readPlan, recordRelease, reconcile, setPlan, setPlanBlocker, standingOwnerStop } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { playbookStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const notify = (c, id) => say(c, `<task-notification><tool-use-id>${id}</tool-use-id><status>completed</status></task-notification>`);
const denied = async (c) => (await gate({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent' } })).stdout.includes('deny');
const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.end');
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });

// one prompt -> one requirement with one verified task/AC
async function req(c, text) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths: ['src/a'] });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#1' });
  await persistGraph(g, c);
  return rq;
}

describe('STOP during parallel work, late result, resume', () => {
  it('denies a 4th dispatch, records a late result at its origin without lifting STOP, resumes explicitly, replay is idempotent', async () => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    for (const id of ['b1', 'b2', 'b3']) await agent(c, id);
    await say(c, 'stop');
    expect(await denied(c)).toBe(true);
    const before = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch').length;
    await agent(c, 'b4');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'job.start').length).toBe(3); // the gate denies the 4th; even if the host records it, no job starts
    expect(before).toBeGreaterThanOrEqual(3);
    await notify(c, 'b1');
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.stopped).toBeTruthy();
    expect(g.dispatches.find((d) => d.toolUseId === 'b1').status).not.toBe('running');
    expect(g.dispatches.find((d) => d.toolUseId === 'b2').status).toBe('running');
    expect(Boolean(standingOwnerStop(listPrompts(c.projectRoot, c.missionId)))).toBe(true);
    const n = ends(c).length;
    await notify(c, 'b1'); // replay
    expect(ends(c).length).toBe(n);
    await say(c, 'tiếp tục');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).stopped).toBeNull();
    expect(await denied(c)).toBe(false);
  });
});

describe('obligations by task kind', () => {
  it('a dev-only mission closes on its own verification with no publication obligation', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.release).toBeUndefined();
    expect(r.items.join(' ')).not.toMatch(/publish|release/i);
  });
  it('a negated publish mention is not an obligation', async () => {
    const c = await setup();
    await req(c, "Fix the parser bug, but don't publish to npm yet.");
    expect((await check(c)).verdict).toBe('closable');
  });
  it('a release mission stays open without a publish receipt', async () => {
    const c = await setup();
    const rq = await req(c, 'Fix the parser and publish to npm.');
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', requirement: rq.id });
    expect(r.items.join(' ')).toContain('release-receipt-missing');
  });
  it('an intent without receipt is an uncertain ack: open with reconcile-first step; reconcile mints no second intent', async () => {
    const c = await setup();
    await req(c, 'Fix the parser and publish to npm.');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'm1', title: 'x', status: 'pending' }] });
    expect((await intendMutation({ ...P(c), id: 'pub-1', action: 'npm publish', target: 'registry' })).ok).toBe(true);
    const r = await check(c);
    expect(r.release.unreceipted).toBe('pub-1');
    expect(r.items.join(' ')).toMatch(/reconcile the registry.*ukit mission plan receipt pub-1/);
    const rc = reconcile(readPlan(c.projectRoot, c.missionId));
    expect(rc.mismatches.join(' ')).toMatch(/pub-1/);
    expect(rc.actions.join(' ')).toMatch(/never replay blindly/);
    expect(await intendMutation({ ...P(c), id: 'pub-1', action: 'npm publish' })).toMatchObject({ ok: false, reason: 'unreconciled-intent' });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'mutation.intent')).toHaveLength(1);
    await confirmMutation({ ...P(c), id: 'pub-1', outcome: 'success', ref: 'npm@1.0.0' });
    // V5-10: a publish receipt is package proof only; registry proof (post-publish verify) closes it
    expect((await check(c)).release).toMatchObject({ code: 'release-registry-proof-missing' });
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).verdict).toBe('closable');
  });
  it('a plan blocker is named as the remaining dependency', async () => {
    const c = await setup();
    await req(c, 'Fix the parser and publish to npm.');
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'm1', title: 'x', status: 'pending' }] });
    await setPlanBlocker({ ...P(c), id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'npm login' });
    const r = await check(c);
    expect(r.blockers).toEqual([{ id: 'npm-auth', cause: 'npm credential missing' }]);
    expect(r.items.join(' ')).toContain('plan blocker npm-auth');
    await clearPlanBlocker({ ...P(c), id: 'npm-auth' });
    expect((await check(c)).blockers).toEqual([]);
  });
});

describe('playbook checks', () => {
  const PB = path.resolve('template_user/playbooks/bug-fix.md');
  const tr = (c, text) => { const f = path.join(c.projectRoot, 't.jsonl'); fs.writeFileSync(f, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`); return f; };
  const pl = (c, extra) => playbookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, ...extra }, ...(extra.pid ? {} : {}) });
  it('required Reply item missing is advisory evidence; a complete reply (no optional extras) is silent', async () => {
    const c = await setup();
    await playbookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey }, playbookId: 'bug-fix', playbookFile: PB });
    expect(await pl(c, { transcript_path: tr(c, 'Done, all good.') })).toMatch(/lacked/);
    await playbookStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey }, playbookId: 'bug-fix', playbookFile: PB });
    expect(await pl(c, { transcript_path: tr(c, 'Broken: crash. Root cause: cache. Fix: clear. Verified: repro passes.') })).toBe('');
    const ev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'evidence.add' && e.data.kind === 'playbook-reply').map((e) => e.data.ok);
    expect(ev).toEqual([false, true]);
  });
  it('one verification evidence covers two ACs (reusable check)', async () => {
    const c = await setup();
    const a = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'Add the export button.' });
    const b = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'Add the import button.' });
    const g = await loadGraph(c);
    const r1 = g.addRequirement({ promptId: a.prompt.promptId, text: 'Add the export button.' });
    const r2 = g.addRequirement({ promptId: b.prompt.promptId, text: 'Add the import button.' });
    const t = g.addTask({ reqIds: [r1.id, r2.id], title: 'buttons', paths: ['src/a'] });
    const ac1 = g.addAc({ taskId: t.id, reqId: r1.id });
    const ac2 = g.addAc({ taskId: t.id, reqId: r2.id });
    const ev = { kind: 'test', ref: 'vitest#buttons' };
    expect(g.recordEvidence(ac1.id, ev)).toBe(true);
    expect(g.recordEvidence(ac2.id, ev)).toBe(true);
    await persistGraph(g, c);
    expect(await check(c)).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 } });
  });
});

describe('publish obligation wording (EN + VI)', () => {
  it('detects a release request and ignores negated or unrelated npm mentions', () => {
    for (const t of ['Publish to npm.', 'Run npm publish after review.', 'Phát hành bản 5.0.0 lên npm sau khi kiểm chứng.', 'Hãy đẩy lên npm.']) expect(wantsPublish(t), t).toBe(true);
    for (const t of ['Do not publish to npm.', 'Không phát hành lên npm lần này.', 'Đừng đẩy lên npm.', 'Fix the npm script.']) expect(wantsPublish(t), t).toBe(false);
  });
});
