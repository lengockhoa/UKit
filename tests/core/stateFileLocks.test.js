import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { withFileLock } from '../../src/core/fileOps.js';
import { appendOutputHistory } from '../../src/core/output/index.js';
import { updateCompactPressureFromPrompt } from '../../src/core/compact/threshold.js';
import { updateCompactPressureFromPrompt as mirrorUpdateCompactPressureFromPrompt } from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';
import { withFileLock as mirrorWithFileLock } from '../../template_project/.claude/ukit/runtime/token-utils.mjs';

const DEFAULT_OUTPUT_HISTORY_MAX_ENTRIES = 25;

async function makeTempRoot(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

describe('withFileLock (src/core/fileOps.js)', () => {
  it('mutual exclusion: overlapping critical sections never interleave', async () => {
    const root = await makeTempRoot('ukit-lock-mutex-');
    const stateFile = path.join(root, 'state.json');
    let inside = 0;
    let maxOverlap = 0;

    await Promise.all(
      Array.from({ length: 10 }, () =>
        withFileLock(stateFile, async () => {
          inside += 1;
          maxOverlap = Math.max(maxOverlap, inside);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inside -= 1;
        }),
      ),
    );

    expect(maxOverlap).toBe(1);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('reclaims a stale lock left by a crashed holder', async () => {
    const root = await makeTempRoot('ukit-lock-stale-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;
    await fs.mkdir(lockDir);
    // Backdate the lock directory past the stale threshold.
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(lockDir, stale, stale);

    const result = await withFileLock(stateFile, async () => 'ran', { staleMs: 10_000, maxWaitMs: 1_000 });
    expect(result).toBe('ran');
    await expect(fs.stat(lockDir)).rejects.toThrow(); // reclaimed and released again
    await fs.rm(root, { recursive: true, force: true });
  });

  it('does not reclaim a stale-looking lock while its same-process holder is still active', async () => {
    const root = await makeTempRoot('ukit-lock-live-owner-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;
    let releaseFirst;
    const first = withFileLock(stateFile, async () => new Promise((resolve) => {
      releaseFirst = resolve;
    }), { staleMs: 5, maxWaitMs: 100 });

    // Wait until the first call has acquired and stamped its owner file.
    for (let i = 0; i < 50 && !releaseFirst; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(releaseFirst).toBeTypeOf('function');
    const before = JSON.parse(await fs.readFile(path.join(lockDir, 'owner'), 'utf8'));
    await new Promise((resolve) => setTimeout(resolve, 12)); // past staleMs

    let secondRan = false;
    const secondResult = await withFileLock(stateFile, async () => { secondRan = true; }, { staleMs: 5, maxWaitMs: 15 });
    // Fail-closed: the waiter skips its mutation after the bounded wait, and it
    // must not steal the active lock either way.
    expect(secondRan).toBe(false);
    expect(secondResult).toBeUndefined();
    const after = JSON.parse(await fs.readFile(path.join(lockDir, 'owner'), 'utf8'));
    expect(after.token).toBe(before.token);

    releaseFirst('released');
    await first;
    await expect(fs.stat(lockDir)).rejects.toThrow();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('never lets a stale owner delete a successor lock on release', async () => {
    const root = await makeTempRoot('ukit-lock-successor-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;
    let releaseFirst;
    const first = withFileLock(stateFile, async () => new Promise((resolve) => {
      releaseFirst = resolve;
    }));

    for (let i = 0; i < 50 && !releaseFirst; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(releaseFirst).toBeTypeOf('function');
    // Simulate a crashed-holder reclaim and immediate successor acquisition while the
    // original async holder is paused. Its finally must preserve the successor's lock.
    await fs.rm(lockDir, { recursive: true, force: true });
    await fs.mkdir(lockDir);
    const successor = { pid: process.pid, token: 'successor-token', ts: Date.now() };
    await fs.writeFile(path.join(lockDir, 'owner'), `${JSON.stringify(successor)}\n`);

    releaseFirst('released');
    await first;
    expect(JSON.parse(await fs.readFile(path.join(lockDir, 'owner'), 'utf8'))).toEqual(successor);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('keeps the runtime mirror owner-token protocol compatible with src', async () => {
    const root = await makeTempRoot('ukit-lock-mirror-owner-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;
    let releaseMirror;
    const mirrorHolder = mirrorWithFileLock(stateFile, async () => new Promise((resolve) => {
      releaseMirror = resolve;
    }));

    for (let i = 0; i < 50 && !releaseMirror; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    expect(releaseMirror).toBeTypeOf('function');
    const owner = JSON.parse(await fs.readFile(path.join(lockDir, 'owner'), 'utf8'));
    expect(owner.pid).toBe(process.pid);
    expect(owner.token).toMatch(/^\d+-[a-f0-9]{16}$/);

    releaseMirror('released');
    await mirrorHolder;
    await expect(fs.stat(lockDir)).rejects.toThrow();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('fails closed after maxWaitMs: the callback is skipped and the drop is journaled', async () => {
    const root = await makeTempRoot('ukit-lock-closed-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;
    await fs.mkdir(lockDir); // fresh lock held by "someone else"

    let ran = false;
    const result = await withFileLock(stateFile, async () => { ran = true; return 'unlocked-run'; }, { staleMs: 60_000, maxWaitMs: 20 });
    expect(ran).toBe(false);
    expect(result).toBeUndefined();
    // The drop is journaled so the lost update is explicit, not silent.
    const journal = (await fs.readFile(`${stateFile}.lock-drops.jsonl`, 'utf8'))
      .split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
    expect(journal.length).toBe(1);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('releases the lock when the critical section throws', async () => {
    const root = await makeTempRoot('ukit-lock-throw-');
    const stateFile = path.join(root, 'state.json');
    const lockDir = `${stateFile}.lock`;

    await expect(
      withFileLock(stateFile, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    await expect(fs.stat(lockDir)).rejects.toThrow();
    // A follow-up section must be able to acquire the lock immediately.
    await expect(withFileLock(stateFile, async () => 'recovered')).resolves.toBe('recovered');
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('concurrent state mutations keep every update (src)', () => {
  it('appendOutputHistory: 30 concurrent distinct entries lose none (cap applies, no overwrite)', async () => {
    const root = await makeTempRoot('ukit-out-race-');
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        appendOutputHistory(root, {
          command: `printf command-${i}`,
          summary: `Error: unique failure ${i}`,
          exitCode: 1,
        }),
      ),
    );

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const raw = JSON.parse(
      await fs.readFile(path.join(root, '.ukit/storage/cache/output-history.json'), 'utf8'),
    );
    expect(raw.entries).toHaveLength(DEFAULT_OUTPUT_HISTORY_MAX_ENTRIES); // capped, not collapsed
    const commands = new Set(raw.entries.map((entry) => entry.command));
    expect(commands.size).toBe(DEFAULT_OUTPUT_HISTORY_MAX_ENTRIES); // all distinct — no lost update
    await fs.rm(root, { recursive: true, force: true });
  });

  it('updateCompactPressureFromPrompt: 30 concurrent updates accumulate all sessionTokens', async () => {
    const root = await makeTempRoot('ukit-pressure-race-');
    const config = { compact: { tokenThreshold: 100_000 } };
    const promptText = 'Implement feature in src/api/handler.js and verify tests carefully';
    // Per-call expectation: each prompt carries its own index suffix, so token estimates
    // differ per call — sum them exactly. A lost update lands strictly below this.
    const expectedSessionTokens = Array.from({ length: 30 }, (_, i) =>
      Math.ceil(`${promptText} ${i}`.length / 4),
    ).reduce((sum, tokens) => sum + tokens, 0);

    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) =>
        updateCompactPressureFromPrompt(root, { promptText: `${promptText} ${i}` }, config),
      ),
    );

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const state = JSON.parse(
      await fs.readFile(path.join(root, '.ukit/storage/cache/compact-pressure.json'), 'utf8'),
    );
    expect(state.sessionTokens).toBe(expectedSessionTokens);
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('the shipped runtime mirror is race-safe and interoperates with src', () => {
  it('mirror updateCompactPressureFromPrompt: concurrent updates lose no sessionTokens', async () => {
    const root = await makeTempRoot('ukit-mirror-pressure-');
    const config = { compact: { tokenThreshold: 100_000 } };
    const text = 'mirror pressure payload with enough words';
    const expected = Array.from({ length: 20 }, (_, i) => Math.ceil(`${text} ${i}`.length / 4))
      .reduce((sum, tokens) => sum + tokens, 0);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        mirrorUpdateCompactPressureFromPrompt(root, { promptText: `mirror pressure payload with enough words ${i}` }, config),
      ),
    );

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const state = JSON.parse(
      await fs.readFile(path.join(root, '.ukit/storage/cache/compact-pressure.json'), 'utf8'),
    );
    expect(state.sessionTokens).toBeGreaterThanOrEqual(expected);
    await fs.rm(root, { recursive: true, force: true });
  });

  it('src and mirror mutators serialize against each other on the same lock', async () => {
    const root = await makeTempRoot('ukit-interop-lock-');
    const config = { compact: { tokenThreshold: 100_000 } };
    const text = 'interoperable pressure update from both implementations';
    const expected = Array.from({ length: 20 }, (_, i) => Math.ceil(`${text} ${i}`.length / 4))
      .reduce((sum, tokens) => sum + tokens, 0);

    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) =>
        i % 2 === 0
          ? updateCompactPressureFromPrompt(root, { promptText: `${text} ${i}` }, config)
          : mirrorUpdateCompactPressureFromPrompt(root, { promptText: `${text} ${i}` }, config),
      ),
    );

    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    const state = JSON.parse(
      await fs.readFile(path.join(root, '.ukit/storage/cache/compact-pressure.json'), 'utf8'),
    );
    expect(state.sessionTokens).toBeGreaterThanOrEqual(expected);
    await fs.rm(root, { recursive: true, force: true });
  });
});
