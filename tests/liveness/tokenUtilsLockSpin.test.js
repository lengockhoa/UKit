import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { withFileLock } from '../../template_project/.claude/ukit/runtime/token-utils.mjs';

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
