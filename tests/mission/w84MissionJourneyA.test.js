// @test-size medium
// V5-01 wave 8: master-to-proof journey. Interrupted admission, truncated vs full original, steering at the effective
// task revision, English view reuse, receipt and original-lookup identity, partial reports, and closure after integration.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { recordPrompt, listPrompts, readPromptText, getPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { MASTER, STEER, send, dispatch, check, restore, cli, record, longMaster } from './w84MissionJourneyHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

describe('admission and the full original', () => {
  // V5-01 #345
  it('an admission interrupted after the journal record and before graph application and dispatch is retried into exactly one requirement set that the dispatch binds', async () => {
    const c = await setup();
    // the prompt reached the journal, then the process died before the graph or any dispatch saw it
    expect((await recordPrompt({ ...c, text: MASTER })).ok).toBe(true);
    expect(Object.keys((await loadGraph(c)).state.reqs)).toEqual([]);
    await send(c, MASTER); // the host re-sends the same admission
    const g = await loadGraph(c);
    expect(Object.values(g.state.reqs).map((r) => r.text)).toEqual(['Add a CSV export to the reports page', 'Add an audit log viewer to the admin page']);
    expect(Object.values(g.state.tasks).map((t) => [t.id, t.reqIds])).toEqual([['T-1', ['R-1']], ['T-2', ['R-2']]]);
    const ctx = (await dispatch(c, 'w1', { task_id: 'T-2' })).verdict.additionalContext;
    expect(ctx).toContain('[mission] T-2 r1 applicable requirement excerpts');
    expect(ctx).toContain('Add an audit log viewer to the admin page');
    expect(ctx).not.toContain('CSV export');
  });

  // V5-01 #306 #354
  it('a host-truncated inline record is compared with the fully admitted original and the tail requirement reaches the worker as a bounded exact excerpt', async () => {
    const c = await setup();
    const text = longMaster();
    await send(c, text);
    const rec = listPrompts(c.projectRoot, c.missionId)[0];
    expect(rec.truncated).toBe(true);
    expect(Buffer.byteLength(rec.text)).toBeLessThan(Buffer.byteLength(text));
    expect(rec.text).not.toContain('audit log viewer'); // the capped copy lost the tail
    const full = readPromptText(c.projectRoot, c.missionId, rec);
    expect(full).toEqual({ text, complete: true });
    expect(rec.fullSha256).toBe(crypto.createHash('sha256').update(text).digest('hex'));
    const g = await loadGraph(c);
    const tail = Object.values(g.state.reqs).find((r) => /audit log viewer/.test(r.text));
    expect(text.slice(tail.span.start, tail.span.end)).toBe('Add an audit log viewer to the admin page');
    const task = g.tasksForReq(tail.id)[0];
    const ctx = (await dispatch(c, 'w1', { task_id: task.id })).verdict.additionalContext;
    expect(ctx).toContain(`- ${tail.id} (P-1 ${tail.span.start}-${tail.span.end}): Add an audit log viewer to the admin page`);
    expect(ctx.length).toBeLessThan(1000); // a bounded excerpt, never the 45 KB master
    const ev = (await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs')).goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === 'w1');
    expect([ev.taskId, ev.taskRevision]).toEqual([task.id, 1]); // the observed dispatch operation names the task it serves
  });

  // V5-01 #349
  it('the excerpt resolver returns the exact requirement text that the full original holds at its span', async () => {
    const c = await setup();
    await send(c, MASTER);
    const out = await cli(c, 'detail', 'R-2');
    const d = JSON.parse(out);
    expect(d.text).toBe(MASTER.slice(d.span.start, d.span.end));
    expect(d.tasks.map((t) => t.id)).toEqual(['T-2']);
  });
});

describe('steering at the effective task revision', () => {
  // V5-01 #168 #170
  it('a worker dispatched after steering sees the steering requirement at the new task revision', async () => {
    const c = await setup();
    await send(c, MASTER);
    await send(c, STEER);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    const steer = g.state.tasks['T-1'].revisionLog[0].reqIds[0];
    const ctx = (await dispatch(c, 'w2', { task_id: 'T-1' })).verdict.additionalContext;
    expect(ctx).toContain('[mission] T-1 r2 applicable requirement excerpts');
    expect(ctx).toContain(`- ${steer} (P-2 0-59): Update the CSV export on the reports page to use semicolons`);
    expect(ctx).toContain('- R-1 (P-1 0-36): Add a CSV export to the reports page');
  });

  // V5-01 #172 #358
  it('a worker launched before steering is flagged stale in restore instead of being trusted as current', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'w1', { task_id: 'T-1' });
    await send(c, STEER);
    const r = await restore(c);
    expect(r.text).toContain('- STALE dispatch w1: launched under T-1 r1, task now r2 (worker saw older requirements)');
    expect(r.text).toContain('- w1 [running, background] T-1 r1 STALE');
  });

  // V5-01 #289 #377 #297
  it('steering one task invalidates only its own accepted proof and leaves unaffected verified work usable under the same goal', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'w1', { task_id: 'T-1' });
    const goalBefore = (await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs')).goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId;
    await record(c, 'AC-1', { ref: 'csv PASS r1' });
    await record(c, 'AC-2', { ref: 'viewer PASS' });
    await send(c, STEER);
    const r = await check(c);
    const ac1 = (await loadGraph(c)).state.acs['AC-1'];
    expect([ac1.status, ac1.evidence[0].taskRevision]).toEqual(['stale', 1]); // proof minted for r1 no longer counts at r2
    expect(r.unverified.map((u) => u.id)).toContain('R-1');
    expect(r.audit.find((a) => a.id === 'R-1').results).toEqual([]);
    expect(r.audit.find((a) => a.id === 'R-2')).toEqual({ id: 'R-2', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-2', kind: 'test', ref: 'viewer PASS', taskRevision: 1 }] });
    expect((await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs')).goalStatus(c.projectRoot, c.missionId, c.sessionKey).goalId).toBe(goalBefore);
  });

  // V5-01 #430
  it('a steering child requirement must be verified before the integrated result closes', async () => {
    const c = await setup();
    await send(c, MASTER);
    await send(c, STEER);
    await record(c, 'AC-1', { ref: 'csv PASS r2' });
    await record(c, 'AC-2', { ref: 'viewer PASS' });
    const g = await loadGraph(c);
    const child = Object.values(g.state.reqs).find((q) => q.parent === 'R-1');
    let r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified).toEqual([{ id: child.id, reason: 'unverified-ac' }]);
    const ac = Object.values(g.state.acs).find((a) => a.reqId === child.id).id;
    await record(c, ac, { ref: 'semicolon PASS' });
    r = await check(c);
    expect(r.verdict).toBe('closable');
  });
});

describe('receipt and original lookup identity', () => {
  // V5-01 #199
  it('an original lookup of a foreign record and a foreign receipt are both refused before use', async () => {
    const c = await setup();
    await send(c, MASTER);
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(readPromptText(c.projectRoot, c.missionId, { ...rec, missionId: 'M-other' })).toEqual({ text: null, complete: false });
    expect(await record(c, 'AC-1', { ref: 'csv PASS', missionId: 'M-other' })).toEqual({ ok: false, rej: 'foreign-mission' });
    expect(await record(c, 'AC-1', { ref: 'viewer PASS', taskId: 'T-2' })).toEqual({ ok: false, rej: 'foreign-task' });
    const ac = (await loadGraph(c)).state.acs['AC-1'];
    expect(ac.status).not.toBe('verified');
    expect(ac.rejected.map((x) => [x.reason, x.origin.missionId || x.origin.taskId])).toEqual([['foreign-mission', 'M-other'], ['foreign-task', 'T-2']]);
  });

  // V5-01 #353
  it('a dispatch receipt naming another task is reconciled against its requested scope and never verifies this one', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'w1', { task_id: 'T-1' });
    expect((await record(c, 'AC-1', { ref: 'w1 result', taskId: 'T-2', jobId: 'w1' })).rej).toBe('foreign-task');
    expect((await check(c)).unverified.map((u) => u.id)).toEqual(['R-1', 'R-2']);
  });

  // V5-01 #268 #396
  it('a fresh-session original lookup re-checks the side file identity and refuses a source whose content changed', async () => {
    const c = await setup();
    const text = longMaster();
    await send(c, text);
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1').complete).toBe(true);
    fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), rec.fullRef), `${text}\nInjected later.`);
    const again = readPromptText(c.projectRoot, c.missionId, 'P-1');
    expect(again.complete).toBe(false);
    expect(again.text).toBe(rec.text); // only the capped prefix is trusted
    const r = await check(c);
    expect(r.refused.length).toBe(0); // nothing verified yet, so nothing was refused
    const g = await loadGraph(c);
    const ac = Object.values(g.state.acs)[0];
    await record(c, ac.id, { ref: 'first PASS' });
    expect((await check(c)).refused.find((x) => x.id === ac.reqId)).toEqual({ id: ac.reqId, promptId: 'P-1', reason: 'source-prompt-incomplete' });
  });

  // V5-01 #273 #274
  it('a lost master side file keeps that requirement open with an exact reason while requirements from an intact prompt stay usable', async () => {
    const c = await setup();
    const text = longMaster();
    await send(c, text);
    await send(c, 'Add a dark mode toggle to the settings page.');
    const g = await loadGraph(c);
    const tail = Object.values(g.state.reqs).find((r) => /audit log viewer/.test(r.text));
    const dark = Object.values(g.state.reqs).find((r) => /dark mode/.test(r.text));
    await record(c, Object.values(g.state.acs).find((a) => a.reqId === tail.id).id, { ref: 'viewer PASS' });
    await record(c, Object.values(g.state.acs).find((a) => a.reqId === dark.id).id, { ref: 'dark PASS' });
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'prompts', 'P-1.txt'));
    const r = await check(c);
    expect(r.refused.find((x) => x.id === tail.id)).toEqual({ id: tail.id, promptId: 'P-1', reason: 'source-prompt-incomplete' });
    expect(r.audit.find((a) => a.id === dark.id).outcome).toBe('satisfied');
  });
});
