import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ingestStoredTelemetry } from '../../../src/core/observability/adapters/ingest.js';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const row = (i) => `${JSON.stringify({ v: 1, ts: 1_700_000_000_000 + i, hookEvent: 'PreToolUse', hook: `h${i}.sh`, elapsedMs: 5, outcome: 'ok' })}\n`;
const rows = (from, to) => Array.from({ length: to - from }, (_, i) => row(from + i)).join('');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-rewrite-'));
  roots.push(root);
  const file = path.join(root, '.ukit', 'storage', 'cache', 'hook-latency', 's.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const names = [];
  const recorder = { emit: (record) => { names.push(record.payload.name); return { status: 'accepted' }; } };
  const collect = async () => {
    names.length = 0;
    await ingestStoredTelemetry({ projectRoot: root, recorder, sources: ['hook_latency'] });
    return [...names];
  };
  return { file, collect };
}

describe('a log cut down to its newest lines', () => {
  it('goes on after the rows already read', async () => {
    const { file, collect } = setup();
    fs.writeFileSync(file, rows(0, 10));
    expect(await collect()).toHaveLength(10);
    fs.writeFileSync(file, rows(6, 12));
    expect(await collect()).toEqual(['h10.sh', 'h11.sh']);
  });

  it('adds nothing when only read rows were kept, and reads the next row once', async () => {
    const { file, collect } = setup();
    fs.writeFileSync(file, rows(0, 10));
    await collect();
    fs.writeFileSync(file, rows(6, 10));
    expect(await collect()).toEqual([]);
    fs.appendFileSync(file, row(10));
    expect(await collect()).toEqual(['h10.sh']);
  });

  it('reads the whole file when the rows already read are gone', async () => {
    const { file, collect } = setup();
    fs.writeFileSync(file, rows(0, 10));
    await collect();
    fs.writeFileSync(file, rows(20, 24));
    expect(await collect()).toHaveLength(4);
  });

  it('reads from the start when the last rows read occur twice in a file that lost them', async () => {
    const { file, collect } = setup();
    const same = row(7);
    fs.writeFileSync(file, rows(0, 3) + same + same);
    await collect();
    fs.writeFileSync(file, rows(20, 22) + same + same + rows(22, 24) + same + same);
    expect(await collect()).toEqual(['h20.sh', 'h21.sh', 'h7.sh', 'h7.sh', 'h22.sh', 'h23.sh', 'h7.sh', 'h7.sh']);
  });
});
