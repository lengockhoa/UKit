// @test-size medium
// V5-01 wave 8: master-to-proof journey. Interrupted admission, truncated vs full original, steering at the effective
// task revision, English view reuse, receipt and original-lookup identity, partial reports, and closure after integration.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { putNormalized, getNormalized, requestNormalized, checkOwnerReport, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { readPlan, intendMutation, reconcile, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { MASTER, STEER, send, dispatch, check, restore, lib, cli, record, write, VI, EN } from './w84MissionJourneyHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

describe('missing observations stay visible', () => {
  // V5-01 #296 #250
  it('an UNKNOWN or unavailable result is never recorded as a pass for an extracted requirement', async () => {
    const c = await setup();
    await send(c, MASTER);
    expect(await record(c, 'AC-1', { ref: 'UNKNOWN' })).toEqual({ ok: false, rej: 'unavailable-evidence' });
    expect(await record(c, 'AC-1', { ref: 'unavailable: gateway timeout' })).toEqual({ ok: false, rej: 'unavailable-evidence' });
    const r = await check(c);
    expect(r.unverified).toContainEqual({ id: 'R-1', reason: 'unverified-ac' });
    expect(r.items).toContainEqual(expect.stringMatching(/^R-1: no verified AC evidence/));
  });

  // V5-01 #319 #320 #116
  it('a missing referenced appendix stays an open item with its exact prerequisite while the readable requirements stay satisfiable', async () => {
    const c = await setup();
    await send(c, `${MASTER}\nSee appendix docs/missing-appendix.md for the column list.`);
    await record(c, 'AC-2', { ref: 'true # viewer PASS' });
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
    await record(c, 'AC-2', { ref: 'true # viewer PASS' });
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
    expect(await cli(c, 'verify', 'AC-2', 'test', 'true # viewer PASS', '--run')).toContain('verified AC-2 by test true # viewer PASS');
    await cli(c, 'verify', 'AC-2', 'test', 'true # viewer PASS', '--run');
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
    await record(c, 'AC-2', { ref: 'true # viewer PASS', files: ['src/viewer.js'] });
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
    expect(rc.actions[0]).toBe('check @scope/pkg@1.2.3 for npm publish; run ukit mission plan receipt pub1 success|absent — never replay blindly');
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
    await cli(c, 'verify', 'AC-1', 'test', 'true # csv semicolon PASS', '--run');
    await cli(c, 'verify', 'AC-2', 'test', 'true # viewer PASS', '--run');
    await cli(c, 'verify', childAc, 'review', 'rv1 APPROVED');
    let out = await cli(c, 'close-check');
    expect(out).toContain('open job w1'); // the dispatched workers are still running
    for (const id of ['w1', 'rv1']) await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, status: 'completed', force: true }); // background results arrive
    out = await cli(c, 'close-check');
    expect(out).toContain('closable (3/3 requirement(s) satisfied)');
    expect(out).not.toContain('not-closable');
  });
});
