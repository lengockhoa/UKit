import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// TASK-028: one async lock utility for hook processes. mkdir acquire, owner file,
// validated stale reclaim, jittered async backoff. Its acquisition budget must fit
// inside the hook deadline (minus a cleanup reserve) and must never block the event
// loop (no Atomics.wait), and a budget timeout must return a typed busy outcome —
// never run the mutation unlocked.

const PROJECT_ROOT = path.resolve(process.cwd());
const ASYNC_LOCK_MODULE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'async-lock.mjs',
);

let tmpDir;
let liveProcess = null;

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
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

function loadLockModule() {
  return import(pathToFileURL(ASYNC_LOCK_MODULE).href);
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

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-async-lock-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  if (liveProcess) {
    liveProcess.kill();
    liveProcess = null;
  }
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('async-lock withAsyncLock (TASK-028)', () => {
  // Regression (TASK-015 lineage, utility-level contract): a lock held by a live
  // foreign owner for 5s under an 8s hook budget must end acquisition at the short
  // configured slice — not at the deadline, not at the 5s hold — and the event loop
  // must stay live the whole time so the hook self-deadline timer can still fire.
  // The budget is derived exactly the way the hooks derive it (lockBudgetMs).
  it('gives up on a live-owner lock at the short slice under an 8s budget and keeps timers live', async () => {
    const { withAsyncLock, lockBudgetMs } = await loadLockModule();
    const target = path.join(tmpDir, 'state.json');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(target, { pid, token: 'foreign-live-owner', ts: Date.now() });
    let mutationRan = false;
    let timerFired = false;
    const timer = setTimeout(() => {
      timerFired = true;
    }, 50);

    const startedAt = Date.now();
    const outcome = await withAsyncLock(
      target,
      { deadlineMs: lockBudgetMs({ hookDeadlineMs: 8000, startedAt }) },
      async () => {
        mutationRan = true;
        return 'unlocked-run';
      },
    );
    const elapsedMs = Date.now() - startedAt;
    clearTimeout(timer);

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    expect(mutationRan).toBe(false);
    expect(elapsedMs).toBeLessThan(3000);
    expect(timerFired).toBe(true);

    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('foreign-live-owner');
  }, 15_000);

  it('runs the callback once and removes the lock directory when uncontended', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'happy.json');
    let calls = 0;

    const outcome = await withAsyncLock(target, { deadlineMs: 1000 }, async () => {
      calls += 1;
      return 'result';
    });

    expect(outcome).toEqual({ ok: true, value: 'result' });
    expect(calls).toBe(1);
    await expect(fs.access(`${target}.lock`)).rejects.toThrow();
  });

  it('reclaims a stale lock after the threshold only when the recorded owner is provably dead', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'stale.json');
    const lockPath = await createLock(
      target,
      { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 60_000 },
      { ageMs: 60_000 },
    );

    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 5000, staleMs: 10_000 },
      async () => 'reclaimed',
    );

    expect(outcome).toEqual({ ok: true, value: 'reclaimed' });
    // Released cleanly after the critical section.
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it('does not reclaim before the stale threshold even when the recorded owner is dead', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'fresh-dead.json');
    const lockPath = await createLock(
      target,
      { pid: deadPid(), token: 'dead-but-fresh', ts: Date.now() },
    );
    let mutationRan = false;

    const outcome = await withAsyncLock(target, { deadlineMs: 0 }, async () => {
      mutationRan = true;
    });

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    expect(mutationRan).toBe(false);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('dead-but-fresh');
  });

  it('does not reclaim a stale-threshold lock whose owner process is still alive', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'stale-live.json');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(
      target,
      { pid, token: 'alive-owner', ts: Date.now() - 60_000 },
      { ageMs: 60_000 },
    );
    let mutationRan = false;

    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 200, staleMs: 10_000 },
      async () => {
        mutationRan = true;
      },
    );

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    expect(mutationRan).toBe(false);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('alive-owner');
  });

  it('aborts immediately while sleeping in backoff and leaks no lock ownership', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'abort.json');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(target, { pid, token: 'foreign-owner', ts: Date.now() });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    let mutationRan = false;

    const startedAt = Date.now();
    const outcome = await withAsyncLock(
      target,
      { signal: controller.signal, deadlineMs: 30_000 },
      async () => {
        mutationRan = true;
      },
    );
    const elapsedMs = Date.now() - startedAt;

    expect(outcome).toMatchObject({ ok: false, reason: 'aborted' });
    expect(mutationRan).toBe(false);
    expect(elapsedMs).toBeLessThan(2000);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('foreign-owner');
  }, 15_000);

  it('returns an aborted outcome without touching the filesystem when the signal is already aborted', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'pre-aborted.json');
    const controller = new AbortController();
    controller.abort();
    let mutationRan = false;

    const outcome = await withAsyncLock(
      target,
      { signal: controller.signal, deadlineMs: 100 },
      async () => {
        mutationRan = true;
      },
    );

    expect(outcome).toMatchObject({ ok: false, reason: 'aborted' });
    expect(mutationRan).toBe(false);
    await expect(fs.access(`${target}.lock`)).rejects.toThrow();
  });

  it('releases its stamped lock when aborted immediately before the callback', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'abort-after-stamp.json');
    const lockPath = `${target}.lock`;
    const controller = new AbortController();
    const realWriteFile = fs.writeFile;
    const writeSpy = vi.spyOn(fs, 'writeFile').mockImplementation(async (filePath, ...args) => {
      const result = await realWriteFile(filePath, ...args);
      if (String(filePath) === path.join(lockPath, 'owner')) controller.abort();
      return result;
    });
    let mutationRan = false;
    let outcome;
    try {
      outcome = await withAsyncLock(target, { signal: controller.signal, deadlineMs: 1000 }, async () => {
        mutationRan = true;
      });
    } finally {
      writeSpy.mockRestore();
    }

    expect(outcome).toMatchObject({ ok: false, reason: 'aborted' });
    expect(mutationRan).toBe(false);
    await expect(fs.access(lockPath)).rejects.toThrow();
    const next = await withAsyncLock(target, { deadlineMs: 0 }, async () => 'next-owner');
    expect(next).toEqual({ ok: true, value: 'next-owner' });
  });

  it('serializes 16 contenders so exactly one owner holds the lock at a time', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'contended.json');
    const lockPath = `${target}.lock`;
    const active = new Set();
    let maxConcurrent = 0;
    const ownerTokens = [];

    const contenders = Array.from({ length: 16 }, (_, index) =>
      withAsyncLock(target, { deadlineMs: 8000 }, async () => {
        active.add(index);
        maxConcurrent = Math.max(maxConcurrent, active.size);
        const owner = await readJson(path.join(lockPath, 'owner'));
        expect(owner.pid).toBe(process.pid);
        ownerTokens.push(owner.token);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active.delete(index);
        return index;
      }),
    );

    const outcomes = await Promise.all(contenders);

    expect(outcomes.every((outcome) => outcome.ok)).toBe(true);
    expect(maxConcurrent).toBe(1);
    expect(new Set(ownerTokens).size).toBe(16);
    await expect(fs.access(lockPath)).rejects.toThrow();
  }, 20_000);
});

