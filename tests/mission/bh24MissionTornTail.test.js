import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { appendJsonlSync, ensureMission, missionDir, readJsonl, withMissionLock } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { appendDispatchRecord, dispatchRecordPath, readDispatchRecords } from '../../template_project/.claude/ukit/runtime/dispatch-record.mjs';
import { listPrompts, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { captureUsageShadow } from '../../template_project/.claude/ukit/runtime/usage-capture.mjs';
import { recordNamed } from '../../template_project/.claude/ukit/runtime/tmp-clean.mjs';

// A crash in the middle of an append leaves a last line with no newline. The next record must not be glued to it.
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-torn-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const cut = (file) => fs.truncateSync(file, fs.statSync(file).size - 7);

describe('append after a torn last line', () => {
  it('mission JSONL store keeps the next record', () => {
    const base = path.join(dir, 'graph-archive');
    for (const id of ['T-1', 'T-2']) appendJsonlSync(base, { id });
    cut(`${base}.jsonl`);
    appendJsonlSync(base, { id: 'T-3' });
    appendJsonlSync(base, { id: 'T-4' });
    expect(readJsonl(base).map((e) => e.id)).toEqual(['T-1', 'T-3', 'T-4']);
    expect(fs.readFileSync(`${base}.jsonl`, 'utf8')).not.toContain('\n\n');
  });

  it('dispatch records keep the next record', async () => {
    const rec = (requestKey) => ({ kind: 'dispatch', requestKey });
    for (const k of ['r1', 'r2']) await appendDispatchRecord(dir, rec(k));
    cut(dispatchRecordPath(dir));
    await appendDispatchRecord(dir, rec('r3'));
    expect((await readDispatchRecords(dir)).map((r) => r.requestKey)).toEqual(['r1', 'r3']);
  });

  it('temp-folder named list keeps the next path', () => {
    const env = { ...process.env, TMPDIR: dir, TEMP: dir, TMP: dir };
    recordNamed('sid-torn', ['/x/n1'], env);
    recordNamed('sid-torn', ['/x/n2'], env);
    const file = fs.readdirSync(dir, { recursive: true }).map((n) => path.join(dir, n)).find((n) => n.endsWith('.ukit-named.jsonl'));
    cut(file);
    recordNamed('sid-torn', ['/x/n3'], env);
    const paths = fs.readFileSync(file, 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l).p]; } catch { return []; } });
    expect(paths).toEqual(['/x/n1', '/x/n3']);
  });

  it('usage rows written again after a killed Stop are not glued to the half row', async () => {
    fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ usageCapture: { stage: 'shadow' } }));
    const transcript = path.join(dir, 't.jsonl');
    const line = (id) => JSON.stringify({ type: 'assistant', message: { id, role: 'assistant', usage: { input_tokens: 10, output_tokens: 1 } } });
    fs.writeFileSync(transcript, `${line('m1')}\n${line('m2')}\n`);
    const run = () => captureUsageShadow({ projectRoot: dir, payload: { session_id: 's', transcript_path: transcript }, harness: 'claude-code' });
    await run();
    const logs = path.join(dir, '.ukit', 'storage', 'cache', 'usage-capture');
    const log = path.join(logs, fs.readdirSync(logs).find((f) => f.endsWith('.jsonl')));
    cut(log);
    fs.rmSync(log.replace(/\.jsonl$/, '.cursor.json')); // written after the rows: not reached
    await run();
    const ids = fs.readFileSync(log, 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l).messageId]; } catch { return []; } });
    expect(ids).toEqual(['m1', 'm2']);
  });

  // The cut is a read, then a truncate: a writer without the lock would remove what the lock holder appends in between.
  it('the prompts journal is not cut while another writer holds the mission', async () => {
    const { missionId } = ensureMission({ projectRoot: dir, sessionKey: 's' });
    const record = (text) => recordPrompt({ projectRoot: dir, missionId, sessionKey: 's', text });
    await record('Add a CSV export.');
    const file = path.join(missionDir(dir, missionId), 'journal.jsonl');
    fs.appendFileSync(file, '{"promptId":"P-9","text":"half wri');
    const held = await withMissionLock(dir, missionId, () => record('Add an audit log.'));
    expect(held.value.ok).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).toContain('half wri');
    expect(listPrompts(dir, missionId).map((p) => p.text)).toEqual(['Add a CSV export.', 'Add an audit log.']);
  });

  // Others wait on the same lock: an owner STOP written only after it would let a waiting dispatch through.
  it('a prompt is on disk before the recorder waits for the mission lock', async () => {
    const { missionId } = ensureMission({ projectRoot: dir, sessionKey: 's' });
    let pending;
    let seen = [];
    await withMissionLock(dir, missionId, async () => {
      pending = recordPrompt({ projectRoot: dir, missionId, sessionKey: 's', text: 'stop', ownerStop: true });
      seen = listPrompts(dir, missionId).map((p) => p.text);
    }, { deadlineMs: 2000 });
    await pending;
    expect(seen).toEqual(['stop']);
  });
});
