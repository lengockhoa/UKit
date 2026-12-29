import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir, readActive, readEvents, readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { vi.restoreAllMocks(); for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

// The speed claim is checked by counting work, not by time: segment reads, and searches of a raw segment for a kind marker.
function counters() {
  const read = vi.spyOn(fs, 'readFileSync'); const search = vi.spyOn(Buffer.prototype, 'indexOf');
  return () => {
    const found = {
      reads: read.mock.calls.filter(([f]) => /events(\.\d+)?\.jsonl$/.test(String(f))).length,
      searches: search.mock.calls.filter(([n]) => Buffer.isBuffer(n) && n.includes('"kind":')).length,
    };
    read.mockClear(); search.mockClear();
    return found;
  };
}

function journal(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
  roots.push(root);
  const dir = missionDir(root, 'M-x');
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return root;
}

const ev = (seq, kind, data = {}) => JSON.stringify({ v: 1, seq, id: `E-${seq}`, kind, ts: seq, data });

// Several kinds are matched in one pass over a byte view of each segment: offsets must stay byte offsets.
describe('readEventsOfKinds over several kinds', () => {
  it('equals a full read filtered by kind: multi-byte text, CRLF, torn line, nested marker, no final newline', () => {
    const root = journal({
      'events.0000.jsonl': `${ev(1, 'a.add', { text: 'xin chào – ✓ 🚀' })}\n${ev(2, 'other', { text: 'đệm'.repeat(50) })}\r\n{"seq":3,"kind":"a.add","data\n${ev(4, 'b.add', { nested: { kind: 'a.add' } })}\r\n`,
      'events.jsonl': `${ev(5, 'other', { nested: { kind: 'b.add' } })}\n${ev(6, 'c.add', { text: 'Ünï' })}\n${ev(7, 'b.add')}`,
    });
    const kinds = ['a.add', 'b.add', 'c.add'];
    const got = readEventsOfKinds(root, 'M-x', kinds);
    expect(got.map((e) => e.seq)).toEqual([1, 4, 6, 7]);
    expect(got).toEqual(readEvents(root, 'M-x').filter((e) => kinds.includes(e.kind)));
  });

  it('takes a kind with regex characters literally', () => {
    const root = journal({ 'events.jsonl': `${ev(1, 'aXadd')}\n${ev(2, 'a.add')}\n${ev(3, 'b(1)|c')}\n` });
    expect(readEventsOfKinds(root, 'M-x', ['a.add', 'b(1)|c']).map((e) => e.seq)).toEqual([2, 3]);
  });
});

describe('the work of a kind-filtered read', () => {
  it('looks for several kinds in one pass, not once per kind', () => {
    const root = journal({ 'events.jsonl': `${ev(1, 'a.add')}\n${ev(2, 'b.add')}\n` });
    const work = counters();
    expect(readEventsOfKinds(root, 'M-x', ['a.add', 'b.add', 'c.add', 'd.add', 'e.add', 'f.add'])).toHaveLength(2);
    expect(work()).toEqual({ reads: 1, searches: 0 });
  });

  it('reads the journal once less in a checkpoint and in a restore', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
    roots.push(root);
    await runHook({ projectRoot: root, deadlineMs: 8000, payload: { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page.' } });
    const missionId = readActive(root).sessions.s.missionId;
    const work = counters();
    await writeCheckpoint({ projectRoot: root, missionId });
    const checkpoint = work();
    await renderRestore({ projectRoot: root, missionId, sessionKey: 's' });
    const restore = work();
    expect([checkpoint.searches, restore.searches]).toEqual([0, 0]);
    expect(checkpoint.reads).toBeLessThanOrEqual(4); // 5 before the fix
    expect(restore.reads).toBeLessThanOrEqual(5); // 6 before the fix
  });
});