describe('async-lock owner-stamp failure (TASK-028 review round 1)', () => {
  // Regression: if the atomic mkdir acquire succeeds but writing the `owner` stamp
  // fails, the old utility still invoked the callback under an UNSTAMPED lock and
  // left the directory behind. After staleMs any contender reads a missing owner as
  // "reclaimable" and removes the live holder's lock, so two critical sections run
  // concurrently. The critical section must never start unless this acquisition
  // actually stamped its owner.
  it('fails closed and removes the acquired lock when the owner stamp cannot be written', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'unstamped.json');
    const lockPath = `${target}.lock`;
    const originalWriteFile = fs.writeFile;
    let mutationRan = false;

    fs.writeFile = async (filePath, ...rest) => {
      if (String(filePath).endsWith(`${path.sep}owner`)) {
        throw Object.assign(new Error('EACCES: owner stamp write denied'), { code: 'EACCES' });
      }
      return originalWriteFile.call(fs, filePath, ...rest);
    };

    let outcome;
    try {
      outcome = await withAsyncLock(target, { deadlineMs: 1000 }, async () => {
        mutationRan = true;
        return 'unstamped-run';
      });
    } finally {
      fs.writeFile = originalWriteFile;
    }

    // Fail closed: no callback, typed outcome the callers already handle.
    expect(mutationRan).toBe(false);
    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    // The directory must not survive as an ownerless lock: another contender would
    // treat the missing owner as reclaimable and delete a live holder's lock.
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it('leaves no ownerless lock behind for a cross-process contender to reclaim', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'cross-process-unstamped.json');
    const lockPath = `${target}.lock`;
    // A foreign process that cannot stamp its owner must not enter its critical
    // section: under the old code it did, leaving an ownerless directory that any
    // other process reads as reclaimable once staleMs passes — while the holder is
    // still inside its critical section.
    const childSource = `
      import fs from 'node:fs/promises';
      import path from 'node:path';
      import { pathToFileURL } from 'node:url';
      const originalWriteFile = fs.writeFile;
      fs.writeFile = async (filePath, ...rest) => {
        if (String(filePath).endsWith(path.sep + 'owner')) {
          throw Object.assign(new Error('EACCES: owner stamp write denied'), { code: 'EACCES' });
        }
        return originalWriteFile.call(fs, filePath, ...rest);
      };
      const { withAsyncLock } = await import(pathToFileURL(${JSON.stringify(ASYNC_LOCK_MODULE)}).href);
      const outcome = await withAsyncLock(${JSON.stringify(target)}, { deadlineMs: 1000 }, async () => 'entered');
      process.stdout.write(JSON.stringify({ outcome }));
    `;
    const child = spawn(process.execPath, ['--input-type=module', '-e', childSource], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    const exitCode = await new Promise((resolve) => child.on('close', resolve));

    expect(exitCode).toBe(0);
    const report = JSON.parse(stdout);
    expect(report.outcome).toMatchObject({ ok: false, reason: 'busy' });
    await expect(fs.access(lockPath)).rejects.toThrow();

    // And the path is immediately usable by the next contender.
    const next = await withAsyncLock(target, { deadlineMs: 2000 }, async () => 'next-owner');
    expect(next).toEqual({ ok: true, value: 'next-owner' });
  }, 15_000);
});

