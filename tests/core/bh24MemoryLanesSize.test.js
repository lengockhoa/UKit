import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { retrieve } from '../../src/core/codeintel/retriever.js';
import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';

let dir;
afterEach(async () => {
  if (dir) await fs.rm(dir, { recursive: true, force: true });
  dir = null;
});

describe('retriever-lanes.jsonl', () => {
  it('stays within its size when the events are large, keeping the newest ones', async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-lanes-'));
    const file = path.join(dir, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const old = Array.from({ length: 400 }, (_, i) => `${JSON.stringify({ ts: i, pad: 'x'.repeat(11000) })}\n`);
    await fs.writeFile(file, old.join(''));
    // A retrieval over an index with one file, so that it has something to log.
    const index = path.join(dir, '.cache', 'index');
    await fs.mkdir(index, { recursive: true });
    const artifact = (name, items) => fs.writeFile(path.join(index, name),
      JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, items }));
    await artifact('files.json', [{ filePath: 'src/leaf.js', ext: '.js', mtimeMs: 1, size: 10 }]);
    await artifact('symbols.json', []);

    await retrieve(dir, 'leaf.js');

    const lines = (await fs.readFile(file, 'utf8')).split('\n').filter(Boolean);
    expect((await fs.stat(file)).size).toBeLessThan(2.1 * 1024 * 1024);
    expect(lines.length).toBeGreaterThan(100);
    expect(JSON.parse(lines.at(-2)).ts).toBe(399);
    expect(JSON.parse(lines.at(-1)).mode).toBe('search');
  });
});
