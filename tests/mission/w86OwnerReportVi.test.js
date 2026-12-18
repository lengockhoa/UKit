// Wave 8 (N=6) V5-09 / V5-10: the Vietnamese final owner report is checked against the closure ledger, the per-requirement
// audit, release records and exact literals through the installed reply-check command (all hosts; Codex has no hooks).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { setPlan, recordRelease, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const write = (c, rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
const reportFile = (c, text) => { write(c, 'report.md', text); return 'report.md'; };

const TWO = 'Sửa lỗi làm tròn trong src/totals.js. Thêm nút xuất CSV vào trang báo cáo.';
async function mission(text = TWO) {
  const c = await setup('s1');
  write(c, 'src/totals.js', 'export const round = (x) => Math.round(x);\n');
  write(c, 'src/csv.js', 'export const csv = () => "a,b";\n');
  await say(c, text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}
const vi = ({ done = 'Đã sửa lỗi làm tròn và thêm nút xuất CSV.', proof = 'Đã chạy vitest cho src/totals.js và src/csv.js, 2/2 yêu cầu đạt.', next = 'Không có việc nào cần chủ dự án làm thêm, mọi yêu cầu đã đạt.' } = {}) =>
  `## Đã làm\n${done}\n\n## Đã kiểm chứng\n${proof}\n\n## Cần làm thêm\n${next}\n`;

describe('Vietnamese owner report through the installed reply-check', () => {
  // V5-09 #486
  // V5-10 #486
  // V5-10 #427
  it('a closable task accepts a Vietnamese report with the three sections and the ledger count', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest tests/totals.test.js 4 passed', '--run', '--files', 'src/totals.js,src/csv.js');
    expect((await check(c)).verdict).toBe('closable');
    const r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, vi()));
    expect(r.code).toBe(0);
    expect(r.out).toContain('owner report consistent with delivery language, ledger and release records');
  });

  // V5-10 #427
  // V5-09 #486
  it('an English report, a missing section or the forbidden label is refused with an exit code', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    let r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, 'Done: fixed rounding and added the CSV button. Verified with vitest. Nothing left to do.'));
    expect(r.code).toBe(1);
    expect(r.out).toContain('owner report wrong-language: report is en, delivery is vi');
    r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, 'Đã làm: sửa lỗi làm tròn và thêm nút xuất CSV cho trang báo cáo.'));
    expect(r.out).toContain('owner report missing-section: Đã kiểm chứng, Cần làm thêm');
    r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, `${vi()}\nCòn dở: không có.`));
    expect(r.out).toContain('owner report forbidden-label: Còn dở');
  });

  // V5-10 #247
  // V5-10 #487
  // V5-10 #242
  it('a report count that differs from the authoritative ledger is a count mismatch, the true count passes', async () => {
    const c = await mission();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 3 passed', '--run');
    const rep = await check(c);
    expect(rep.requirements).toEqual({ total: 2, satisfied: 1 });
    const lied = checkOwnerReport({ reply: vi({ next: 'R-2: nút xuất CSV chưa có bằng chứng kiểm chứng.' }), closure: rep });
    expect(lied.findings).toEqual([{ code: 'count-mismatch', detail: 'report 2/2, ledger 1/2' }]);
    const honest = checkOwnerReport({ reply: vi({ proof: 'Đã chạy vitest cho src/totals.js, 1/2 yêu cầu đạt.', next: 'R-2: nút xuất CSV chưa có bằng chứng kiểm chứng.' }), closure: rep });
    expect(honest).toEqual({ ok: true, findings: [] });
  });

  // V5-10 #427
  // V5-10 #243
  it('open requirements cannot be hidden: an empty or none section under Cần làm thêm is refused while the ledger is open', async () => {
    const c = await mission();
    await cli(c, 'verify', 'AC-1', 'test', 'true # vitest totals 3 passed', '--run');
    const rep = await check(c);
    for (const next of ['', 'không', 'Không có.']) {
      const r = checkOwnerReport({ reply: vi({ proof: 'Đã chạy vitest, 1/2 yêu cầu đạt.', next }), closure: rep });
      expect(r.findings.map((f) => f.code), next).toEqual(['open-items-hidden']);
      expect(r.findings[0].detail).toBe('ledger is unverified; 1 item(s) must stay under Cần làm thêm');
    }
  });

  // V5-09 #227
  it('a standing STOP is reported in Vietnamese as open work: hiding it fails, naming it under Cần làm thêm passes', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await say(c, 'dừng lại');
    const rep = await check(c);
    expect(rep.status).toBe('stopped');
    expect(rep.items.some((i) => i.startsWith('standing owner STOP'))).toBe(true);
    const hidden = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, vi()));
    expect(hidden.code).toBe(1);
    expect(hidden.out).toContain('owner report open-items-hidden: ledger is stopped');
    const named = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, vi({ next: 'Tác vụ đang DỪNG theo lệnh của chủ dự án; cần chủ dự án nói tiếp tục trước khi làm hoặc phát hành gì thêm.' })));
    expect(named.code).toBe(0);
  });

  // V5-09 #496
  // V5-10 #496
  it('an npm release claim is refused until a post-publish verified release is recorded; a negated claim is honest', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'fix', milestones: [{ id: 'M1', title: 'fix' }] });
    const claim = vi({ done: 'Đã sửa lỗi và đã publish lên npm bản @ngockhoale/ukit@5.0.16.' });
    let r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, claim));
    expect(r.out).toContain('owner report unobserved-release-claim: report claims an npm release but no post-publish verified release is recorded');
    r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, vi({ done: 'Đã sửa lỗi; bản này chưa publish lên npm.' })));
    expect(r.code).toBe(0);
    await recordRelease({ projectRoot: c.projectRoot, missionId: c.missionId, version: '5.0.16', verifiedRef: 'npm view @ngockhoale/ukit@5.0.16 version' });
    expect(readPlan(c.projectRoot, c.missionId).releases[0].verifiedRef).toContain('npm view');
    r = await cli(c, 'reply-check', '--owner-report', '--file', reportFile(c, claim));
    expect(r.code).toBe(0);
  });

  // V5-09 #494
  // V5-10 #494
  it('the exact final candidate and version literals must appear unaltered in the report', async () => {
    const c = await mission();
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    const lits = 'a1b2c3d4e5f6,5.0.16';
    const good = vi({ proof: 'Đã chạy vitest trên ứng viên a1b2c3d4e5f6 (bản 5.0.16), chỉ trên macOS với fixture tạm, 2/2 yêu cầu đạt.' });
    expect((await cli(c, 'reply-check', '--owner-report', '--literals', lits, '--file', reportFile(c, good))).code).toBe(0);
    const bad = good.replace('a1b2c3d4e5f6', 'a1b2c3d');
    const r = await cli(c, 'reply-check', '--owner-report', '--literals', lits, '--file', reportFile(c, bad));
    expect(r.code).toBe(1);
    expect(r.out).toContain('owner report literal-altered: a1b2c3d4e5f6');
  });
});

