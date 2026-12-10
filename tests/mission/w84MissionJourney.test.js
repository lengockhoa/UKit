// V5-01 wave 8: master-to-proof journey. Interrupted admission, truncated vs full original, steering at the effective
// task revision, English view reuse, receipt and original-lookup identity, partial reports, and closure after integration.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { recordPrompt, listPrompts, readPromptText, getPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { putNormalized, getNormalized, requestNormalized, checkOwnerReport, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readPlan, intendMutation, reconcile, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `Implement ${id} for the bound task`, run_in_background: true, ...extra } } });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const restore = (c) => renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
async function record(c, acId, ev) {
  let rej = null;
  const m = await mutateGraph(lib(c), (g) => { const ok = g.recordEvidence(acId, { kind: 'test', ...ev }); rej = g.lastRejection; return ok; });
  return { ok: m.value, rej };
}
const write = (c, rel, body) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, rel)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, rel), body); };

function longMaster() {
  const lines = [];
  for (let i = 0; i < 700; i++) lines.push(`The legacy importer was written in ${2000 + (i % 20)} by a former team member.`);
  lines.push('900. Add an audit log viewer to the admin page.');
  return lines.join('\n');
}

const VI = [
  '001. Phải thêm nút xuất báo cáo CSV vào trang báo cáo và giữ nguyên `src/reports/export.js`.',
  '002. Không được đổi tên các cột hiện có trong bảng báo cáo của khách hàng khi xuất dữ liệu.',
].join('\n');
const EN = [
  '001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.',
  '002. Do not rename the existing columns in the customer report table when exporting data.',
].join('\n');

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

describe('missing observations stay visible', () => {
  // V5-01 #296 #250
  it('an UNKNOWN or unavailable result is never recorded as a pass for an extracted requirement', async () => {
    const c = await setup();
    await send(c, MASTER);
    expect(await record(c, 'AC-1', { ref: 'UNKNOWN' })).toEqual({ ok: false, rej: 'unavailable-evidence' });
    expect(await record(c, 'AC-1', { ref: 'unavailable: gateway timeout' })).toEqual({ ok: false, rej: 'unavailable-evidence' });
    const r = await check(c);
    expect(r.unverified).toContainEqual({ id: 'R-1', reason: 'unverified-ac' });
    expect(r.items).toContain('R-1: no verified AC evidence');
  });

  // V5-01 #319 #320 #116
  it('a missing referenced appendix stays an open item with its exact prerequisite while the readable requirements stay satisfiable', async () => {
    const c = await setup();
    await send(c, `${MASTER}\nSee appendix docs/missing-appendix.md for the column list.`);
    await record(c, 'AC-2', { ref: 'viewer PASS' });
    const r = await check(c);
    expect(r.materials).toEqual([{ ref: 'docs/missing-appendix.md', promptId: 'P-1', reason: 'ENOENT' }]);
    expect(r.items).toContain('missing material docs/missing-appendix.md (referenced by P-1, ENOENT); place it inside the project root - the next capture ingests it into this same task');
    expect(r.audit.find((a) => a.id === 'R-2').outcome).toBe('satisfied');
    expect((await restore(c)).text).toContain('MISSING MATERIAL docs/missing-appendix.md (referenced by P-1)');
  });

  // V5-01 #312
  it('proof bound to a file is rechecked after a corrective change to that file instead of being reused', async () => {
    const c = await setup();
    await send(c, MASTER);
    write(c, 'src/export.js', 'export const sep = ",";\n');
    await record(c, 'AC-1', { ref: 'csv PASS', files: ['src/export.js'] });
    await record(c, 'AC-2', { ref: 'viewer PASS' });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/export.js', 'export const sep = ";";\n');
    const r = await check(c);
    expect(r.stale).toEqual([{ id: 'R-1', files: ['src/export.js'] }]);
    expect(r.verdict).toBe('not-closable');
  });
});

