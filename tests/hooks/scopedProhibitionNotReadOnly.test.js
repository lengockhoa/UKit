// A prohibition scoped to a NAMED target ("Không sửa BAGuide") is not a task-wide read-only
// declaration. Raw event: the owner's 2026-11-02T16:58:21Z continuation prompt (fix + rerun +
// npm verification) was routed READ_ONLY solely because of that one clause.
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const ROOT = path.resolve(__dirname, '..', '..');
const OWNER = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'owner-continue-verification-prompt.txt'), 'utf8');
const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('scoped prohibition is not a read-only declaration', () => {
  it('keeps the exact owner continuation prompt implementation-scoped', () => {
    expect(kind(OWNER)).toBe('CODE_IMPLEMENTATION');
  });
  it('keeps a named-target prohibition plus a repair order implementation-scoped', () => {
    expect(kind('Không sửa BAGuide. Test fail: sửa nguyên nhân rồi chạy lại bộ kiểm tra.')).toBe('CODE_IMPLEMENTATION');
  });
  it.each([
    'Kiểm tra log. Không sửa code.',
    'Chỉ điều tra. Không sửa gì.',
    'Debug OMP, đọc log, tìm root cause và báo cáo. Không sửa code dự án.',
    'Audit-only task. Không sửa file. Report fields: fix direction.',
    'Điều tra. Không sửa BAGuide.',
    'Điều tra và báo cáo. Không sửa runtime đang chạy.',
    'Audit logs. Không sửa dữ liệu.',
  ])('still treats a generic prohibition as read-only: %s', (prompt) => {
    expect(kind(prompt)).toBe('READ_ONLY');
  });
});
