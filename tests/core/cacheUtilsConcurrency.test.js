import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  writeRecentCacheEntry,
  readRecentCacheEntry,
} from '../../template_project/.claude/ukit/index/cache-utils.mjs';

async function makeTmpProject() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cache-utils-'));
  return { dir, cachePath: path.join(dir, 'recent-cache.json') };
}

describe('cache-utils concurrency (locked read-modify-write)', () => {
  it('keeps every distinct entry when many processes append concurrently', async () => {
    const { cachePath } = await makeTmpProject();
    const total = 20;

    await Promise.all(
      Array.from({ length: total }, (_, i) =>
        writeRecentCacheEntry(cachePath, { requestKey: `key-${i}`, updatedAt: Date.now(), result: `r${i}` }, { maxEntries: 100 }),
      ),
    );

    const raw = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    const keys = raw.entries.map((entry) => entry.requestKey).sort();
    expect(keys).toEqual(Array.from({ length: total }, (_, i) => `key-${i}`).sort());
  });

  it('keeps the most recent maxEntries after concurrent appends', async () => {
    const { cachePath } = await makeTmpProject();
    const total = 12;
    const maxEntries = 6;

    await Promise.all(
      Array.from({ length: total }, (_, i) =>
        writeRecentCacheEntry(cachePath, { requestKey: `key-${i}`, updatedAt: i + 1 }, { maxEntries }),
      ),
    );

    const raw = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    expect(raw.entries).toHaveLength(maxEntries);
    // newest-first ordering preserved
    const updatedAts = raw.entries.map((entry) => entry.updatedAt);
    expect(updatedAts).toEqual([...updatedAts].sort((a, b) => b - a));
  });

  it('touch path does not lose concurrent distinct entries', async () => {
    const { cachePath } = await makeTmpProject();
    // seed two entries
    await writeRecentCacheEntry(cachePath, { requestKey: 'seed-a', updatedAt: 1 }, { maxEntries: 10 });
    await writeRecentCacheEntry(cachePath, { requestKey: 'seed-b', updatedAt: 2 }, { maxEntries: 10 });

    // concurrently touch the older entry while new entries stream in
    await Promise.all([
      readRecentCacheEntry(cachePath, 'seed-a', { maxEntries: 10, touch: true }),
      ...Array.from({ length: 8 }, (_, i) =>
        writeRecentCacheEntry(cachePath, { requestKey: `new-${i}`, updatedAt: 100 + i }, { maxEntries: 10 }),
      ),
    ]);

    const raw = JSON.parse(await fs.readFile(cachePath, 'utf8'));
    const keys = raw.entries.map((entry) => entry.requestKey);
    expect(keys).toContain('seed-a');
    expect(keys).toContain('seed-b');
    expect(keys.filter((key) => key.startsWith('new-'))).toHaveLength(8);
  });

  it('leaves no lock directory behind after writes settle', async () => {
    const { cachePath } = await makeTmpProject();
    await writeRecentCacheEntry(cachePath, { requestKey: 'solo', updatedAt: 1 }, { maxEntries: 5 });
    await expect(fs.stat(`${cachePath}.lock`)).rejects.toThrow();
    await expect(fs.stat(cachePath.replace(/\.json$/, '.json.tmp'))).rejects.toThrow();
  });
});