describe('concise current evidence per outcome', () => {
  // V5-10 #487
  // V5-10 #488
  it('the audit links each requirement to its source prompt and the exact result; a replayed receipt is credited once', async () => {
    const c = await mission();
    // b30: the receipt binds to the content it verified (--files); a bare free-text receipt is refused by the closure audit
    await cli(c, 'verify', 'AC-1', 'receipt', 'yarn vitest totals exit 0', '--files', 'src/totals.js');
    await cli(c, 'verify', 'AC-1', 'receipt', 'yarn vitest totals exit 0', '--files', 'src/totals.js');
    await cli(c, 'verify', 'AC-2', 'test', 'true # vitest csv 2 passed', '--run');
    const rep = await check(c);
    const a1 = rep.audit.find((a) => a.id === 'R-1');
    expect(a1).toMatchObject({ outcome: 'satisfied', promptId: expect.stringMatching(/\S/) });
    expect(a1.results).toEqual([{ acId: 'AC-1', kind: 'receipt', ref: 'yarn vitest totals exit 0', taskRevision: 1 }]);
    expect(rep.audit.find((a) => a.id === 'R-2').results.map((x) => x.ref)).toEqual(['true # vitest csv 2 passed']);
  });

  // V5-10 #489
  // V5-10 #490
  // V5-10 #491
  it('satisfied, stale and unverified outcomes stay distinct; only the requirement whose file changed reopens', async () => {
    const c = await mission('Sửa lỗi làm tròn trong src/totals.js. Thêm nút xuất CSV vào trang báo cáo. Viết tài liệu cho trang báo cáo.');
    await cli(c, 'verify', 'AC-1', 'review', 'review APPROVED totals', '--files', 'src/totals.js');
    await cli(c, 'verify', 'AC-2', 'test', 'true # vitest csv 2 passed', '--run', '--files', 'src/csv.js');
    write(c, 'src/totals.js', 'export const round = (x) => Math.round(x * 100) / 100;\n');
    const rep = await check(c);
    expect(rep.audit.map((a) => [a.id, a.outcome])).toEqual([['R-1', 'stale'], ['R-2', 'satisfied'], ['R-3', 'unverified']]);
    expect(rep.stale).toEqual([{ id: 'R-1', files: ['src/totals.js'] }]);
    expect(rep.items).toContain('R-1: stale evidence (src/totals.js)');
    expect(rep.audit.find((a) => a.id === 'R-1').results).toEqual([]);
    await cli(c, 'verify', 'AC-1', 'review', 'review APPROVED totals rev2', '--files', 'src/totals.js');
    expect((await check(c)).audit.find((a) => a.id === 'R-1').outcome).toBe('satisfied');
  });

  // V5-10 #492
  // V5-09 #491
  it('development outcomes close against their requirements; a negated publish adds no release item to report', async () => {
    const c = await mission('Sửa lỗi làm tròn trong src/totals.js. Không publish lên npm.');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    const rep = await check(c);
    expect(rep.verdict).toBe('closable');
    expect(rep.release).toBeUndefined();
    expect(checkOwnerReport({ reply: vi({ proof: `Đã chạy vitest, ${rep.requirements.satisfied}/${rep.requirements.total} yêu cầu đạt.` }), closure: rep, releases: [] })).toEqual({ ok: true, findings: [] });
  });

  // V5-09 #489
  it('a late worker result after STOP stays out of the satisfied count the report may claim', async () => {
    const c = await mission();
    await say(c, 'dừng lại');
    await cli(c, 'verify', 'all', 'test', 'true # vitest 4 passed', '--run');
    const rep = await check(c);
    expect(rep.verdict).toBe('not-closable');
    expect(rep.status).toBe('stopped');
    const r = checkOwnerReport({ reply: vi(), closure: rep });
    expect(r.findings.map((f) => f.code)).toContain('open-items-hidden');
  });
});
