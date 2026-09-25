import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compactContextBlock, readCompactHistory, recordCompaction } from '../../src/core/compact/index.js';
import {
  buildPromptCacheStats,
  compressPromptBlock,
  readPromptCacheEntry,
  writePromptCacheEntry,
} from '../../src/core/token/index.js';

const PROMPT_CACHE_REL = path.join('.ukit', 'storage', 'cache', 'prompt-cache.json');

// TASK-003 (SPEC §5 FR-019) — stall the FIRST `<file>.tmp-*` writeFile so a
// concurrent writer completes its full read→write cycle inside the stall
// window. Pre-fix both writers read the same empty cache then last-write-wins;
// post-fix the second writer's locked re-read merges over the first commit.
function stallNextTmpWrite(delayMs = 150) {
  const realWriteFile = fsSync.promises.writeFile.bind(fsSync.promises);
  let stalled = false;
  const spy = vi.spyOn(fsSync.promises, 'writeFile').mockImplementation(async (target, ...rest) => {
    if (!stalled && typeof target === 'string' && target.includes('.tmp-')) {
      stalled = true;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return realWriteFile(target, ...rest);
  });
  return () => spy.mockRestore();
}

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-token-pipeline-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('token pipeline', () => {
  it('compresses prompt blocks while preserving structured commands and paths', () => {
    const raw = [
      '## Previous Context',
      '- Please remember to read docs/MEMORY.md for the current task.',
      '- Please remember to read docs/MEMORY.md for the current task.',
      '- node .claude/ukit/index/resolve-context.mjs "Fix auth bug" --target src/auth/login.js --type non-trivial',
      '- Recent routed lane: task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
    ].join('\n');

    const compacted = compressPromptBlock(raw, { maxTokens: 120, maxLines: 5 });

    expect(compacted.savedTokens).toBeGreaterThan(0);
    expect(compacted.text).toContain('docs/MEMORY.md');
    expect(compacted.text).toContain('src/auth/login.js');
    expect(compacted.text).toContain('yarn test tests/auth/login.test.js');
  });

  it('preserves semicolons while normalizing delimiter spacing', () => {
    const compacted = compressPromptBlock([
      'timeout:30s;retries:3',
      'a ; b',
      'a:b;c:d',
    ].join('\n'), { maxTokens: 120, maxLines: 3 });

    expect(compacted.text).toContain('timeout: 30s; retries: 3');
    expect(compacted.text).toContain('a; b');
    expect(compacted.text).toContain('a: b; c: d');
    expect(compacted.text).not.toContain('timeout: 30s: retries: 3');
  });

  it('stores prompt-cache entries and tracks hits', async () => {
    await writePromptCacheEntry(tmpDir, {
      requestKey: 'memory-recall:test',
      updatedAt: Date.now(),
      tokensBefore: 120,
      tokensAfter: 60,
      savedTokens: 60,
      content: '## Previous Context\n- cached',
    });

    const cached = await readPromptCacheEntry(tmpDir, 'memory-recall:test', { touch: true });
    expect(cached?.content).toContain('cached');
    expect(cached?.hitCount).toBe(1);

    const cacheDoc = JSON.parse(await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), 'utf8'));
    const stats = buildPromptCacheStats(cacheDoc);
    expect(stats.entryCount).toBe(1);
    expect(stats.totalHits).toBe(1);
    expect(stats.savingsLabel).toBe('50% avg');
  });

  // TASK-006 case #2 + #4: a full/unwritable cache must not reject the read —
  // the touch-write degrades to returning the in-memory touched entry.
  it('touch:true still resolves the bumped entry when the cache dir is unwritable', async () => {
    const canDenyWithChmod = process.platform !== 'win32' && process.getuid?.() !== 0;
    if (!canDenyWithChmod) {
      return;
    }

    await writePromptCacheEntry(tmpDir, {
      requestKey: 'memory-recall:locked',
      updatedAt: Date.now(),
      tokensBefore: 100,
      tokensAfter: 50,
      savedTokens: 50,
      content: '## Previous Context\n- locked',
    });

    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.chmod(cacheDir, 0o500);
    try {
      const cached = await readPromptCacheEntry(tmpDir, 'memory-recall:locked', { touch: true });
      expect(cached?.content).toContain('locked');
      expect(cached?.hitCount).toBe(1);
    } finally {
      await fs.chmod(cacheDir, 0o700).catch(() => {});
    }
  });

  // TASK-006 case #4 (regression): the read path never rejects on write failure.
  it('touch:true read never rejects on a failed cache rewrite', async () => {
    const canDenyWithChmod = process.platform !== 'win32' && process.getuid?.() !== 0;
    if (!canDenyWithChmod) {
      return;
    }

    await writePromptCacheEntry(tmpDir, {
      requestKey: 'memory-recall:reject',
      updatedAt: Date.now(),
      tokensBefore: 80,
      tokensAfter: 40,
      savedTokens: 40,
      content: '## Previous Context\n- reject',
    });

    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.chmod(cacheDir, 0o500);
    try {
      await expect(
        readPromptCacheEntry(tmpDir, 'memory-recall:reject', { touch: true }),
      ).resolves.toMatchObject({ requestKey: 'memory-recall:reject', hitCount: 1 });
    } finally {
      await fs.chmod(cacheDir, 0o700).catch(() => {});
    }
  });

  // TASK-006 case #3: missing entry contract unchanged — resolves null.
  it('touch:true resolves null for a missing cache key', async () => {
    await expect(
      readPromptCacheEntry(tmpDir, 'memory-recall:absent', { touch: true }),
    ).resolves.toBeNull();
  });
  // TASK-003 case #3 (SPEC §5 FR-019): the prompt-cache read-merge-write used to
  // run with no lock — a slower writer overwrote a concurrent writer's commit
  // because both merged over the same empty snapshot.
  it('two concurrent writePromptCacheEntry calls converge — both entries survive', async () => {
    const restore = stallNextTmpWrite();
    try {
      await Promise.all([
        writePromptCacheEntry(tmpDir, { requestKey: 'rmw:writer-a', content: 'a' }),
        writePromptCacheEntry(tmpDir, { requestKey: 'rmw:writer-b', content: 'b' }),
      ]);
    } finally {
      restore();
    }

    const doc = JSON.parse(await fs.readFile(path.join(tmpDir, PROMPT_CACHE_REL), 'utf8'));
    const keys = doc.entries.map((entry) => entry.requestKey).sort();
    expect(keys).toEqual(['rmw:writer-a', 'rmw:writer-b']);
  });

});

