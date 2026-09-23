import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { withFileLock, writeJson } from '../../template_project/.claude/ukit/runtime/token-utils.mjs';

// TASK-004 — F-5/F-5b: withFileLock policy unification.
// The old implementation failed OPEN: after maxWaitMs it ran the read-modify-write
// unlocked (lost updates vs async-lock writers), and its stale reclaim was a bare
// stat→rm that could delete a successor's live lock. The unified policy is
// fail-closed + journaled: a timed-out acquisition skips the mutation and records
// the drop in `<file>.lock-drops.jsonl`; stale reclaim claims the generation and
// re-validates ownership before detaching it.

let tmpDir;
let liveProcess = null;

const DROPS_SUFFIX = '.lock-drops.jsonl';

async function readDropJournal(filePath) {
  try {
    const raw = await fs.readFile(`${filePath}${DROPS_SUFFIX}`, 'utf8');
    return raw.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

async function createLock(targetPath, owner, { ageMs = 0 } = {}) {
  const lockPath = `${targetPath}.lock`;
  await fs.mkdir(path.dirname(lockPath), { recursive: true });
  await fs.mkdir(lockPath, { recursive: true });
  if (owner) {
    await fs.writeFile(path.join(lockPath, 'owner'), JSON.stringify(owner), 'utf8');
  }
  if (ageMs > 0) {
    const stale = new Date(Date.now() - ageMs);
    await fs.utimes(lockPath, stale, stale);
  }
  return lockPath;
}

// A genuinely live foreign process (the lock validator must see its pid as alive).
function startLiveForeignProcess() {
  liveProcess = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
    stdio: 'ignore',
  });
  return liveProcess.pid;
}

