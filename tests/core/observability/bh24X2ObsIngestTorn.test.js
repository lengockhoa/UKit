import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const row = (n) => `${JSON.stringify({ v: 1, ts: 1.7e12 + n, event: 'PreToolUse', tool: 'Bash', hook: `h${n}.sh`, elapsedMs: 5 })}\n`;
const rows = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => row(from + i)).join('');
const half = (n) => row(n).slice(0, 20);

// Writes each version of the file in turn and collects after it; returns the hooks each collect emitted.
async function collectEach(...versions) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-torn-'));
  roots.push(root);
  const file = path.join(root, '.ukit/storage/cache/hook-latency/s.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const seen = [];
  for (const text of versions) {
    const names = [];
    fs.writeFileSync(file, text);
    await ingestStoredTelemetry({
      projectRoot: root,
      sources: ['hook_latency'],
      recorder: { emit: (record) => { names.push(record.payload.name); return { status: 'accepted' }; } },
    });
    seen.push(names);
  }
  return seen;
}

describe('ingest and a last line that is still being written', () => {
  it('stores the row once it is complete', async () => {
    const [first, second] = await collectEach(rows(1, 3) + half(4), rows(1, 5));
    expect(first).toEqual(['h1.sh', 'h2.sh', 'h3.sh']);
    expect(second).toEqual(['h4.sh', 'h5.sh']);
  });

  it('keeps waiting while the line grows without an end', async () => {
    const seen = await collectEach(rows(1, 1) + half(2), rows(1, 1) + row(2).slice(0, 40), rows(1, 2));
    expect(seen.slice(1)).toEqual([[], ['h2.sh']]);
  });

  it('does not lose a row appended to a line that was never finished', async () => {
    const [, second] = await collectEach(rows(1, 3) + half(4), rows(1, 3) + half(4) + row(5));
    expect(second).toEqual(['h5.sh']);
    const [, third] = await collectEach(rows(1, 3) + half(4), `${rows(1, 3)}${half(4)}\n${row(5)}`);
    expect(third).toEqual(['h5.sh']);
  });

  it('finds its place when the file is trimmed afterwards', async () => {
    const [, second] = await collectEach(rows(1, 3) + half(4), rows(2, 5));
    expect(second).toEqual(['h4.sh', 'h5.sh']);
  });
});
