// @test-size medium
// V5-20 wave 16: Vietnamese steering handled once while the original normalization is reused, proof rechecked after a
// revision change, and the Vietnamese owner report checked through the mission CLI against the real closure ledger.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { getNormalized, languageState, requestNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { cli } from './w162LanguageHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const VI = 'Thêm nút xuất báo cáo CSV vào trang báo cáo.\nThêm trình xem nhật ký kiểm toán vào trang quản trị.';
const EN = 'Add a CSV export button to the reports page.\nAdd an audit log viewer to the admin page.';
const S1 = 'Cập nhật nút xuất báo cáo CSV trên trang báo cáo để dùng dấu chấm phẩy.';
const S1_EN = 'Update the CSV export button on the reports page to use semicolons.';
const S2 = 'Điều chỉnh nút xuất báo cáo CSV trên trang báo cáo để bọc mọi trường trong ngoặc kép.';
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const lang = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const sha = (c, i) => listPrompts(c.projectRoot, c.missionId)[i].textSha256;
const dispatch = (c, id, task) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: 'Implement the bound task and keep the module unchanged.', task_id: task } } });
async function started() {
  const c = await setup('sess-st');
  await send(c, VI);
  const calls = { n: 0 };
  const produce = (en) => async () => { calls.n += 1; return en; };
  await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: sha(c, 0), source: VI, produce: produce(EN) });
  return { ...c, calls, produce };
}

describe('V5-20 steering and amendment normalization', () => {
  // V5-20 #360
  it('a vietnamese steering is normalized once under its own digest while the original record is reused untouched', async () => {
    const c = await started();
    const orig = JSON.stringify(getNormalized(c.projectRoot, c.missionId, sha(c, 0)));
    await send(c, S1);
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: sha(c, 1), source: S1, produce: c.produce(S1_EN) });
    await send(c, S1); // replayed steering
    await requestNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: sha(c, 2), source: S1, produce: c.produce('never') });
    expect(c.calls.n).toBe(2); // one for the master, one for the steering, none for the replay
    expect(sha(c, 2)).toBe(sha(c, 1));
    expect(JSON.stringify(getNormalized(c.projectRoot, c.missionId, sha(c, 0)))).toBe(orig);
    expect(lang(c).calls).toBe(2);
  });

  // V5-20 #358
  it('proof recorded on the first revision is reported stale after steering and is not reused for the revised task', async () => {
    const c = await started();
    await mutateGraph(c, (g) => g.recordEvidence('AC-1', { kind: 'test', ref: 'csv export test r1' }));
    expect((await closureCheck(c)).stale).toEqual([]);
    await send(c, S1);
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(g.state.acs['AC-1'].status).toBe('stale');
    const r = await closureCheck(c);
    expect(r.unverified.map((u) => u.id)).toContain('R-1');
    expect(g.state.acs['AC-1'].evidence.map((e) => e.taskRevision)).toEqual([1]);
    expect(r.verdict).toBe('not-closable');
  });

  // V5-20 #360
  it('a second steering before integration bumps the revision again and the earlier proof stays invalid', async () => {
    const c = await started();
    await send(c, S1);
    await send(c, S2);
    await mutateGraph(c, (g) => g.recordEvidence('AC-1', { kind: 'test', ref: 'late csv export test r2', taskRevision: 2 }));
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revisionLog.map((x) => [x.predecessor, x.revision, x.promptId])).toEqual([[1, 2, 'P-2'], [2, 3, 'P-3']]);
    expect(g.state.acs['AC-1'].evidence.map((e) => e.taskRevision)).not.toContain(3);
    expect((await closureCheck(c)).stale.map((s) => s.reason)).toEqual(['revision-changed']);
  });

  // V5-20 #348
  it('the amendment steering is resolved to the one affected task and the worker dispatched for it records the revision it was given', async () => {
    const c = await started();
    await send(c, S1);
    await dispatch(c, 'd1', 'T-1');
    const g = await loadGraph(c);
    expect(g.state.tasks['T-1'].revision).toBe(2);
    expect(g.state.tasks['T-2'].revision ?? 1).toBe(1);
    const { goalStatus } = await import('../../template_project/.claude/ukit/runtime/mission/goal.mjs');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.map((d) => [d.toolUseId, d.taskRevision])).toEqual([['d1', 2]]);
  });
});

describe('V5-20 Vietnamese outcome checked against the ledger through the mission cli', () => {
  const report = (extra = '') => `Đã làm: thêm nút xuất CSV.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: kiểm chứng 2 yêu cầu còn lại.${extra}`;
  const write = (c, txt) => { const f = path.join(c.projectRoot, 'report.md'); fs.writeFileSync(f, txt); return f; };

  // V5-20 #417
  it('the cli accepts a vietnamese report that keeps the open ledger items visible', async () => {
    const c = await started();
    const ok = await cli(c, 'reply-check', '--owner-report', '--file', write(c, report()));
    expect(ok.code).toBe(0);
    expect(ok.out).toContain('owner report consistent with delivery language, ledger and release records');
  });

  // V5-20 #412
  it('the cli refuses a report that hides the open items of a not closable ledger', async () => {
    const c = await started();
    const bad = await cli(c, 'reply-check', '--owner-report', '--file', write(c, 'Đã làm: thêm nút xuất CSV.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: không có.'));
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('owner report open-items-hidden: ledger is unverified; 2 item(s)');
  });

  // V5-20 #414
  it('the cli refuses an english report and a wrong ledger count for the same mission', async () => {
    const c = await started();
    const en = await cli(c, 'reply-check', '--owner-report', '--file', write(c, 'Done: added the CSV export button. Verified: ran the tests. Remaining: none.'));
    expect(en.code).toBe(1);
    expect(en.out).toMatch(/owner report wrong-language: report is en, delivery is vi/);
    const cnt = await cli(c, 'reply-check', '--owner-report', '--file', write(c, report('\n2/2 yêu cầu đã đạt.')));
    expect(cnt.out).toContain('owner report count-mismatch: report 2/2, ledger 0/2');
  });

  // V5-20 #417
  it('the same report verdict holds for an english master and a vietnamese master with the same shape', async () => {
    const e = await setup('sess-en-r');
    await send(e, EN);
    const v = await started();
    const bad = 'Đã làm: thêm nút xuất CSV.\nĐã kiểm chứng: chạy kiểm thử.\nCần làm thêm: không có.';
    const re = await cli(e, 'reply-check', '--owner-report', '--file', write(e, bad));
    const rv = await cli(v, 'reply-check', '--owner-report', '--file', write(v, bad));
    expect([re.code, rv.code]).toEqual([1, 1]);
    expect(re.out).toContain('open-items-hidden');
    expect(rv.out).toContain('open-items-hidden');
    expect(lang(e)).toMatchObject({ calls: 0, binding: { delivery: 'vi' } });
  });
});
