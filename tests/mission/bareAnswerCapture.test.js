// @test-size medium
// A reply that only answers the question this session was asked is journaled with that question's id and never becomes
// a requirement of its own. Plan: 5 cases, one temp project each, real capture step + real confirmation store.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { proposeConfirmation, readPendingConfirmation, resolveConfirmation } from '../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bare-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const say = (prompt, sid = 's1') => captureStep({ projectRoot: root, payload: { prompt, session_id: sid } });
const mid = () => readActive(root).activeMissionId;
const reqs = async () => Object.values((await loadGraph({ projectRoot: root, missionId: mid() })).state.reqs).map((r) => r.text);
const last = () => listPrompts(root, mid()).at(-1);
const OPTIONS = [{ id: 'gcs', label: 'GCS bucket' }, { id: 's3', label: 'S3 bucket' }];
const ask = (options = OPTIONS, extra = {}) => proposeConfirmation({ projectRoot: root, sessionId: 's1', summary: 'where to store', impact: 'cost', options, ...extra });
const GOAL = 'add upload support in src/upload.js';

describe('bare answers stay out of the requirements', () => {
  it.each([['2', OPTIONS], ['phương án 2', OPTIONS], ['S3 bucket', OPTIONS], ['Không', OPTIONS], ['Có', null], ['ok làm đi', null]])('%s after the gate resolved it', async (reply, options) => {
    await say(GOAL); const p = ask(options);
    expect(['selected', 'declined', 'confirmed']).toContain(resolveConfirmation({ projectRoot: root, sessionId: 's1', reply }).status);
    await say(reply);
    expect(await reqs()).toEqual([GOAL]);
    expect(last()).toMatchObject({ text: reply, origin: 'user', answers: { confirmationId: p.id, kind: 'generic' } });
  });

  it('works when capture runs before the question is resolved, and leaves the question pending', async () => {
    await say(GOAL); const p = ask();
    await say('2');
    expect(await reqs()).toEqual([GOAL]);
    expect(readPendingConfirmation(root, 's1')).toMatchObject({ id: p.id, status: 'pending' });
  });

  it.each(['S3 bucket and add a README', 'dùng S3 bucket, thêm test cho upload.js'])('an answer that also gives work keeps that work: %s', async (reply) => {
    await say(GOAL); ask();
    resolveConfirmation({ projectRoot: root, sessionId: 's1', reply });
    await say(reply);
    expect((await reqs()).length).toBeGreaterThan(1);
    expect(last().answers).toBeUndefined();
  });

  it('nothing asked, another session asked, or an expired question: the prompt is handled as before', async () => {
    await say(GOAL); await say('2');
    const without = (await reqs()).length;
    expect(without).toBe(2);
    ask(OPTIONS, { ttlMs: 1, now: Date.now() - 1000 }); await say('phương án 1');
    expect(last().answers).toBeUndefined();
    ask(); await say('2', 's2');
    expect(last()).toMatchObject({ sessionKey: 's2', text: '2' });
    expect(last().answers).toBeUndefined();
  });
});
