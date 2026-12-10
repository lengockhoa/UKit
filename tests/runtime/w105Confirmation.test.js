// @test-size small
// V5-14 wave 10: avoidable confirmations are removed while brief genuine choices stay answerable in one short reply,
// bound to the session and task, expiring, and cancelled by STOP. Temp dirs only.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cancelConfirmation, classifyConfirmationReply, proposeConfirmation, readPendingConfirmation, renderProposal, resolveConfirmation,
} from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

const roots = [];
const mk = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'w105conf-')); roots.push(r); return r; };
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

describe('V5-14 brief genuine confirmations', () => {
  // V5-14 #2
  it('a short natural yes or no answers a pending proposal in one reply', () => {
    expect(classifyConfirmationReply('ok')).toBe('yes');
    expect(classifyConfirmationReply('cứ làm theo đề xuất')).toBe('yes');
    expect(classifyConfirmationReply('không')).toBe('no');
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'dùng kênh next', impact: 'đổi dist-tag' });
    const r = resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok nhé' });
    expect(r.status).toBe('confirmed');
    expect(readPendingConfirmation(root, 's1')).toBeNull();
  });

  // V5-14 #2
  it('the proposal text is brief and marks the recommended answer', () => {
    const root = mk();
    const p = proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'chọn A', impact: 'nhỏ' });
    const text = renderProposal(p);
    expect(text).toContain('(Đề xuất)');
    expect(text.length).toBeLessThan(400);
    expect(text).toContain(`[ukit-confirm ${p.id}]`);
  });

  // V5-14 #2
  it('a reply carrying its own instruction or a question never counts as an answer', () => {
    expect(classifyConfirmationReply('ok nhưng sửa file khác luôn')).toBeNull();
    expect(classifyConfirmationReply('có chắc không?')).toBeNull();
    expect(classifyConfirmationReply('ok thôi')).toBeNull();
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'x', impact: 'y' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok nhưng đổi tên' }).status).toBe('ambiguous');
    expect(readPendingConfirmation(root, 's1')).not.toBeNull();
  });

  // V5-14 #2
  it('a STOP word never confirms and cancel drops the proposal', () => {
    expect(classifyConfirmationReply('stop')).toBeNull();
    expect(classifyConfirmationReply('dừng lại ok')).toBeNull();
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'x', impact: 'y' });
    expect(cancelConfirmation({ projectRoot: root, sessionId: 's1', reason: 'owner-stop' })).toBe(true);
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok' }).status).toBe('none');
  });

  // V5-14 #2
  it('a proposal is bound to its session and cannot be answered from another session', () => {
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'x', impact: 'y' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's2', reply: 'ok' }).status).toBe('none');
    expect(readPendingConfirmation(root, 's1')).not.toBeNull();
  });

  // V5-14 #2
  it('a proposal bound to a task refuses an answer from a different task instance', () => {
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T-1', summary: 'x', impact: 'y' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T-2', reply: 'ok' }).status).toBe('wrong-task');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', taskInstanceId: 'T-1', reply: 'ok' }).status).toBe('confirmed');
  });

  // V5-14 #2
  it('an expired proposal is not honoured and is reported as expired once', () => {
    const root = mk();
    const now = 1_000_000;
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'x', impact: 'y', ttlMs: 1000, now });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok', now: now + 5000 }).status).toBe('expired');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok', now: now + 5001 }).status).toBe('none');
  });

  // V5-14 #2
  it('a choice proposal accepts a bare number or label, rejects two options, and a refusal declines', () => {
    const root = mk();
    const options = [{ id: 'a', label: 'Giữ nguyên' }, { id: 'b', label: 'Gộp lại' }];
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'chọn', impact: 'y', options });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'giữ nguyên hay gộp lại' }).status).toBe('ambiguous');
    const r = resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: '2' });
    expect(r.status).toBe('selected');
    expect(r.option.id).toBe('b');
    proposeConfirmation({ projectRoot: root, sessionId: 's2', summary: 'chọn', impact: 'y', options });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's2', reply: 'không' }).status).toBe('declined');
  });

  // V5-14 #2
  it('an answered proposal is consumed and cannot be replayed', () => {
    const root = mk();
    proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'x', impact: 'y' });
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok' }).status).toBe('confirmed');
    expect(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply: 'ok' }).status).toBe('none');
  });

  // V5-14 #2
  it('proposing without a summary or session is refused', () => {
    const root = mk();
    expect(() => proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: '  ', impact: 'y' })).toThrow();
    expect(() => proposeConfirmation({ projectRoot: root, summary: 'x' })).toThrow();
  });
});
