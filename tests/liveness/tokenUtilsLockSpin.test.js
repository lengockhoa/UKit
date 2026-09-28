import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  readPromptCacheEntry,
  recordCompaction,
  writePromptCacheEntry,
  withFileLock,
} from '../../template_project/.claude/ukit/runtime/token-utils.mjs';

// TASK-066 — BUG-C22-16: withFileLock's stat `catch { continue }` jumped to the
// top of `while (!locked)` BEFORE the maxWait break and the backoff sleep — a
// persistent stat error (EPERM/EIO/ELOOP on a failing mount, where mkdir still
// reports EEXIST) spun the mkdir→stat→throw loop for the process lifetime.
// The fix runs the deadline check inside the catch and backs off on
// non-ENOENT errors.
// TASK-004 — F-5/F-5b: the post-timeout policy is now fail-closed + journaled:
// the callback is skipped (never run unlocked) and the drop is recorded in
// `<file>.lock-drops.jsonl`.

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-lock-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('BUG-C22-16 withFileLock persistent stat error is bounded', () => {
  it('self-symlink lock dir (ELOOP) exits within maxWait, skips fn, and journals the drop', async () => {
    const dir = mkTmp('eloop');
    const filePath = path.join(dir, 'state.json');
    // `<file>.lock` as a symlink to itself: mkdir → EEXIST, stat → ELOOP,
    // forever — the exact persistent-error shape that defeated maxWait.
    fs.symlinkSync(`${filePath}.lock`, `${filePath}.lock`);

    const started = Date.now();
    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 300 });
    const elapsed = Date.now() - started;

    expect(ran).toBe(false); // fail-closed: never run the mutation unlocked
    // Bounded: exits shortly after the 300ms budget instead of spinning forever.
    expect(elapsed).toBeLessThan(5_000);
    expect(elapsed).toBeGreaterThanOrEqual(250);
    // The skipped mutation is journaled, not silent.
    const journal = fs.readFileSync(`${filePath}.lock-drops.jsonl`, 'utf8')
      .split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
    expect(journal.length).toBe(1);
    expect(journal[0].pid).toBe(process.pid);
  });

  it('a normal held lock still honours maxWait and skips fn', async () => {
    const dir = mkTmp('held');
    const filePath = path.join(dir, 'state.json');
    fs.mkdirSync(`${filePath}.lock`);
    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 200 });
    expect(ran).toBe(false);
  });
});

// TASK-003 (SPEC §5 FR-004/FR-019) — the shipped twin's prompt-cache RMW used to
// run unlocked AND its touch path had no write-failure guard. Locking the RMW
// fixes the lost-update race; the touch guard mirrors src/core/token/index.js
// (a cache-hit touch on a read-only cache must still resolve the entry).

function promptCachePathFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'prompt-cache.json');
}

