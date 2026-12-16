// @test-size small
// b27 lane D — the host choice / yes-or-no control through the real prompt hook (sol-review-gate UserPromptSubmit)
// and the pending-confirmation store: a yes/no proposal and an option proposal resolve only from the owner's own
// plain reply, an answer outside the offered options or an ambiguous one is rejected and the proposal stays pending.
// Real hook + real confirmation file in a temp project. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { proposeConfirmation, readPendingConfirmation, confirmationFile } from '../../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';
import { runHook as gateHook } from '../../../template_project/.claude/hooks/sol-review-gate.mjs';

const SID = 'b27d-host';
const OPTS = [{ id: 'keep-s3', label: 'S3', difference: 'giữ hạ tầng hiện tại' }, { id: 'move-gcs', label: 'GCS', difference: 'rẻ hơn nhưng phải di chuyển dữ liệu' }];
let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-host-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const route = (task) => {
  const d = path.join(root, '.ukit/storage/cache/route-state');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: task }));
};
const propose = (extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: SID, taskInstanceId: 'T1', summary: 'chọn nơi lưu bản sao lưu', impact: 'chi phí lưu trữ', ...extra });
const say = (text, extra = {}) => gateHook({ projectRoot: root, env: { CLAUDE_PROJECT_DIR: root }, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: text, ...extra } });
const stored = () => JSON.parse(fs.readFileSync(confirmationFile(root, SID), 'utf8'));

describe('host choice and yes-or-no control', () => {
  it('[D-317] a yes/no proposal is resolved only by the owner: yes confirms, no declines, an ambiguous or system-origin reply leaves it pending', async () => {
    route('T1');
    const p = propose();
    expect(p.options).toBeNull();
    expect((await say('có', { ukit_prompt_origin: 'system' })).stdout).toBe('');
    expect(readPendingConfirmation(root, SID)?.id).toBe(p.id);
    expect((await say('không có')).stdout).toBe(''); // both yes and no words: ambiguous
    expect((await say('hãy làm phần tài liệu')).stdout).toBe('');
    expect(readPendingConfirmation(root, SID)?.id).toBe(p.id);
    expect((await say('ok')).stdout).not.toBe('');
    expect(stored()).toMatchObject({ status: 'confirmed', id: p.id });
    expect(readPendingConfirmation(root, SID)).toBeNull();
    const q = propose();
    await say('không');
    expect(stored()).toMatchObject({ status: 'declined', id: q.id });
    expect(readPendingConfirmation(root, SID)).toBeNull();
  });

  it('[D-317] an option answer outside the offered options is rejected and the choice stays pending; an offered option or a refusal resolves it', async () => {
    route('T1');
    const p = propose({ options: OPTS });
    for (const reply of ['3', '0', 'Azure', 'không chọn GCS']) {
      expect((await say(reply)).stdout, reply).toBe('');
      expect(readPendingConfirmation(root, SID)?.id, reply).toBe(p.id);
      expect(stored().selectedOption, reply).toBeNull();
    }
    expect((await say('2')).stdout).toContain('(move-gcs)');
    expect(stored()).toMatchObject({ status: 'selected', selectedOption: 'move-gcs' });
    expect(readPendingConfirmation(root, SID)).toBeNull();
    propose({ options: OPTS });
    await say('không');
    expect(stored()).toMatchObject({ status: 'declined', selectedOption: null });
  });
});