describe('English working view reuse', () => {
  // V5-01 #126
  it('the stored English view is reused by a review dispatch and by recovery without a second normalization', async () => {
    const c = await setup();
    await send(c, VI);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: EN, source: VI }).ok).toBe(true);
    const review = (await dispatch(c, 'rv1', { task_id: 'T-1', subagent_type: 'code-reviewer', description: 'review T-1' })).verdict.additionalContext;
    expect(review).toContain('- R-1 (P-1 English): 001. Must add a CSV export button to the reports page and keep `src/reports/export.js`.');
    const rs = (await restore(c)).text;
    expect(rs).toContain(`P-1 vi normalized (1 call, normalized/${p.textSha256}.json)`);
    expect(rs).toContain('normalization calls 1');
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: 'other', source: VI }).reason).toBe('budget-exhausted');
  });

  // V5-01 #326 #330
  it('an uncertain provider acknowledgment is reconciled from the stored operation record without invoking the provider again', async () => {
    const c = await setup();
    await send(c, VI);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    let calls = 0;
    const produce = async () => { calls += 1; return EN; };
    const first = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, produce, source: VI });
    expect([first.status, first.produced, calls]).toEqual(['accepted', true, 1]);
    // the caller crashed before it saw the ack and left its reservation behind
    fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${p.textSha256}.intent.json`), JSON.stringify({ owner: 'crashed', ts: Date.now() }));
    const retry = await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, produce, source: VI });
    expect([retry.status, retry.reused, retry.record.english, calls]).toEqual(['accepted', true, EN, 1]);
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${p.textSha256}.intent.json`))).toBe(false);
  });

  // V5-01 #138 #137 #335
  it('a normalization record with another mission or source digest is not used, and a changed source needs its own normalization', async () => {
    const c = await setup();
    await send(c, VI);
    const p = listPrompts(c.projectRoot, c.missionId)[0];
    const f = path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${p.textSha256}.json`);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ sourceSha256: p.textSha256, english: EN, mapping: [], calls: 1, missionId: 'M-other' }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBe(null);
    fs.writeFileSync(f, JSON.stringify({ sourceSha256: 'f'.repeat(64), english: EN, mapping: [], calls: 1, missionId: c.missionId }));
    expect(getNormalized(c.projectRoot, c.missionId, p.textSha256)).toBe(null);
    fs.rmSync(f);
    expect(putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: p.textSha256, english: EN, source: VI }).ok).toBe(true);
    await send(c, `${VI.replace('CSV', 'Excel')}\n${VI.split('\n')[1].replace('002', '003')}\n${VI.split('\n')[0].replace('001', '004')}\n${VI.split('\n')[1].replace('002', '005')}\n${VI.split('\n')[0].replace('001', '006')}`); // edited long source: a different digest
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts.map((r) => [r.promptId, r.path])).toEqual([['P-1', 'normalized'], ['P-2', 'required']]);
    expect(st.calls).toBe(1);
  });
});

describe('closure, integration and the owner report', () => {
  // V5-01 #227
  it('a Vietnamese report that repeats a partial worker summary as full completion fails against the closure ledger', async () => {
    const c = await setup();
    await send(c, MASTER);
    await record(c, 'AC-1', { ref: 'csv PASS' });
    const closure = await check(c);
    const partial = 'Đã làm: hoàn tất 2/2 yêu cầu theo báo cáo của worker.\nĐã kiểm chứng: worker báo mọi thứ đều ổn.\nCần làm thêm: không';
    const codes = checkOwnerReport({ reply: partial, closure }).findings.map((f) => f.code);
    expect(codes).toEqual(['count-mismatch', 'open-items-hidden']);
    const honest = 'Đã làm: thêm xuất CSV cho trang báo cáo.\nĐã kiểm chứng: 1/2 yêu cầu có bằng chứng kiểm thử.\nCần làm thêm: R-2 trình xem nhật ký kiểm toán chưa có bằng chứng.';
    expect(checkOwnerReport({ reply: honest, closure })).toEqual({ ok: true, findings: [] });
  });

  // V5-01 #423
  it('after integration the audit lists every requirement id with its source span, pending work and final evidence', async () => {
    const c = await setup();
    await send(c, MASTER);
    await send(c, STEER);
    await record(c, 'AC-1', { ref: 'csv PASS r2' });
    const r = await check(c);
    const g = await loadGraph(c);
    expect(r.audit.map((a) => a.id)).toEqual(Object.keys(g.state.reqs));
    for (const a of r.audit) {
      const q = g.state.reqs[a.id];
      const src = readPromptText(c.projectRoot, c.missionId, a.promptId).text;
      expect(src.slice(q.span.start, q.span.end)).toBe(q.text);
    }
    expect(r.unverified.map((u) => u.id)).toEqual(['R-2', 'R-3']);
    expect(r.audit.find((a) => a.id === 'R-1').results).toEqual([{ acId: 'AC-1', kind: 'test', ref: 'csv PASS r2', taskRevision: 2 }]);
  });

  // V5-01 #409 #432
  it('a replayed verification through the CLI credits the requirement once', async () => {
    const c = await setup();
    await send(c, MASTER);
    expect(await cli(c, 'verify', 'AC-2', 'test', 'viewer PASS')).toContain('verified AC-2 by test viewer PASS');
    await cli(c, 'verify', 'AC-2', 'test', 'viewer PASS');
    expect((await loadGraph(c)).state.acs['AC-2'].evidence.length).toBe(1);
    expect((await check(c)).requirements).toEqual({ total: 2, satisfied: 1 });
  });

  // V5-01 #431 #233
  it('closure names the exact unproven requirement and reverts when the input changes after the decision', async () => {
    const c = await setup();
    await send(c, MASTER);
    write(c, 'src/viewer.js', 'export const v = 1;\n');
    await record(c, 'AC-1', { ref: 'csv PASS' });
    let r = await check(c);
    expect([r.verdict, r.unverified]).toEqual(['not-closable', [{ id: 'R-2', reason: 'unverified-ac' }]]);
    await record(c, 'AC-2', { ref: 'viewer PASS', files: ['src/viewer.js'] });
    expect((await check(c)).verdict).toBe('closable');
    write(c, 'src/viewer.js', 'export const v = 2;\n');
    r = await check(c);
    expect([r.verdict, r.stale]).toEqual(['not-closable', [{ id: 'R-2', files: ['src/viewer.js'] }]]);
  });

  // V5-01 #399 #240
  it('resume reconciles a publish intent that has no receipt instead of replaying it', async () => {
    const c = await setup();
    await send(c, 'Publish the next version to npm.');
    await setPlan({ ...lib(c), objective: 'Publish the next version to npm.' });
    await intendMutation({ ...lib(c), id: 'pub1', action: 'npm publish', target: '@scope/pkg@1.2.3', head: 'a'.repeat(40) });
    const rc = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'b'.repeat(40) });
    expect(rc.mismatches[0]).toContain('mutation pub1 (npm publish) has an intent but no receipt; HEAD moved since the intent');
    expect(rc.actions[0]).toBe('check @scope/pkg@1.2.3 for npm publish; confirmMutation pub1 success|absent — never replay blindly');
    const r = await check(c);
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub1' });
  });

  // V5-01 #2 #441
  it('one journey carries the master from admission through dispatch, steering, review and final proof via normal entry points', async () => {
    const c = await setup();
    await send(c, MASTER);
    expect((await dispatch(c, 'w1', { task_id: 'T-2' })).verdict.additionalContext).toContain('Add an audit log viewer to the admin page');
    await send(c, STEER);
    const g = await loadGraph(c);
    const child = Object.values(g.state.reqs).find((q) => q.parent === 'R-1');
    const childAc = Object.values(g.state.acs).find((a) => a.reqId === child.id).id;
    const rv = (await dispatch(c, 'rv1', { task_id: 'T-1', subagent_type: 'code-reviewer' })).verdict.additionalContext;
    expect(rv).toContain('T-1 r2');
    expect(rv).toContain('Update the CSV export on the reports page to use semicolons');
    await cli(c, 'verify', 'AC-1', 'test', 'csv semicolon PASS');
    await cli(c, 'verify', 'AC-2', 'test', 'viewer PASS');
    await cli(c, 'verify', childAc, 'review', 'rv1 APPROVED');
    let out = await cli(c, 'close-check');
    expect(out).toContain('open job w1'); // the dispatched workers are still running
    for (const id of ['w1', 'rv1']) await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, status: 'completed', force: true }); // background results arrive
    out = await cli(c, 'close-check');
    expect(out).toContain('closable (3/3 requirement(s) satisfied)');
    expect(out).not.toContain('not-closable');
  });
});
