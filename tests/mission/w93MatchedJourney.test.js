// @test-size medium
// V5-20 wave 9: matched English and Vietnamese masters run through the same normal entry points (capture hook, CLI
// normalize/restore/verify/close-check/reply-check, worker dispatch, Sol packet): the same task scope, zero calls for
// English and exactly one per Vietnamese digest, late steering handled once, and the Vietnamese report checked against
// the closure ledger. Deterministic fixtures in temp dirs (not an installed consumer run). No network.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, setup } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const adv = await import(pathToFileURL(path.join(path.resolve('template_project/.claude/ukit/runtime'), 'sol-advisor.mjs')).href);

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const rows = (from, n, f) => Array.from({ length: n }, (_, i) => f(String(from + i).padStart(3, '0'), from + i)).join('\n');
const VI = rows(1, 5, (l, k) => `${l}. Không được đổi tên cột số ${k} trong bảng báo cáo và giữ nguyên \`src/reports/export.js\`.`);
const EN = rows(1, 5, (l, k) => `${l}. Do not rename column ${k} in the report table and keep \`src/reports/export.js\`.`);
const VI_LATE = rows(6, 5, (l, k) => `${l}. Bổ sung: ghi nhật ký lần xuất thứ ${k} của bảng báo cáo vào tệp \`logs/export.log\` khi người dùng bấm nút.`);
const EN_LATE = rows(6, 5, (l, k) => `${l}. Addition: log export number ${k} of the report table to the file \`logs/export.log\` when the user clicks the button.`);

const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const capture = (c, prompt, harness = 'codex') => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ...(harness ? { ukit_harness: harness } : {}) } });
async function run(master, harness = 'codex') {
  const c = await setup('s1');
  execFileSync('git', ['init', '-q'], { cwd: c.projectRoot });
  await capture(c, master, harness);
  return c;
}
const store = async (c, pid, english) => { const f = path.join(c.projectRoot, `${pid}.en.md`); fs.writeFileSync(f, english); return cli(c, 'normalize', '--prompt', pid, '--file', f, '--model', 'gpt-x'); };
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const shape = async (c) => { const g = await loadGraph(c); return { reqs: Object.values(g.state.reqs).map((r) => [r.id, r.promptId, r.status]), tasks: Object.values(g.state.tasks).map((t) => [t.id, t.reqIds, t.status]) }; };
const worker = (c, id, task, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: 'Implement the bound task.', task_id: task, ...extra } } });
const sol = async (c) => (await adv.buildAdvisorContext({ projectRoot: c.projectRoot, sessionId: c.sessionKey, stage: 'review', question: 'Is the candidate complete?', engine: 'codex' })).text;
const REPORT = (n, rest = 'Cần làm thêm: không có.') => `Đã làm: giữ nguyên tên các cột của bảng báo cáo.\nĐã kiểm chứng: \`yarn vitest run tests/report.test.js\` đạt, ${n} yêu cầu đạt.\n${rest}`;