describe('async-lock acquisition budget (TASK-028)', () => {
  it('derives the budget from the remaining hook deadline minus a cleanup reserve, capped at a short slice', async () => {
    const { lockBudgetMs, LOCK_MAX_SLICE_MS, LOCK_RESERVE_MS } = await loadLockModule();

    // Pin the clock: `startedAt = Date.now() - N` and lockBudgetMs's own Date.now() are two reads; a millisecond tick between
    // them (CPU contention) made the exact-equality assertions off by one without any product defect.
    const frozen = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(frozen);
    try {
    expect(LOCK_MAX_SLICE_MS).toBeLessThan(5000);
    expect(lockBudgetMs({ hookDeadlineMs: 8000, startedAt: Date.now() })).toBe(LOCK_MAX_SLICE_MS);
    // 2s already elapsed: still capped at the short slice.
    expect(lockBudgetMs({ hookDeadlineMs: 8000, startedAt: Date.now() - 2000 })).toBe(LOCK_MAX_SLICE_MS);
    // An explicit larger slice: remaining deadline minus reserve (5500) wins over the
    // default slice...
    expect(lockBudgetMs({ hookDeadlineMs: 8000, startedAt: Date.now() - 2000, maxWaitMs: 7000 })).toBe(
      8000 - 2000 - LOCK_RESERVE_MS,
    );
    // ...but an explicit slice can only lower the budget, never stretch past itself.
    expect(lockBudgetMs({ hookDeadlineMs: 8000, startedAt: Date.now() - 2000, maxWaitMs: 5000 })).toBe(5000);
    // A nearly exhausted deadline shrinks the budget accordingly.
    expect(lockBudgetMs({ hookDeadlineMs: 600, startedAt: Date.now() })).toBe(600 - LOCK_RESERVE_MS);
    // A deadline smaller than the reserve budgets zero — cleanup always fits.
    expect(lockBudgetMs({ hookDeadlineMs: 300, startedAt: Date.now() })).toBe(0);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('never uses Atomics.wait in the hook lock utility', async () => {
    const source = await fs.readFile(ASYNC_LOCK_MODULE, 'utf8');
    expect(source).not.toMatch(/Atomics\.wait/);
  });
});

describe('async-lock budgeted stale reclaim + PID reuse (TASK-003 / RC-4)', () => {
  // RC-4: LOCK_STALE_MS (10s) exceeds every caller budget (slice 1.2s, stop lane 600ms),
  // so a leaked lock used to freeze every liveness breaker for ~10s. A budgeted waiter
  // must be able to reclaim a lock whose recorded owner is PROVABLY GONE once the lock
  // is older than min(staleMs, its remaining budget) — never a live owner's lock.
  it('reclaims a dead-owner lock older than the caller budget inside that budget', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'budgeted-stale.json');
    const lockPath = await createLock(
      target,
      { pid: deadPid(), token: 'dead-owner', ts: Date.now() - 2_000 },
      { ageMs: 2_000 }, // older than the 300ms budget, far younger than LOCK_STALE_MS
    );

    const startedAt = Date.now();
    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 300, staleMs: 10_000 },
      async () => 'reclaimed',
    );
    const elapsedMs = Date.now() - startedAt;

    expect(outcome).toEqual({ ok: true, value: 'reclaimed' });
    expect(elapsedMs).toBeLessThan(5_000);
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it('still never reclaims a lock whose recorded owner is a live process', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'budgeted-live.json');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(
      target,
      { pid, token: 'live-owner', ts: Date.now() - 2_000 },
      { ageMs: 2_000 },
    );
    let mutationRan = false;

    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 300, staleMs: 10_000 },
      async () => {
        mutationRan = true;
      },
    );

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    expect(mutationRan).toBe(false);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('live-owner');
  });

  // PID-reuse residual: a recycled pid probes "alive" forever, so the stale lock it
  // inherited was permanently unreclaimable. The owner stamp now carries the holder's
  // process start time — a live pid whose start time does not match the stamp is a
  // recycled pid, and the lock is orphaned, not held.
  it('reclaims a stale lock whose recorded pid was recycled (pstart mismatch)', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'pid-reuse.json');
    const pid = startLiveForeignProcess();
    const lockPath = await createLock(
      target,
      {
        pid,
        token: 'dead-original-owner',
        ts: Date.now() - 60_000,
        // The original holder started an hour ago; the process now owning this pid
        // started seconds ago — same pid, different process.
        pstart: Date.now() - 3_600_000,
      },
      { ageMs: 60_000 },
    );

    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 2_000, staleMs: 10_000 },
      async () => 'reclaimed',
    );

    expect(outcome).toEqual({ ok: true, value: 'reclaimed' });
    await expect(fs.access(lockPath)).rejects.toThrow();
  });

  it('keeps a stale lock whose live owner stamped a matching pstart', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'pstart-match.json');
    const pid = startLiveForeignProcess();
    // The stamp's pstart is "now" — the same process that owns the pid. Even past the
    // stale threshold a provably-live owner is never stolen.
    const lockPath = await createLock(
      target,
      { pid, token: 'live-stamped-owner', ts: Date.now() - 60_000, pstart: Date.now() },
      { ageMs: 60_000 },
    );
    let mutationRan = false;

    const outcome = await withAsyncLock(
      target,
      { deadlineMs: 300, staleMs: 10_000 },
      async () => {
        mutationRan = true;
      },
    );

    expect(outcome).toMatchObject({ ok: false, reason: 'busy' });
    expect(mutationRan).toBe(false);
    const owner = await readJson(path.join(lockPath, 'owner'));
    expect(owner.token).toBe('live-stamped-owner');
  });
});