function deadPid() {
  const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
  return exited.pid;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-withfilelock-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (liveProcess) {
    liveProcess.kill();
    liveProcess = null;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('withFileLock fail-closed policy (TASK-004)', () => {
  it('acquires an uncontended lock, runs the mutation, and releases the lock dir', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    const result = await withFileLock(filePath, async () => {
      await writeJson(filePath, { value: 1 });
      return 'committed';
    });

    expect(result).toBe('committed');
    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({ value: 1 });
    // Lock dir released; no drop journaled for a clean acquisition.
    await expect(fs.stat(`${filePath}.lock`)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readDropJournal(filePath)).toEqual([]);
  });

  it('lock timeout skips the mutation and journals the drop — never writes unlocked', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    await writeJson(filePath, { value: 'original' });
    // A live foreign holder keeps the lock for the whole wait.
    await createLock(filePath, { pid: startLiveForeignProcess(), token: 'foreign', ts: Date.now() });

    let ran = false;
    const result = await withFileLock(filePath, async () => {
      ran = true;
      await writeJson(filePath, { value: 'unlocked-write' });
    }, { maxWaitMs: 250 });

    expect(ran).toBe(false); // fail-closed: fn must NOT run unlocked
    expect(result).toBeUndefined();
    // The state file is untouched — no silent unlocked write.
    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({ value: 'original' });
    // The drop is journaled so the lost update is explicit, not silent.
    const journal = await readDropJournal(filePath);
    expect(journal.length).toBe(1);
    expect(journal[0]).toMatchObject({ pid: process.pid });
    expect(typeof journal[0].ts).toBe('number');
  });

  it('reclaims a stale lock whose recorded owner is dead, then runs the mutation', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    await createLock(filePath, { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 60_000 }, { ageMs: 60_000 });

    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 2_000, staleMs: 1_000 });
    expect(ran).toBe(true);
    await expect(fs.stat(`${filePath}.lock`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('never reclaims a stale-looking lock whose recorded owner is still alive', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    // Old mtime but a live foreign owner: the holder is slow, not dead.
    await createLock(filePath, { pid: startLiveForeignProcess(), token: 'live-owner', ts: Date.now() - 60_000 }, { ageMs: 60_000 });

    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 250, staleMs: 1_000 });
    expect(ran).toBe(false);
    // The live holder's lock dir survives the waiter's stale check.
    const owner = JSON.parse(await fs.readFile(path.join(`${filePath}.lock`, 'owner'), 'utf8'));
    expect(owner.token).toBe('live-owner');
  });

  it('a live reclaim claim serializes stale observers — the claimed generation is not removed', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    const lockPath = await createLock(
      filePath,
      { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 60_000 },
      { ageMs: 60_000 },
    );
    // Another observer already claimed this generation for reclaim: its claim is
    // fresh and its pid is alive, so this waiter must NOT rm the lock dir out from
    // under the in-flight claim→quarantine sequence.
    await fs.writeFile(
      path.join(lockPath, 'reclaim'),
      JSON.stringify({ pid: startLiveForeignProcess(), token: 'live-reclaimer', ts: Date.now() }),
      'utf8',
    );

    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 250, staleMs: 1_000 });
    expect(ran).toBe(false);
    // The claimed generation still exists — the waiter deferred to the live claim.
    const owner = JSON.parse(await fs.readFile(path.join(lockPath, 'owner'), 'utf8'));
    expect(owner.token).toBe('dead-owner');
  });

  it('concurrent writers never interleave: a timed-out writer skips instead of writing unlocked', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    await writeJson(filePath, { entries: [] });
    let active = 0;
    let overlap = false;

    const writer = (name, holdMs) => withFileLock(filePath, async () => {
      active += 1;
      if (active > 1) overlap = true;
      try {
        const current = JSON.parse(await fs.readFile(filePath, 'utf8'));
        await sleep(holdMs); // widen the RMW window — unlocked writers would interleave here
        current.entries.push(name);
        await writeJson(filePath, current);
      } finally {
        active -= 1;
      }
    }, { maxWaitMs: 120 });

    // The slow writer holds the lock past the fast writers' budget: under the old
    // fail-open policy they ran their RMW unlocked and overwrote each other.
    const slow = writer('slow', 400);
    await sleep(30); // let the slow writer acquire first
    const fast = await Promise.all([writer('fast-1', 0), writer('fast-2', 0)]);
    await slow;

    expect(overlap).toBe(false);
    expect(fast).toEqual([undefined, undefined]);
    const committed = JSON.parse(await fs.readFile(filePath, 'utf8'));
    expect(committed.entries).toEqual(['slow']);
    expect((await readDropJournal(filePath)).length).toBe(2);
  });

  it('reclaims a stale lock whose recorded pid was RECYCLED (pstart mismatch)', async () => {
    // Regression for the fix-round-1 finding: a stale lock whose recorded pid was
    // reused by an unrelated live process probed "alive" forever under bare
    // isPidAlive → never reclaimed → under fail-closed every mutation dropped and
    // every call burned the full maxWaitMs. The stamped pstart no longer matches
    // the running process's start, so recordedProcessGone proves it gone.
    const filePath = path.join(tmpDir, 'state.json');
    await createLock(filePath, {
      pid: startLiveForeignProcess(), // pid probes ALIVE — but it is not the holder
      token: 'recycled-owner',
      ts: Date.now() - 60_000,
      pstart: Date.now() - 3_600_000, // stamped an hour ago; the live pid started now
    }, { ageMs: 60_000 });

    let ran = false;
    const started = Date.now();
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 2_000, staleMs: 1_000 });
    expect(ran).toBe(true);
    // Reclaimed promptly — not after the full wait budget.
    expect(Date.now() - started).toBeLessThan(1_500);
    await expect(fs.stat(`${filePath}.lock`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('clears a stale reclaim claim whose recorded pid was RECYCLED', async () => {
    // Same blindness on the claim path: a killed reclaimer's claim whose pid was
    // recycled stayed the "exclusive reclaim authority" forever, wedging reclaim.
    const filePath = path.join(tmpDir, 'state.json');
    const lockPath = await createLock(
      filePath,
      { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 60_000 },
      { ageMs: 60_000 },
    );
    const claimPath = path.join(lockPath, 'reclaim');
    await fs.writeFile(claimPath, JSON.stringify({
      pid: startLiveForeignProcess(), // alive pid, but not the dead reclaimer
      token: 'dead-reclaimer',
      ts: Date.now() - 60_000,
      pstart: Date.now() - 3_600_000,
    }), 'utf8');
    const stale = new Date(Date.now() - 60_000);
    await fs.utimes(claimPath, stale, stale);

    let ran = false;
    await withFileLock(filePath, async () => { ran = true; }, { maxWaitMs: 2_000, staleMs: 1_000 });
    expect(ran).toBe(true);
    await expect(fs.stat(lockPath)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('writeJson EXDEV fallback (TASK-004)', () => {
  it('falls back to copy+unlink when rename crosses mount boundaries', async () => {
    const filePath = path.join(tmpDir, 'state.json');
    const exdev = Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' });
    const renameSpy = vi.spyOn(fs, 'rename').mockRejectedValueOnce(exdev);

    await writeJson(filePath, { value: 42 });

    expect(renameSpy).toHaveBeenCalled();
    expect(JSON.parse(await fs.readFile(filePath, 'utf8'))).toEqual({ value: 42 });
    // The tmp file is cleaned up after the copy fallback.
    const leftovers = (await fs.readdir(tmpDir)).filter((name) => name.includes('.tmp-'));
    expect(leftovers).toEqual([]);
  });
});