describe('V5-20 matched English and Vietnamese journeys through the normal entry points', () => {
  // V5-20 #421
  // V5-20 #500
  // V5-20 #228
  it('matched masters bind the same requirement and task scope with zero calls for english and one for vietnamese', async () => {
    const e = await run(EN); const v = await run(VI);
    expect(await shape(v)).toEqual(await shape(e));
    expect(state(e)).toMatchObject({ calls: 0, pending: [] });
    expect(state(v)).toMatchObject({ calls: 0, pending: ['P-1'] });
    expect((await store(v, 'P-1', EN)).code).toBe(0);
    expect(state(v)).toMatchObject({ calls: 1, pending: [] });
    expect((await store(v, 'P-1', EN)).code).toBe(1);
    expect(state(v).calls).toBe(1);
  });

  // V5-20 #224
  // V5-20 #491
  it('the worker of each run receives the same english working text for the same task', async () => {
    const e = await run(EN); const v = await run(VI);
    await store(v, 'P-1', EN);
    for (const t of ['T-1', 'T-5']) {
      const de = (await worker(e, 'w', t)).verdict.additionalContext;
      const dv = (await worker(v, 'w', t)).verdict.additionalContext;
      const fromEn = de.match(/- R-\d \(P-1 \d+-\d+\): (.+)/)[1].replace(/\.$/, '');
      const fromVi = dv.match(/- R-\d \(P-1 English\): \d{3}\. (.+)/)[1].replace(/\.$/, '');
      expect(fromVi).toBe(fromEn);
    }
  });

  // V5-20 #423
  // V5-20 #425
  it('a late requirement in either language adds the same new requirements and tasks while the earlier scope stays active', async () => {
    const e = await run(EN); const v = await run(VI);
    await capture(e, EN_LATE); await capture(v, VI_LATE);
    const se = await shape(e); const sv = await shape(v);
    expect(sv).toEqual(se);
    expect(sv.reqs.filter((r) => r[1] === 'P-2')).toHaveLength(5);
    expect(sv.reqs.filter((r) => r[1] === 'P-1').every((r) => r[2] === 'active')).toBe(true);
  });

  // V5-20 #347
  // V5-20 #349
  // V5-20 #354
  it('vietnamese late content is normalized once under its own digest while the original master view is reused', async () => {
    const v = await run(VI);
    await store(v, 'P-1', EN);
    await capture(v, VI_LATE);
    expect(state(v).prompts.map((p) => [p.promptId, p.path, p.calls])).toEqual([['P-1', 'normalized', 1], ['P-2', 'required', 0]]);
    expect((await cli(v, 'normalize', '--prompt', 'P-1', '--reserve')).out).toContain('already stored; reuse it (no new translation)');
    expect((await store(v, 'P-2', EN_LATE)).out).toContain('mapping 5/5 source block(s) mapped, 0 literal(s) missing.');
    const s = state(v);
    expect(s.prompts.map((p) => [p.promptId, p.path, p.calls])).toEqual([['P-1', 'normalized', 1], ['P-2', 'normalized', 1]]);
    expect(s.calls).toBe(2);
  });

  // V5-20 #350
  // V5-20 #233
  it('a conflicting steer is held as a conflict in both languages instead of silently replacing the requirement', async () => {
    const e = await run(EN); const v = await run(VI);
    await capture(e, 'Instead of keeping column 2 in the report table, rename column 2 to Revenue.');
    await capture(v, 'Thay vì giữ nguyên tên cột số 2 trong bảng báo cáo, đổi tên cột số 2 thành Doanh thu.');
    const se = await shape(e); const sv = await shape(v);
    expect(sv.reqs.map((r) => r[2])).toEqual(se.reqs.map((r) => r[2]));
    expect(sv.reqs.find((r) => r[0] === 'R-2')[2]).toBe('conflict');
    expect(sv.reqs.some((r) => r[2] === 'superseded')).toBe(false);
  });

  // V5-20 #387
  // V5-20 #423
  it('a new session after compaction restores the same active scope for both runs and only the language path differs', async () => {
    const e = await run(EN); const v = await run(VI);
    await store(v, 'P-1', EN);
    const restore = async (c) => (await cli({ ...c, sessionKey: 's-after-compact' }, 'restore')).out.split('\n');
    const re = await restore(e); const rv = await restore(v);
    const count = (ls) => ls.find((l) => l.startsWith('ACTIVE REQUIREMENTS'));
    expect(count(rv)).toBe(count(re));
    expect(count(rv)).toBe('ACTIVE REQUIREMENTS (5):');
    expect(re.find((l) => l.startsWith('LANGUAGE:'))).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 en direct');
    expect(rv.find((l) => l.startsWith('LANGUAGE:'))).toMatch(/^LANGUAGE: operating en \/ delivery vi \(bound\); normalization calls 1; P-1 vi normalized \(1 call, normalized\/[0-9a-f]{64}\.json\)$/);
  });

  // V5-20 #424
  it('the review packet carries the exact current requirement scope and the english working view after a late requirement', async () => {
    const v = await run(VI);
    await store(v, 'P-1', EN);
    await capture(v, VI_LATE);
    await store(v, 'P-2', EN_LATE);
    const t = await sol(v);
    expect(t.split('# USER PROMPTS')[1].split('\n# ')[0]).toContain(VI_LATE);
    const english = t.split('# ENGLISH WORKING REPRESENTATION')[1].split('\n# ')[0];
    expect(english).toMatch(/## P-1 English \(normalized [0-9a-f]{12}, model gpt-x\)\n001\. Do not rename column 1/);
    expect(english).toMatch(/## P-2 English \(normalized [0-9a-f]{12}, model gpt-x\)\n006\. Addition: log export number 6/);
  });

  // V5-20 #265
  it('a worker and a nested review dispatch of the vietnamese run reuse the stored view without another call', async () => {
    const v = await run(VI);
    await store(v, 'P-1', EN);
    const w = await worker(v, 'w1', 'T-3');
    expect(w.verdict.additionalContext).toContain('- R-3 (P-1 English): 003. Do not rename column 3');
    const r = await worker(v, 'r1', 'T-3', { subagent_type: 'code-reviewer', description: 'review T-3', prompt: 'Review the T-3 diff.' });
    expect(r.ok).toBe(true);
    expect(r.verdict.additionalContext).toContain('- R-3 (P-1 English): 003. Do not rename column 3');
    expect(state(v).calls).toBe(1);
  });

  // V5-20 #13
  // V5-20 #366
  // V5-20 #454
  it('unaffected tasks keep dispatching while a later vietnamese prompt still waits for its normalization', async () => {
    const v = await run(VI);
    await store(v, 'P-1', EN);
    await capture(v, VI_LATE);
    expect(state(v).pending).toEqual(['P-2']);
    const d = await worker(v, 'w1', 'T-2');
    expect(d.ok).toBe(true);
    expect(d.verdict.additionalContext).toContain('- R-2 (P-1 English): 002. Do not rename column 2');
  });
});

describe('V5-20 closure and the vietnamese report on the matched runs', () => {
  // V5-20 #441
  // V5-20 #447
  // V5-20 #481
  it('both runs close through verify and close-check and the vietnamese report must match the ledger count', async () => {
    for (const master of [EN, VI]) {
      const c = await run(master);
      expect(await cli(c, 'close-check')).toMatchObject({ code: 1 });
      expect((await cli(c, 'reply-check', '--owner-report', REPORT('5/5'))).out).toContain('owner report count-mismatch: report 5/5, ledger 0/5');
      expect((await cli(c, 'verify', 'all', 'test', 'true # tests/report.test.js', '--run')).code).toBe(0);
      expect(await cli(c, 'close-check')).toEqual({ out: '[UKit] mission close-check: closable (5/5 requirement(s) satisfied)', code: 0 });
      expect(await cli(c, 'reply-check', '--owner-report', REPORT('5/5'))).toEqual({ out: '[UKit] mission reply-check: owner report consistent with delivery language, ledger and release records.', code: 0 });
    }
  });

  // V5-20 #433
  // V5-20 #315
  it('a report built from a plan instead of recorded proof is refused while requirements are unverified', async () => {
    const c = await run(VI);
    const r = await cli(c, 'reply-check', '--owner-report', REPORT('5/5', 'Cần làm thêm: không có việc gì cần làm thêm.'));
    expect(r.code).toBe(1);
    expect(r.out).toContain('owner report count-mismatch: report 5/5, ledger 0/5');
    expect(r.out).toContain('owner report open-items-hidden: ledger is unverified; 5 item(s) must stay under Cần làm thêm');
    const repeated = await cli(c, 'reply-check', '--owner-report', REPORT('0/5', 'Cần làm thêm: không có việc gì cần làm thêm.'));
    expect(repeated).toEqual({ out: '[UKit] mission reply-check: owner report open-items-hidden: ledger is unverified; 5 item(s) must stay under Cần làm thêm', code: 1 });
  });

  // V5-20 #482
  // V5-20 #497
  it('a partly verified run lists the remaining requirements by id and a report naming them passes', async () => {
    const c = await run(VI);
    await cli(c, 'verify', 'AC-1', 'test', 'true # tests/report.test.js', '--run');
    const cc = await cli(c, 'close-check');
    expect(cc.out.split('\n')[0]).toBe('[UKit] mission close-check: not-closable (1/5 requirement(s) satisfied)');
    expect(cc.out).toContain('[UKit]   - R-5: no verified AC evidence');
    const ok = await cli(c, 'reply-check', '--owner-report', REPORT('1/5', 'Cần làm thêm: R-2 đến R-5 chưa có bằng chứng kiểm chứng; chạy lại kiểm thử rồi `ukit mission verify`.'));
    expect(ok.code).toBe(0);
  });

  // V5-20 #496
  // V5-20 #407
  it('an npm release claim in the vietnamese report needs a verified release record in the mission plan', async () => {
    const c = await run(VI);
    await cli(c, 'verify', 'all', 'test', 'true # tests/report.test.js', '--run');
    const r = await cli(c, 'reply-check', '--owner-report', `${REPORT('5/5')}\nĐã publish lên npm bản @ngockhoale/ukit@9.9.9.`);
    expect(r).toEqual({ out: '[UKit] mission reply-check: owner report unobserved-release-claim: report claims an npm release but no post-publish verified release is recorded', code: 1 });
  });

  // V5-20 #448
  it('proof recorded before a late requirement does not close the new scope', async () => {
    const c = await run(VI);
    await cli(c, 'verify', 'all', 'test', 'true # tests/report.test.js', '--run');
    await capture(c, VI_LATE);
    const cc = await cli(c, 'close-check');
    expect(cc.code).toBe(1);
    expect(cc.out.split('\n')[0]).toBe('[UKit] mission close-check: not-closable (5/10 requirement(s) satisfied)');
    expect(cc.out).toContain('[UKit]   - R-6: no verified AC evidence');
  });
});