// Stall the FIRST `<file>.tmp-*` writeFile so a concurrent writer can land its
// full read→write cycle inside the stall window. Pre-fix both writers read the
// empty cache then last-write-wins; post-fix the second writer's locked
// re-read merges over the first commit. `node:fs/promises`' default export is
// `require('fs').promises`, so this spy intercepts the module under test.
function stallNextTmpWrite(delayMs = 150) {
  const realWriteFile = fs.promises.writeFile.bind(fs.promises);
  let stalled = false;
  const spy = vi.spyOn(fs.promises, 'writeFile').mockImplementation(async (target, ...rest) => {
    if (!stalled && typeof target === 'string' && target.includes('.tmp-')) {
      stalled = true;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return realWriteFile(target, ...rest);
  });
  return () => spy.mockRestore();
}

describe('TASK-003 twin prompt-cache locked RMW + touch guard', () => {
  it('two concurrent writePromptCacheEntry calls converge — both entries survive', async () => {
    const dir = mkTmp('rmw');
    const cacheDir = path.dirname(promptCachePathFor(dir));
    fs.mkdirSync(cacheDir, { recursive: true });

    const restore = stallNextTmpWrite();
    try {
      await Promise.all([
        writePromptCacheEntry(dir, { requestKey: 'rmw:writer-a', content: 'a' }),
        writePromptCacheEntry(dir, { requestKey: 'rmw:writer-b', content: 'b' }),
      ]);
    } finally {
      restore();
    }

    const doc = JSON.parse(fs.readFileSync(promptCachePathFor(dir), 'utf8'));
    const keys = doc.entries.map((entry) => entry.requestKey).sort();
    expect(keys).toEqual(['rmw:writer-a', 'rmw:writer-b']);
  });

  it('reclaims a .lock dir owned by a dead process past staleMs, then writes', async () => {
    const dir = mkTmp('stale');
    const cachePath = promptCachePathFor(dir);
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    // Pre-seeded stale lock: owner is a dead pid, mtime is far past the
    // 10s stale threshold → provably-gone holder, reclaim must succeed.
    const lockPath = `${cachePath}.lock`;
    fs.mkdirSync(lockPath);
    fs.writeFileSync(
      path.join(lockPath, 'owner'),
      `${JSON.stringify({ pid: 999999, token: 'dead-foreign-token', ts: Date.now() - 60_000 })}\n`,
    );
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lockPath, old, old);

    await writePromptCacheEntry(dir, { requestKey: 'rmw:reclaimed', content: 'post-reclaim' });

    const doc = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    expect(doc.entries.map((entry) => entry.requestKey)).toContain('rmw:reclaimed');
    expect(fs.existsSync(lockPath)).toBe(false);
  });

  it('touch:true still resolves the bumped entry when the cache dir is unwritable', async () => {
    const canDenyWithChmod = process.platform !== 'win32' && process.getuid?.() !== 0;
    if (!canDenyWithChmod) return;

    const dir = mkTmp('touch-eacces');
    await writePromptCacheEntry(dir, {
      requestKey: 'twin:locked',
      updatedAt: Date.now(),
      content: 'cached body',
    });

    const cacheDir = path.dirname(promptCachePathFor(dir));
    fs.chmodSync(cacheDir, 0o500);
    try {
      const cached = await readPromptCacheEntry(dir, 'twin:locked', { touch: true });
      expect(cached?.content).toBe('cached body');
      expect(cached?.hitCount).toBe(1);
    } finally {
      fs.chmodSync(cacheDir, 0o700);
    }
  });

  it('touch:true on a missing entry resolves null without writing', async () => {
    const dir = mkTmp('touch-absent');
    await expect(readPromptCacheEntry(dir, 'twin:absent', { touch: true })).resolves.toBeNull();
    expect(fs.existsSync(promptCachePathFor(dir))).toBe(false);
    expect(fs.existsSync(`${promptCachePathFor(dir)}.lock`)).toBe(false);
  });
});

// TASK-C91-006 (C90-06): the runtime mirror's recordCompaction performed an
// UNLOCKED read-modify-write of compact-history.json while its src twin
// (src/core/compact/index.js recordCompaction → appendCompactHistory) holds
// withFileLock. Two concurrent hook processes each prepended to a stale
// snapshot and last-write-wins silently dropped one entry.
function compactHistoryPathFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-history.json');
}

describe('C90-06 recordCompaction locked read-modify-write', () => {
  it('two concurrent recordCompaction calls converge — both entries survive', async () => {
    const dir = mkTmp('compact-rmw');
    fs.mkdirSync(path.dirname(compactHistoryPathFor(dir)), { recursive: true });

    const restore = stallNextTmpWrite();
    try {
      await Promise.all([
        recordCompaction(dir, {
          source: 'writer-a', timestamp: 1, tokensBefore: 100, tokensAfter: 10, savedTokens: 90,
        }),
        recordCompaction(dir, {
          source: 'writer-b', timestamp: 2, tokensBefore: 100, tokensAfter: 20, savedTokens: 80,
        }),
      ]);
    } finally {
      restore();
    }

    const doc = JSON.parse(fs.readFileSync(compactHistoryPathFor(dir), 'utf8'));
    expect(doc.entries.map((entry) => entry.source).sort()).toEqual(['writer-a', 'writer-b']);
  });
});
