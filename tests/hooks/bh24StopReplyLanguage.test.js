import { describe, it, expect } from 'vitest';
import { parseReplyContract, checkReply } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

const contract = parseReplyContract('---\nid: bug-fix\n---\n1. Fix.\n\nReply: what was broken, root cause, fix, how verified.\n');

describe('playbook Reply check and reply language', () => {
  it('does not judge a Vietnamese reply by English words', () => {
    const reply = 'Đã sửa xong lỗi. Nguyên nhân gốc: biến bị gán sai. Đã kiểm chứng bằng bộ kiểm thử, không còn rủi ro.';
    expect(checkReply(contract, reply)).toEqual({ ok: true, missing: [], checked: false, reason: 'language' });
    expect(checkReply(contract, reply.normalize('NFD'))).toEqual({ ok: true, missing: [], checked: false, reason: 'language' });
  });

  it('still reports the sections a short English reply lacks', () => {
    const verdict = checkReply(contract, 'Done.');
    expect(verdict.checked).toBe(true);
    expect(verdict.ok).toBe(false);
    expect(verdict.missing).toContain('root cause');
  });

  it('still checks an English reply that quotes Vietnamese', () => {
    const verdict = checkReply(contract, 'Done. The message was "Đã sửa xong lỗi, không còn rủi ro nào nữa nhé".\n```\nLỗi: không tìm thấy tệp\n```');
    expect(verdict.checked).toBe(true);
    expect(verdict.ok).toBe(false);
  });
});
