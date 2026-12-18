// V5-14 close-h: concrete properties of the pending owner confirmation (options, binding, expiry, provenance).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const pc = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/pending-confirmation.mjs')).href);

let tmp; let SID; let n = 0;
beforeEach(() => { SID = `vc-${process.pid}-${++n}`; tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-confirm-close-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const base = (extra = {}) => ({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', summary: 'chon noi luu', impact: 'chi phi', ...extra });
const file = () => JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8'));

describe('V5-14 confirmation close', () => {
  // V5-14 #103: only the meaningful tradeoff and available eligible options are presented
  it('V5-14 #103 caps the choice at six options, drops blanks and duplicate ids, and clips long text', () => {
    const many = pc.proposeConfirmation(base({ options: ['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8'] }));
    expect(many.options.length).toBe(6);
    const opts = [{ id: 'a', label: 'A', difference: 'x'.repeat(500) }, { id: 'a', label: 'dup of a' }, { label: '   ' }, { id: 'b', label: 'B'.repeat(200) }];
    const p = pc.proposeConfirmation(base({ options: opts }));
    expect(p.options.map((o) => o.id)).toEqual(['a', 'b']);
    expect(p.options[0].difference.length).toBeLessThanOrEqual(200);
    expect(p.options[1].label.length).toBeLessThanOrEqual(80);
    expect(p.options.some((o) => o.label === 'dup of a')).toBe(false);
  });

  // V5-14 #106: plain short response path when rich controls are unavailable
  it('V5-14 #106 the rendered ask is one short plain-text line that states the reply words', () => {
    const yn = pc.renderProposal(pc.proposeConfirmation(base()));
    expect(yn).toContain('Trả lời “Có”');
    expect(yn).toContain('“Không”');
    expect(yn).not.toContain('\n');
    expect(yn.length).toBeLessThan(400);
    const multi = pc.renderProposal(pc.proposeConfirmation(base({ options: ['GCS', 'S3'] })));
    expect(multi).toContain('Trả lời số hoặc tên lựa chọn');
    expect(multi).not.toContain('\n');
  });

  // V5-14 #153: an expired selection is reevaluated only where needed
  it('V5-14 #153 an expired proposal is reported once, never selected, and a fresh proposal is then possible', () => {
    const t0 = 1_000_000;
    pc.proposeConfirmation(base({ options: ['GCS', 'S3'], ttlMs: 1000, now: t0 }));
    const late = pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: '1', now: t0 + 5000 });
    expect(late.status).toBe('expired');
    expect(late.option).toBeUndefined();
    expect(file().selectedOption).toBeNull();
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: '1', now: t0 + 5001 }).status).toBe('none');
    pc.proposeConfirmation(base({ options: ['GCS', 'S3'], now: t0 + 6000 }));
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: '2', now: t0 + 6100 }).status).toBe('selected');
  });

  // V5-14 #154 / #142: the decision is bound to the current task, session, engine and project
  it('V5-14 #154 the stored proposal carries task, session, engine and real project root', () => {
    pc.proposeConfirmation(base({ engine: 'omp' }));
    expect(file()).toMatchObject({ taskInstanceId: 'T1', sessionId: SID, engine: 'omp', projectRoot: tmp, status: 'pending' });
  });
  it('V5-14 #154 a different project root never sees or resolves the proposal', () => {
    pc.proposeConfirmation(base());
    const other = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-confirm-other-')));
    try {
      expect(pc.readPendingConfirmation(other, SID)).toBeNull();
      expect(pc.resolveConfirmation({ projectRoot: other, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' }).status).toBe('none');
      expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });

  // V5-14 #137: approval invalidated by a task change stays enforced independently
  it('V5-14 #137 after the live task changes the approval is not consumed and the file keeps its original task', () => {
    pc.proposeConfirmation(base());
    const r = pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T2', reply: 'Có' });
    expect(r.status).toBe('wrong-task');
    expect(file()).toMatchObject({ status: 'pending', taskInstanceId: 'T1', resolvedAt: null, consumedBy: null });
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' }).status).toBe('confirmed');
  });

  // V5-14 #205: record the actual selection source
  it('V5-14 #205 the selection records the chosen option id and a hash of the reply, not the raw reply', () => {
    pc.proposeConfirmation(base({ options: [{ id: 'gcs', label: 'GCS' }, { id: 's3', label: 'S3' }] }));
    pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'phương án 2' });
    const f = file();
    expect(f.selectedOption).toBe('s3');
    expect(f.consumedBy).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(f)).not.toContain('phương án 2');
    expect(typeof f.resolvedAt).toBe('number');
  });

  // V5-14 #151: only the latest pending proposal per session is live
  it('V5-14 #151 a newer proposal replaces the older pending one so a reply binds to the newest only', () => {
    const a = pc.proposeConfirmation(base({ summary: 'first' }));
    const b = pc.proposeConfirmation(base({ summary: 'second' }));
    expect(b.id).not.toBe(a.id);
    const r = pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' });
    expect(r.proposal.id).toBe(b.id);
    expect(r.proposal.summary).toBe('second');
  });

  // V5-14 #166: resume when the authenticated response reaches the recorded dependency (fresh read from disk)
  it('V5-14 #166 a pending proposal survives from disk and resolves later on the same task', () => {
    const p = pc.proposeConfirmation(base({ now: 10 , ttlMs: 10_000_000 }));
    const reread = pc.readPendingConfirmation(tmp, SID);
    expect(reread.id).toBe(p.id);
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'đồng ý', now: 5000 }).status).toBe('confirmed');
  });

  // V5-14 #203: preference questions (options) and permission requests (yes/no) are separate shapes
  it('V5-14 #203 a yes or no reply does not pick an option and a number does not confirm a yes-no proposal', () => {
    pc.proposeConfirmation(base({ options: ['GCS', 'S3'] }));
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' }).status).toBe('ambiguous');
    pc.proposeConfirmation(base());
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: '1' }).status).toBe('ambiguous');
  });
});