describe('async-lock owner identity on Linux', () => {
  it('a clock change moves pstart but not the /proc start, so the live owner stays the owner', async () => {
    const { recordedProcessGone } = await loadLockModule();
    const pid = startLiveForeignProcess();
    const owner = { pid, token: 't', pstart: Date.now() - 3_600_000, proc: 'boot:777' };
    expect(recordedProcessGone(owner, () => 'boot:777')).toBe(false);
    expect(recordedProcessGone(owner, () => 'boot:778')).toBe(true); // the pid belongs to another process now
    if (process.platform !== 'win32') expect(recordedProcessGone(owner, () => null)).toBe(true); // nothing to compare: pstart decides as before
  });

  it('reads boot id and start ticks, also behind a process name with a bracket; null without /proc', async () => {
    const { procStart } = await loadLockModule();
    await fs.mkdir(path.join(tmpDir, 'proc/42'), { recursive: true }); await fs.mkdir(path.join(tmpDir, 'proc/sys/kernel/random'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'proc/sys/kernel/random/boot_id'), 'b00t\n');
    await fs.writeFile(path.join(tmpDir, 'proc/42/stat'), `42 (a) b) S ${Array.from({ length: 18 }, (_, i) => i).join(' ')} 777 0\n`);
    expect(procStart(42, path.join(tmpDir, 'proc'))).toBe('b00t:777');
    expect(procStart(43, path.join(tmpDir, 'proc'))).toBeNull();
    expect(procStart(process.pid) !== null).toBe(process.platform === 'linux');
  });
});

