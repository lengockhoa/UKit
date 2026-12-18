// V5-14 wave 6: the prompt gate path of a pending owner choice on each engine, the resume reminder, and the exact
// instruction the agent receives per outcome (selected, declined, expired, wrong task).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const pc = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/pending-confirmation.mjs')).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

let tmp; let SID; let n = 0;
beforeEach(() => { SID = `w66-${process.pid}-${++n}`; tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w66-gate-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const OPTS = [{ id: 'gcs', label: 'GCS bucket', difference: 'rẻ hơn' }, { id: 's3', label: 'S3 bucket', difference: 'nhanh hơn' }];
const route = (task, engine) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine, taskInstanceId: task }));
};
const propose = (extra = {}) => pc.proposeConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', summary: 'chọn nơi lưu', impact: 'chi phí', options: OPTS, ...extra });
const say = (text) => gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp }, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: text } });
const start = (source) => gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp }, payload: { hook_event_name: 'SessionStart', session_id: SID, source } });

describe('V5-14 choice through the prompt gate on every engine', () => {
  // V5-14 #382 #313 #72
  it.each(['claude', 'codex', 'omp'])('on %s the same plain reply selects the same option for the live task', async (engine) => {
    route('T1', engine); propose({ engine });
    const r = await say('2');
    expect(r.stdout).toMatch(/Owner chọn phương án "S3 bucket" \(s3\)/);
    expect(JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8'))).toMatchObject({ status: 'selected', selectedOption: 's3', engine });
  });
  // V5-14 #383
  it('the text-only numbered reply and the label reply reach the same recorded option identity', async () => {
    route('T1', 'claude'); propose();
    await say('GCS bucket');
    expect(JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8')).selectedOption).toBe('gcs');
  });
  // V5-14 #194
  it('a pending choice is reminded after compact or resume but not on a fresh startup', async () => {
    propose();
    for (const source of ['compact', 'resume']) expect((await start(source)).stdout).toMatch(/\[ukit-confirm\] Owner decision still pending: .*GCS bucket/);
    expect((await start('startup')).stdout).toBe('');
  });
  // V5-14 #240
  it('an expired choice is not reminded on resume and the late answer is reported expired, never executed', async () => {
    route('T1', 'claude');
    pc.proposeConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', summary: 'chọn nơi lưu', impact: 'chi phí', options: OPTS, now: Date.now() - 2 * 3600000 });
    expect((await start('resume')).stdout).toBe('');
    const r = await say('1');
    expect(r.stdout).toMatch(/đã hết hạn: KHÔNG thực hiện/);
    expect(pc.readPendingConfirmation(tmp, SID)).toBeNull();
  });
  // V5-14 #156
  it('a declined choice tells the agent to stop that step without asking again, and the file records declined', async () => {
    route('T1', 'claude'); propose();
    const r = await say('Không');
    expect(r.stdout).toMatch(/dừng bước đó.*không hỏi lại/);
    expect(JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8')).status).toBe('declined');
  });
  // V5-14 #233
  it('a task change between the question and the answer tells the agent not to execute the step', async () => {
    route('T2', 'claude'); propose();
    const r = await say('1');
    expect(r.stdout).toMatch(/task đã đổi\): KHÔNG thực hiện/);
    expect(pc.readPendingConfirmation(tmp, SID).selectedOption).toBeNull();
  });
  // V5-14 #206
  it('an unrelated prompt neither resolves nor disturbs the pending choice and adds no confirm output', async () => {
    route('T1', 'claude'); const p = propose();
    const r = await say('hãy sửa lỗi chính tả trong README rồi chạy test');
    expect(r.stdout).not.toMatch(/ukit-confirm/);
    expect(pc.readPendingConfirmation(tmp, SID).id).toBe(p.id);
  });
});
