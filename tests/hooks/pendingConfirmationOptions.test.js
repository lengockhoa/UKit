// V5-14 #107: a multi-option reply maps to the selected option identity, bound to the original task.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const pc = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/pending-confirmation.mjs')).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

let tmp; let SID; let n = 0;
beforeEach(() => { SID = `opt-${process.pid}-${++n}`; tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-confirm-opt-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const OPTS = [{ id: 'gcs', label: 'GCS bucket', difference: 'rẻ hơn' }, { id: 's3', label: 'S3 bucket', difference: 'nhanh hơn' }, { id: 'local', label: 'ổ đĩa local' }];
const propose = (extra = {}) => pc.proposeConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', summary: 'chọn nơi lưu', impact: 'chi phí', options: OPTS, ...extra });
const resolve = (reply, extra = {}) => pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply, ...extra });
const route = (task) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task }));
};

describe('multi-option pending confirmation', () => {
  it('renders every option with its difference, Recommended first', () => {
    const t = pc.renderProposal(propose());
    expect(t).toMatch(/1\. GCS bucket \(rẻ hơn\) \(Đề xuất\).*2\. S3 bucket \(nhanh hơn\).*3\. ổ đĩa local/);
  });
  it.each([['2', 's3'], ['phương án 3', 'local'], ['option 1', 'gcs'], ['dùng S3 bucket nhé', 's3']])('reply %s selects %s', (reply, id) => {
    propose();
    const r = resolve(reply);
    expect(r.status).toBe('selected');
    expect(r.option.id).toBe(id);
    expect(JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8'))).toMatchObject({ status: 'selected', selectedOption: id });
  });
  it.each(['not GCS bucket', 'no GCS bucket', 'tránh GCS bucket', 'GCS bucket thì không', "don't use S3 bucket", 'đừng dùng S3 bucket'])('a reply that rejects the only option it names (%s) is not a selection', (reply) => {
    propose();
    expect(resolve(reply).status).toBe('ambiguous');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
  });
  // 2026-12-10 review minor: "no, GCS" can mean "not GCS" or "no (to the question), GCS" — never a silent pick.
  it.each(['no, GCS bucket', 'không, S3 bucket', 'nope. GCS bucket'])('a leading refusal clause before a named option (%s) stays ambiguous', (reply) => {
    propose();
    expect(resolve(reply).status).toBe('ambiguous');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
  });
  it('a leading agreement clause still selects the named option', () => {
    propose();
    expect(resolve('ok, S3 bucket').option.id).toBe('s3');
  });
  it('dùng (use) is not đừng (do not) once accents are kept', () => {
    propose();
    expect(resolve('dùng GCS bucket').option.id).toBe('gcs');
  });
  it('an out-of-range number, an unrelated word or two named options stay ambiguous and pending', () => {
    propose();
    for (const reply of ['9', 'xin chào', 'GCS bucket hoặc S3 bucket']) expect(resolve(reply).status).toBe('ambiguous');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
  });
  it('a plain refusal declines the whole choice; a reply is consumed once', () => {
    propose();
    expect(resolve('Không').status).toBe('declined');
    propose();
    expect(resolve('2').status).toBe('selected');
    expect(resolve('2').status).toBe('none');
  });
  it('a different live task never selects an option (wrong-task, still pending)', () => {
    propose();
    expect(resolve('2', { taskInstanceId: 'T2' }).status).toBe('wrong-task');
    expect(pc.readPendingConfirmation(tmp, SID).selectedOption).toBeNull();
  });
  it('through the prompt gate the agent is told the chosen option id and label', async () => {
    route('T1'); propose();
    const r = await gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp }, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: '2' } });
    expect(r.stdout).toMatch(/Owner chọn phương án "S3 bucket" \(s3\)/);
  });
  it('without options the yes/no behaviour is unchanged (one option list never appears)', () => {
    const p = propose({ options: null });
    expect(p.options).toBeNull();
    expect(resolve('Có').status).toBe('confirmed');
  });
  it('fewer than two usable options degrade to a yes/no proposal', () => {
    expect(propose({ options: [{ label: 'only' }] }).options).toBeNull();
  });
});
