import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { invalidateSupportView } from '../../../src/core/observability/support/projector.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('opt-out keeps the owner\'s own digest-* files', () => {
  it('removes a generated digest and nothing else that starts with digest-', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-digest-'));
    roots.push(dir);
    const own = ['digest-notes.txt', 'digest-0123456789abcdef.md'];
    for (const name of own) fs.writeFileSync(path.join(dir, name), 'my own words\n');
    fs.writeFileSync(path.join(dir, 'digest-00000000000000aa.md'), '# trace digest\n\nbody\n');
    const res = await invalidateSupportView(dir);
    expect(res.removed).toEqual(['digest-00000000000000aa.md']);
    expect(fs.readdirSync(dir).sort()).toEqual([...own].sort());
  });
});

const config = { observability: { stage: 'default' } };
const record = (n) => ({
  record_id: `r${n}`, semantic_name: 'execution.started', trace_id: 't', span_id: 's', parent_span_id: null,
  execution_id: 'e', session_id: 's', project_ref: 'p', payload: { operation: 'task', duration_ms: null },
});
const tick = () => new Promise((resolve) => setImmediate(resolve));

// The first write waits for open() and reports `first`; later writes succeed.
function heldWriter(written, first = { ok: true }) {
  let open;
  const held = new Promise((resolve) => { open = resolve; });
  let calls = 0;
  const writer = async (row) => {
    calls += 1;
    if (calls === 1) {
      await held;
      if (first.ok) written.push(row.record_id);
      return first;
    }
    await tick();
    written.push(row.record_id);
    return { ok: true };
  };
  return { writer, open: () => open() };
}

describe('recorder queue while a write is in flight', () => {
  it('writes each record once when two flushes wait for a pump that failed', async () => {
    const written = [];
    const { writer, open } = heldWriter(written, { ok: false, reason: 'io_eio' });
    const recorder = createRecorder({ root: '/unused', config, writer });
    recorder.emit(record(1));
    const flushes = [recorder.flush()];
    await tick();
    flushes.push(recorder.flush(), recorder.flush());
    for (const n of [2, 3, 4]) recorder.emit(record(n));
    open();
    await Promise.all(flushes);
    expect(written).toEqual(['r2', 'r3', 'r4']);
  });

  it('does not drop the next record when the one being written is evicted', async () => {
    const written = [];
    const { writer, open } = heldWriter(written);
    const recorder = createRecorder({ root: '/unused', config, writer, queueSize: 2 });
    recorder.emit(record(1));
    recorder.emit(record(2));
    const flushed = recorder.flush();
    await tick();
    recorder.emit(record(3));
    open();
    await flushed;
    expect(written).toEqual(['r1', 'r2', 'r3']);
  });

  it('lets a second flush give up at its own deadline while the first is still writing', async () => {
    const written = [];
    const { writer, open } = heldWriter(written);
    const recorder = createRecorder({ root: '/unused', config, writer });
    recorder.emit(record(1));
    const first = recorder.flush();
    await tick();
    const second = await recorder.flush({ deadlineMs: 20 });
    expect(second).toMatchObject({ status: 'partial', reason: 'deadline', written: 0, remaining: 1 });
    open();
    await first;
    expect(written).toEqual(['r1']);
  });
});
