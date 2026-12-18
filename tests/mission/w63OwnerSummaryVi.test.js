// V5-08 wave 6: the Vietnamese task-outcome report is checked against the closure ledger, not just accepted.
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

const OPEN = { verdict: 'open', status: 'open', requirements: { satisfied: 2, total: 3 }, items: [{ id: 'R-3' }] };
const GOOD = [
  'Đã làm: khôi phục công việc đang chạy sau khi nâng cấp, tái sử dụng bằng chứng của ứng viên cũ và chạy lại kiểm thử bị ảnh hưởng.',
  'Đã kiểm chứng: 2/3 yêu cầu đã có bằng chứng; lệnh `ukit mission restore` cho ra đúng nhiệm vụ cũ.',
  'Cần làm thêm: yêu cầu thứ ba còn chờ quyết định của chủ dự án.',
].join('\n');

describe('Vietnamese task outcome report check', () => {
  // V5-08 #486 #227
  it('a Vietnamese report with the three sections, the exact command literal and the ledger count is accepted', () => {
    expect(checkOwnerReport({ reply: GOOD, closure: OPEN, requiredLiterals: ['ukit mission restore'], releases: [] })).toEqual({ ok: true, findings: [] });
  });

  // V5-08 #486
  it('the same outcome written in English is rejected as the wrong language', () => {
    const en = 'Done: recovered the running work after the upgrade, reused earlier evidence and re-ran the impacted tests. Verified: 2/3 requirements have evidence. Remaining: the third requirement waits for the owner decision.';
    expect(checkOwnerReport({ reply: en, closure: OPEN }).findings.map((f) => f.code)).toContain('wrong-language');
  });

  // V5-08 #486
  it('a report whose requirement count differs from the ledger is rejected with both numbers', () => {
    const r = checkOwnerReport({ reply: GOOD.replace('2/3 yêu cầu', '3/3 yêu cầu'), closure: OPEN });
    expect(r.ok).toBe(false);
    expect(r.findings).toContainEqual({ code: 'count-mismatch', detail: 'report 3/3, ledger 2/3' });
  });

  // V5-08 #227
  it('open work must stay visible: an empty Cần làm thêm section under an open ledger is rejected', () => {
    const hidden = GOOD.replace(/Cần làm thêm:.*$/m, 'Cần làm thêm: không');
    expect(checkOwnerReport({ reply: hidden, closure: OPEN }).findings.map((f) => f.code)).toContain('open-items-hidden');
  });

  // V5-08 #486
  it('an altered command literal and a missing section are both named', () => {
    const r = checkOwnerReport({ reply: GOOD.replace('`ukit mission restore`', '`ukit restore`').replace(/Đã kiểm chứng/, 'Đã xem'), closure: OPEN, requiredLiterals: ['ukit mission restore'] });
    const codes = r.findings.map((f) => f.code);
    expect(codes).toContain('literal-altered');
    expect(codes).toContain('missing-section');
  });
});
