import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readCompactHistory } from '../../src/core/compact/index.js';
import { readPromptCache, writePromptCacheEntry } from '../../src/core/token/index.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

describe('torn cache files', () => {
  let root;
  afterEach(async () => fs.rm(root, { recursive: true, force: true }));

  it.each(['', '{"entries":[{'])('are read as empty and rebuilt (%j)', async (text) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-cache-'));
    const paths = buildRuntimePaths(root);
    for (const file of [paths.promptCachePath, paths.compactHistoryPath]) {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, text);
    }
    await expect(readPromptCache(root)).resolves.toEqual({ entries: [] });
    await expect(readCompactHistory(root)).resolves.toMatchObject({ entries: [] });
    const written = await writePromptCacheEntry(root, { requestKey: 'k' });
    expect(written.entries).toHaveLength(1);
  });
});
