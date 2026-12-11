// @test-size small
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const GOOD = 'Đã làm: sửa lỗi làm tròn trong `src/totals.js`.\nĐã kiểm chứng: chạy vitest tests/totals.test.js, 3 test đạt trên ứng viên abc1234.\nCần làm thêm: không có việc nào chỉ chủ dự án làm được.';
const codes = (r) => r.findings.map((f) => f.code);
const closable = { verdict: 'closable', status: 'ok', requirements: { satisfied: 4, total: 4 }, items: [] };
const open = { verdict: 'not-closable', status: 'open', requirements: { satisfied: 3, total: 4 }, items: ['R-4: stale evidence (src/a.js)'] };

describe('V5-15 final owner report in Vietnamese with concrete verified behavior', () => {
  // V5-15 #486
  it('a Vietnamese report with the three sections passes; an English report is refused as wrong-language', () => {
    expect(checkOwnerReport({ reply: GOOD })).toEqual({ ok: true, findings: [] });
    const en = 'Done: fixed the rounding bug in the totals module.\nVerified: ran the unit tests and all of them pass.\nRemaining: nothing is outstanding for the owner here.';
    expect(codes(checkOwnerReport({ reply: en }))).toContain('wrong-language');
  });

  // V5-15 #486
  it('each missing section is named and the forbidden label Còn dở is refused', () => {
    const r = checkOwnerReport({ reply: 'Đã làm: sửa lỗi làm tròn trong mô-đun tổng, kiểm tra bằng bộ test đơn vị của dự án.' });
    expect(r.findings.find((f) => f.code === 'missing-section').detail).toBe('Đã kiểm chứng, Cần làm thêm');
    expect(codes(checkOwnerReport({ reply: `${GOOD}\nCòn dở: một việc` }))).toContain('forbidden-label');
  });

  // V5-15 #486 #494
  it('exact literals (final candidate, command, path) must survive verbatim; an altered one is reported by name', () => {
    expect(checkOwnerReport({ reply: GOOD, requiredLiterals: ['abc1234', 'src/totals.js'] }).ok).toBe(true);
    const r = checkOwnerReport({ reply: GOOD, requiredLiterals: ['abc1235', 'src/totals.js'] });
    expect(r.findings).toEqual([{ code: 'literal-altered', detail: 'abc1235' }]);
  });
});

describe('V5-15 release and delivery claims need real verified records', () => {
  const claim = `${GOOD}\nĐã publish @ngockhoale/ukit lên npm.`;
  // V5-15 #496
  it('an npm release claim with no verified release record is refused as unobserved', () => {
    expect(codes(checkOwnerReport({ reply: claim, releases: [] }))).toContain('unobserved-release-claim');
    expect(codes(checkOwnerReport({ reply: claim, releases: [{ version: '1.0.0' }] }))).toContain('unobserved-release-claim');
  });

  // V5-15 #496
  it('the same claim passes once a release record carries the post-publish verified ref; a negated claim never needs one', () => {
    expect(codes(checkOwnerReport({ reply: claim, releases: [{ version: '1.0.0', verifiedRef: 'verify-release --post-publish' }] }))).not.toContain('unobserved-release-claim');
    expect(codes(checkOwnerReport({ reply: `${GOOD}\nChưa publish lên npm.`, releases: [] }))).not.toContain('unobserved-release-claim');
  });
});

describe('V5-15 remaining required conditions stay visible', () => {
  // V5-15 #497 #499
  it('with an open ledger an empty, none-only or nothing-remains Cần làm thêm section is refused as hiding open items', () => {
    const base = 'Đã làm: sửa lỗi làm tròn trong mô-đun tổng.\nĐã kiểm chứng: chạy bộ test đơn vị đạt.\nCần làm thêm:';
    for (const tail of ['', ' không', ' Không có việc gì cần làm thêm.', ' tất cả yêu cầu đã đạt']) {
      expect(codes(checkOwnerReport({ reply: base + tail, closure: open }))).toContain('open-items-hidden');
    }
  });

  // V5-15 #497
  it('an open ledger passes when the section names the remaining item with its blocker; a closable ledger needs no list', () => {
    const named = 'Đã làm: sửa lỗi làm tròn trong mô-đun tổng.\nĐã kiểm chứng: chạy bộ test đơn vị đạt.\nCần làm thêm: R-4 còn thiếu bằng chứng mới sau khi sửa src/a.js; chạy lại kiểm tra rồi ghi nhận.';
    expect(codes(checkOwnerReport({ reply: named, closure: open }))).not.toContain('open-items-hidden');
    expect(checkOwnerReport({ reply: GOOD, closure: closable }).ok).toBe(true);
  });

  // V5-15 #482 #442
  it('a requirement count in the report must equal the ledger; a different count is reported with both numbers', () => {
    const r = checkOwnerReport({ reply: `${GOOD}\nĐạt 4/4 yêu cầu.`, closure: { ...closable, requirements: { satisfied: 3, total: 4 }, verdict: 'closable' } });
    expect(r.findings).toEqual([{ code: 'count-mismatch', detail: 'report 4/4, ledger 3/4' }]);
    expect(checkOwnerReport({ reply: `${GOOD}\nĐạt 4/4 yêu cầu.`, closure: closable }).ok).toBe(true);
  });
});