describe('compact runtime history', () => {
  it('builds compact blocks and records compaction savings', async () => {
    const compacted = compactContextBlock([
      '- Please remember to read docs/MEMORY.md for the current task.',
      '- Please remember to read docs/MEMORY.md for the current task.',
      '- Recent routed lane: task=simple | targets=src/core/fileOps.js | next=yarn test tests/core/fileOps.test.js',
    ], {
      header: '## Previous Context',
      maxTokens: 80,
      maxLines: 4,
    });

    expect(compacted.text).toContain('## Previous Context');
    expect(compacted.text).toContain('src/core/fileOps.js');
    expect(compacted.savedTokens).toBeGreaterThan(0);

    await recordCompaction(tmpDir, {
      source: 'unit-test',
      beforeText: [
        '## Previous Context',
        '- Please remember to read docs/MEMORY.md for the current task and use docs/PROJECT.md for the current task.',
        '- Please remember to read docs/MEMORY.md for the current task and use docs/PROJECT.md for the current task.',
        '- Recent routed lane: task=simple | targets=src/core/fileOps.js | next=yarn test tests/core/fileOps.test.js',
      ].join('\n'),
      afterText: [
        '## Previous Context',
        '- read docs/MEMORY.md + docs/PROJECT.md.',
        '- Recent routed lane: task=simple | targets=src/core/fileOps.js | next=yarn test tests/core/fileOps.test.js',
      ].join('\n'),
    });

    const history = await readCompactHistory(tmpDir);
    expect(history.entries.length).toBe(1);
    expect(history.entries[0]?.source).toBe('unit-test');
    expect(history.entries[0]?.savedTokens).toBeGreaterThan(0);
  });
});
