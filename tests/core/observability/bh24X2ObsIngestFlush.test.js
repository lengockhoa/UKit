import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-flush-'));
  roots.push(root);
  const file = path.join(root, '.ukit/storage/cache/hook-latency/s.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const rows = Array.from({ length: 10 }, (_, i) => JSON.stringify({
    v: 1, ts: 1.7e12 + i, event: 'PreToolUse', tool: 'Bash', hook: `h${i}.sh`, elapsedMs: 5,
  }));
  fs.writeFileSync(file, `${rows.join('\n')}\n`);
  return root;
}

// One collect as its own process would run it: a new recorder, an empty queue.
async function collect(root, stored, fails) {
  let writes = 0;
  const recorder = createRecorder({
    root: path.join(root, 'unused'),
    config: { observability: { stage: 'default' } },
    writer: async (record) => {
      writes += 1;
      if (fails(writes)) return { ok: false, reason: 'io_eio' };
      stored.push(record.payload.name);
      return { ok: true };
    },
  });
  await ingestStoredTelemetry({
    projectRoot: root, recorder, sources: ['hook_latency'], flush: () => recorder.flush({ deadlineMs: 5000 }),
  });
}

describe('ingest cursors and a flush that partly fails', () => {
  it('loses no row when one write in the middle fails', async () => {
    const root = project();
    const stored = [];
    await collect(root, stored, (n) => n === 4);
    await collect(root, stored, () => false);
    expect(new Set(stored).size).toBe(10);
    expect(stored.length).toBe(10);
  });

  it('stops growing the store when the same write keeps failing', async () => {
    const root = project();
    const stored = [];
    let healthyWrites = 3;
    for (let run = 0; run < 5; run += 1) {
      await collect(root, stored, (n) => run > 0 || n > healthyWrites);
    }
    expect(stored.length).toBe(3);
    healthyWrites = 0;
    await collect(root, stored, () => false);
    expect(new Set(stored).size).toBe(10);
  });

  it('keeps what was written from the second failed collect on', async () => {
    const root = project();
    const stored = [];
    for (let run = 0; run < 4; run += 1) await collect(root, stored, (n) => n === 4);
    expect(new Set(stored).size).toBe(10);
    expect(stored.length).toBe(10);
  });

  // A context line adapts to several records, so a failed write can leave a row written in part.
  it('does not skip records of a row that replaced the partly written one', async () => {
    const root = project();
    const file = path.join(root, '.ukit/storage/cache/retriever-lanes.jsonl');
    const line = (names) => `${JSON.stringify({ ts: 1.7e12, mergedPaths: names })}\n`;
    const written = [];
    const run = async (fails) => {
      let queue = [];
      const recorder = {
        emit: (record) => { queue.push(record); return { status: 'accepted' }; },
        health: () => ({ queue_depth: queue.length, queue_bound: 1000 }),
        discard: () => { queue = []; },
      };
      const flush = async () => {
        const count = fails ? 2 : queue.length;
        written.push(...queue.slice(0, count));
        queue = [];
        return { status: fails ? 'error' : 'ok', written: count };
      };
      await ingestStoredTelemetry({ projectRoot: root, recorder, sources: ['context'], flush });
    };
    fs.writeFileSync(file, line(['a1.js', 'a2.js', 'a3.js']));
    await run(true);
    expect(written).toHaveLength(2);
    fs.writeFileSync(file, line(['b1.js', 'b2.js', 'b3.js']));
    await run(false);
    expect(written).toHaveLength(5);
  });
});