describe('async-lock transient fs retry (TASK-001)', () => {
  // C44: a transient EAGAIN on the lock-dir mkdir (observed on the external
  // APFS volume under metadata churn) must be retried inside the acquisition
  // budget instead of escaping as an untyped throw.
  it('retries EAGAIN on the lockPath mkdir and still acquires the lock', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'transient.json');
    const lockPath = `${target}.lock`;

    const realMkdir = fs.mkdir;
    let failuresLeft = 1;
    vi.spyOn(fs, 'mkdir').mockImplementation(async (targetPath, options) => {
      if (String(targetPath) === lockPath && !options?.recursive && failuresLeft > 0) {
        failuresLeft -= 1;
        const error = new Error('EAGAIN: simulated transient fs error');
        error.code = 'EAGAIN';
        throw error;
      }
      return realMkdir(targetPath, options);
    });

    let mutationRan = false;
    const outcome = await withAsyncLock(target, { deadlineMs: 1000 }, async () => {
      mutationRan = true;
      return 'acquired';
    });

    expect(outcome).toEqual({ ok: true, value: 'acquired' });
    expect(mutationRan).toBe(true);
    await expect(fs.access(lockPath)).rejects.toThrow();
  });
});

describe('async-lock orphaned reclaim sweep (TASK-015)', () => {
  // C79-21: a process dying between quarantineReclaim's rename and rm strands a
  // `<lock>.reclaim-<token>` sibling dir forever (leaked dirs were observed in a
  // live repo). Every acquire lazily sweeps this lock's stale orphans so the
  // quarantine dirs are transient again.
  it('acquires cleanly when the parent directory has no reclaim orphans of its own', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'clean.json');
    // A stale orphan of a DIFFERENT lock is outside this sweep's bound — the
    // sweep must stay scoped to `<thisLock>.reclaim-*`.
    const foreignOrphan = path.join(tmpDir, 'other.lock.reclaim-deadbeef');
    await fs.mkdir(foreignOrphan);
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(foreignOrphan, old, old);

    const outcome = await withAsyncLock(target, { deadlineMs: 1000, staleMs: 10_000 }, async () => 'ran');

    expect(outcome).toEqual({ ok: true, value: 'ran' });
    expect((await fs.stat(foreignOrphan)).isDirectory()).toBe(true);
  });

  it('reaps a stale <lock>.reclaim-* orphan left by a dead reaper', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'state.json');
    const orphan = `${target}.lock.reclaim-deadbeef`;
    await fs.mkdir(orphan);
    await fs.writeFile(path.join(orphan, 'owner'), '{"pid":1,"token":"dead"}');
    const old = new Date(Date.now() - 60_000);
    await fs.utimes(orphan, old, old);

    const outcome = await withAsyncLock(target, { deadlineMs: 1000, staleMs: 10_000 }, async () => 'ran');

    expect(outcome).toEqual({ ok: true, value: 'ran' });
    await expect(fs.access(orphan)).rejects.toThrow();
  });

  it('leaves a reclaim dir newer than staleMs untouched — it may belong to a live reaper', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'state.json');
    // Fresh mtime: a reaper in another process may be between rename and rm on
    // this exact dir. Sweeping it would delete a lock generation mid-cleanup.
    const orphan = `${target}.lock.reclaim-livereper`;
    await fs.mkdir(orphan);

    const outcome = await withAsyncLock(target, { deadlineMs: 1000, staleMs: 10_000 }, async () => 'ran');

    expect(outcome).toEqual({ ok: true, value: 'ran' });
    expect((await fs.stat(orphan)).isDirectory()).toBe(true);
  });

  it('swallows a sweep failure so lock acquisition is unaffected', async () => {
    const { withAsyncLock } = await loadLockModule();
    const target = path.join(tmpDir, 'state.json');

    const realReaddir = fs.readdir;
    vi.spyOn(fs, 'readdir').mockImplementation(async (dir, options) => {
      if (String(dir) === path.dirname(`${target}.lock`)) {
        throw Object.assign(new Error('EACCES: parent unreadable'), { code: 'EACCES' });
      }
      return realReaddir(dir, options);
    });

    const outcome = await withAsyncLock(target, { deadlineMs: 1000 }, async () => 'ran');
    expect(outcome).toEqual({ ok: true, value: 'ran' });
  });
});
