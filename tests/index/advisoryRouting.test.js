// TASK-C85-019: an explicit no-change/advisory assertion must route informational even
// when the prompt carries mutation vocabulary as SUBJECT MATTER ("không tạo thay đổi",
// "giữ nguyên mã", "do not change anything"). The reported defect: such prompts fired
// implementSignal/smallFixSignal/failureSignal, escaped consultationOnlySignal, and the
// completion gate then demanded write-evidence for a turn the user said must not edit.
//
// Precedence rule under test: an unambiguous implement order OUTSIDE the negated/advisory
// clause still wins ("sửa file X nhưng giữ nguyên Y" stays mutating); mutation vocabulary
// inside negated/conditional/purpose/quoted/report clauses does not block the advisory
// override.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { deriveTaskRoute } from '../../src/index/taskRouting.js';

const loadRouteTaskModule = () => import('../../template_project/.claude/ukit/index/route-task.mjs');

// Verbatim user report from the incident (task file §Problem).
const USER_VERBATIM = 'Completion gate vẫn đang yêu cầu sửa file, nhưng bạn đã chọn '
  + 'chỉ tư vấn. Tôi sẽ giữ nguyên mã theo lựa chọn đó, không tạo thay đổi chỉ để '
  + 'qua gate. Đây là xung đột của hook: yêu cầu write-evidence cho cả lượt không '
  + 'triển khai. Muốn những lượt tư vấn kết thúc bình thường, hook cần được cấu '
  + 'hình để chỉ yêu cầu bằng chứng sửa file khi yêu cầu là implement/apply/fix.';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-advisory-route-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const informationalPrompts = [
  ['user verbatim incident report', USER_VERBATIM],
  ['vi: giữ nguyên + chỉ tư vấn with fix vocabulary', 'giữ nguyên mã, chỉ tư vấn về cách fix hook'],
  ['vi: không cần sửa directive', 'không cần sửa file này, chỉ giải thích lỗi'],
  ['vi: đừng sửa directive', 'đừng sửa code, chỉ hỏi thôi'],
  ['vi: có cần sửa question', 'lỗi này có cần sửa không?'],
  ['en: do not change + just advise', 'do not change anything, just advise on how to fix the hook'],
  ['en: no changes + advisory only', 'no changes needed, advisory only: why does the test crash?'],
  ['en: keep unchanged', 'keep the config unchanged, only advise whether this error needs a fix'],
  ['en: plain should-I question', 'should I fix the hook?'],
  // Second-wave incident (C85-019b): question ABOUT a defect — no imperative,
  // Vietnamese status tail without '?', must not mint the bug-fix floor.
  ['vi: defect status question verbatim', 'Không biết bộ pstack mới đã khắc phục được lỗi này chưa nhỉ'],
  ['vi: question tail chưa', 'hook này đã fix chưa'],
  ['vi: question tail không nhỉ', 'lỗi này khắc phục được rồi không nhỉ'],
  ['en: should-I-fix consult with debug vocabulary', 'should I fix the hook now?'],
  ['vi: consult with imperative-looking subject', 'chỉ hỏi thôi: hook nào đang khóa stop'],
];

const mutatingPrompts = [
  ['vi: direct fix order', 'sửa file X cho tôi', 'find-cause'],
  ['en: direct fix order', 'fix the save button', 'find-cause'],
  ['vi: fix order scoped before a keep clause', 'sửa file X nhưng giữ nguyên Y', 'find-cause'],
  ['en: implement order after an advisory phrase', 'just for reference, fix the typo in fileOps', 'find-cause'],
];

describe('advisory-only prompts route informational (C85-019)', () => {
  describe.each(informationalPrompts)('src canonical: %s', (_name, promptText) => {
    it('routes informational with no completion debt', async () => {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });
      expect(route.routingContext.executionMode).toBe('informational');
      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.completionState).toBeNull();
    });
  });

  describe.each(mutatingPrompts)('src canonical: %s', (_name, promptText) => {
    it('keeps a mutating lane', async () => {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });
      expect(route.routingContext.executionMode).not.toBe('informational');
      expect(route.routeSummary.completionState?.missingEvidence).toContain('write-evidence');
    });
  });

  it('vi: an uncertainty question without assertions is not misread as an advisory order', async () => {
    const route = await deriveTaskRoute({ rootDir: tmpDir, promptText: 'tôi không biết hook này chưa?' });
    expect(route.routingContext.executionMode).toBe('informational');
  });

  describe.each([...informationalPrompts, ...mutatingPrompts])('mirror parity: %s', (_name, promptText) => {
    it('route-task.mjs emits the same verdict as src', async () => {
      const { routeTask } = await loadRouteTaskModule();
      const [canonical, mirror] = await Promise.all([
        deriveTaskRoute({ rootDir: tmpDir, promptText }),
        routeTask({ rootDir: tmpDir, promptText, adapter: 'claude', commandNamespace: '.claude' }, { deadlineMs: 20_000 }),
      ]);
      expect(mirror.routeSummary.executionMode).toBe(canonical.routingContext.executionMode);
    });
  });
});
