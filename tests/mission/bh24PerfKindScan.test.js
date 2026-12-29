import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { missionDir, readEvents, readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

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
