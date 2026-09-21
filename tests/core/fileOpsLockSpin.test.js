import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { withFileLock } from '../../src/core/fileOps.js';

// TASK-067 — BUG-C22-17: withFileLock's stat `catch { continue }` jumped to the
// top of `while (!locked)` BEFORE the maxWait break and the backoff sleep — a
// persistent stat error (EPERM/EIO/ELOOP on a failing mount, where mkdir still
// reports EEXIST) spun the mkdir→stat→throw loop for the process lifetime.
// Lane-C twin of BUG-C22-16 (token-utils.mjs, commit 6f07717); same fix shape.

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-fileops-lock-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('BUG-C22-17 withFileLock persistent stat error is bounded', () => {
  it('self-symlink lock dir (ELOOP) exits within maxWait and skips fn (fail-closed)', async () => {
    const dir = mkTmp('eloop');
    const filePath = path.join(dir, 'state.json');
    // `<file>.lock` as a symlink to itself: mkdir → EEXIST, stat → ELOOP,
    // forever — the exact persistent-error shape that defeated maxWait.
    fs.symlinkSync(`${filePath}.lock`, `${filePath}.lock`);

    const started = Date.now();
    let ran = false;
    const result = await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 300 });
    const elapsed = Date.now() - started;

    // TASK-004: fail-closed — the mutation is skipped (journaled), never run
    // unlocked; the wait is still bounded instead of spinning forever.
    expect(ran).toBe(false);
    expect(result).toBeUndefined();
    expect(elapsed).toBeLessThan(5_000);
    expect(elapsed).toBeGreaterThanOrEqual(250);
    // The drop is journaled so the lost update is explicit, not silent.
    const journal = fs.readFileSync(`${filePath}.lock-drops.jsonl`, 'utf8')
      .split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
    expect(journal.length).toBe(1);
  });

  it('a normal held lock still honours maxWait and skips fn (fail-closed)', async () => {
    const dir = mkTmp('held');
    const filePath = path.join(dir, 'state.json');
    fs.mkdirSync(`${filePath}.lock`);
    let ran = false;
    const result = await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 200 });
    expect(ran).toBe(false);
    expect(result).toBeUndefined();
  });
});
