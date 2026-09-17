#!/usr/bin/env node
// TASK-028: the one async lock utility for hook processes. Every hook lock used to
// carry its own inline mkdir/owner/backoff copy (auto-allow-bash, verification-guard,
// token-utils withFileLock, src/core/fileOps) with slightly divergent policies; this
// module is the shared protocol-compatible implementation for hook-side callers:
//
// - Acquisition is an atomic `mkdir` of `<target>.lock`; the owner is stamped into
//   `owner` (pid + random token + ts) so stale reclaim can be validated instead of
//   guessed. Same lock path and owner format as token-utils withFileLock, so hook
//   processes and runtime/CLI processes serialize against each other.
// - Reclaim happens only after the stale threshold AND only when the recorded holder
//   is provably gone (dead pid; a same-pid dir must also have no live in-process
//   holder). A stale-LOOKING lock owned by a live process is never stolen.
// - Waiting polls with a jittered ASYNC backoff — never a blocking shared-memory
//   wait, so the unref'd hook self-deadline timer keeps firing while a contended
//   lock is being polled.
// - The acquisition budget is `deadlineMs`: callers derive it from the remaining
//   hook deadline minus a cleanup reserve with lockBudgetMs (capped at a short
//   slice), so a contended lock can never hold a hook near its own deadline.
// - Timeout/abort NEVER run the callback: the outcome is a typed envelope
//   `{ ok: false, reason: 'busy' | 'aborted' }` and the caller picks its policy.
//   Sensitive mutations (permission settings) stay fail-closed on lock failure;
//   never write state "just unlocked" because a budget expired.
// - An acquisition only counts once the owner stamp is durably on disk. A failed
//   stamp undoes the mkdir and fails closed (no callback) instead of running under an
//   ownerless lock: a contender reads a missing owner as reclaimable after `staleMs`,
//   so an unstamped live holder could have its lock deleted mid-critical-section.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

// Protocol-compatible with token-utils withFileLock.
export const LOCK_STALE_MS = 10_000;
// Reserve of the hook deadline kept free for release/cleanup I/O after the wait.
export const LOCK_RESERVE_MS = 500;
// Short configured acquisition slice: a contended lock gives up here, far inside a
// typical hook deadline, instead of riding the deadline out.
export const LOCK_MAX_SLICE_MS = 1_200;

const BACKOFF_MIN_MS = 3;
const BACKOFF_SPREAD_MS = 9;

/**
 * Derive the lock acquisition budget from a hook's wall-clock deadline: the time
 * remaining before that deadline, minus a reserve for release/cleanup, capped at the
 * short configured slice (maxWaitMs). Always >= 0 — a budget smaller than the reserve
 * budgets zero (single attempt, no waiting).
 * @param {{ hookDeadlineMs?: number, startedAt?: number, reserveMs?: number, maxWaitMs?: number }} options
 * @returns {number} budget in milliseconds
 */
export function lockBudgetMs({
  hookDeadlineMs,
  startedAt = Date.now(),
  reserveMs = LOCK_RESERVE_MS,
  maxWaitMs = LOCK_MAX_SLICE_MS,
} = {}) {
  const slice = Number.isFinite(maxWaitMs) && maxWaitMs >= 0 ? maxWaitMs : LOCK_MAX_SLICE_MS;
  if (!Number.isFinite(hookDeadlineMs) || hookDeadlineMs < 0) {
    return slice;
  }
  const elapsed = Math.max(0, Date.now() - startedAt);
  const reserve = Number.isFinite(reserveMs) && reserveMs >= 0 ? reserveMs : LOCK_RESERVE_MS;
  const remaining = Math.max(0, hookDeadlineMs - elapsed - reserve);
  return Math.min(remaining, slice);
}

function lockBackoffDelayMs() {
  return BACKOFF_MIN_MS + Math.floor(Math.random() * BACKOFF_SPREAD_MS);
}

// Resolves true when the sleep elapsed fully, false when the signal aborted first —
// an abort cancels the pending timer immediately instead of waiting out the slice.
function sleepWithAbort(ms, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    let timer = null;
    const onAbort = () => {
      if (timer) clearTimeout(timer);
      resolve(false);
    };
    timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function isPidAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to another user — still alive.
    return error?.code === 'EPERM';
  }
}

async function readLockOwner(lockPath) {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(lockPath, 'owner'), 'utf8'));
    const pid = Number(raw?.pid);
    return Number.isInteger(pid) && pid > 0
      ? { pid, token: typeof raw?.token === 'string' ? raw.token : null }
      : null;
  } catch {
    return null;
  }
}

const RECLAIM_FILE = 'reclaim';

function sameLockOwner(left, right) {
  if (!left || !right) return left === right;
  return left.pid === right.pid && left.token === right.token;
}

async function readReclaimOwner(lockPath) {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(lockPath, RECLAIM_FILE), 'utf8'));
    const pid = Number(raw?.pid);
    return Number.isInteger(pid) && pid > 0
      ? { pid, token: typeof raw?.token === 'string' ? raw.token : null }
      : null;
  } catch {
    return null;
  }
}

// Stale observers must claim the existing lock before removing it. The claim lives
// inside the old generation, so a second observer cannot remove that generation while
// the first observer is between its owner check and rm(). This closes the TOCTOU race
// where a delayed stale observer deleted a freshly acquired successor lock.
async function claimReclaim(lockPath, ownerToken, staleMs) {
  const reclaimPath = path.join(lockPath, RECLAIM_FILE);
  try {
    const handle = await fs.open(reclaimPath, 'wx');
    try {
      await handle.writeFile(
        `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now() })}\n`,
        'utf8',
      );
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if (error?.code !== 'EEXIST') return false;

    // A killed reclaimer can leave its claim behind. Only clear an old claim whose
    // recorded process is gone; a live claim remains the exclusive reclaim authority.
    try {
      const stat = await fs.stat(reclaimPath);
      if (Date.now() - stat.mtimeMs > staleMs) {
        const claim = await readReclaimOwner(lockPath);
        if (!claim || !isPidAlive(claim.pid)) {
          await fs.rm(reclaimPath, { force: true });
        }
      }
    } catch {
      // The lock or claim vanished; the caller's normal retry handles it.
    }
    return false;
  }
}

async function releaseReclaimClaim(lockPath, ownerToken) {
  try {
    const claim = await readReclaimOwner(lockPath);
    if (claim?.token === ownerToken) {
      await fs.rm(path.join(lockPath, RECLAIM_FILE), { force: true });
    }
  } catch {
    // best-effort claim release; the stale-claim path handles an interrupted cleanup
  }
}

async function quarantineReclaim(lockPath, owner, ownerToken) {
  const quarantinePath = `${lockPath}.reclaim-${ownerToken}`;
  try {
    // The claim serializes stale observers. Re-read before the atomic rename so an
    // observer never detaches a generation different from the one it validated.
    const current = await readLockOwner(lockPath);
    if (!sameLockOwner(current, owner)) {
      await releaseReclaimClaim(lockPath, ownerToken);
      return false;
    }
    // Rename is atomic within the lock's parent directory: the old generation is
    // detached as one filesystem operation, so a successor created at lockPath can
    // never be reached by cleanup of this quarantined generation.
    await fs.rename(lockPath, quarantinePath);
    await fs.rm(quarantinePath, { recursive: true, force: true });
    return true;
  } catch {
    // Never recursively remove lockPath here. If rename lost a race or failed, the
    // original path belongs to whoever currently holds it; a later poll can retry.
    try {
      await fs.rm(quarantinePath, { recursive: true, force: true });
    } catch {
      // best-effort cleanup of only this acquisition's quarantine path
    }
    return false;
  }
}

// In-process holder registry: same-pid holders are parallel async flows whose liveness
// a pid probe cannot prove, so the module tracks them itself (same as withFileLock).
const inProcessLockHolders = new Map();

/**
 * Serialize a mutation of a shared state file across hook processes and concurrent
 * async flows. Protocol-compatible with token-utils withFileLock (`<file>.lock`
 * directory + `owner` file). Unlike withFileLock this NEVER runs the callback
 * unlocked: an expired budget or an aborted signal resolves with a typed outcome and
 * the caller decides the fail-safe policy.
 * @param {string} filePath - state file the mutation targets (lock lives beside it)
 * @param {{
 *   signal?: AbortSignal,
 *   deadlineMs?: number,
 *   staleMs?: number,
 * }} [options]
 * @param {() => Promise<*>} fn - critical section
 * @returns {Promise<{ ok: true, value: * } | { ok: false, reason: 'busy' | 'aborted', waitedMs: number }>}
 *   fn result wrapped on success, or a typed busy/abort outcome (fn never ran)
 */
export async function withAsyncLock(filePath, { signal, deadlineMs = LOCK_MAX_SLICE_MS, staleMs = LOCK_STALE_MS } = {}, fn) {
  if (typeof fn !== 'function') {
    throw new TypeError('withAsyncLock(filePath, options, fn) requires a callback');
  }
  if (signal?.aborted) {
    return { ok: false, reason: 'aborted', waitedMs: 0 };
  }

  const lockPath = `${filePath}.lock`;
  const budget = Number.isFinite(deadlineMs) && deadlineMs >= 0 ? deadlineMs : LOCK_MAX_SLICE_MS;
  const stale = Number.isFinite(staleMs) && staleMs >= 0 ? staleMs : LOCK_STALE_MS;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  // True only when THIS acquisition holds a lock it can prove it owns: the atomic
  // mkdir succeeded AND the owner stamp is on disk. Release is verified against it.
  let owned = false;

  while (true) {
    try {
      // The lock parent must exist before the atomic acquire — a first-ever run in a
      // fresh project would otherwise fail mkdir with ENOENT.
      await fs.mkdir(path.dirname(lockPath), { recursive: true });
      await fs.mkdir(lockPath); // atomic acquire — EEXIST means another holder exists
      inProcessLockHolders.set(lockPath, ownerToken);
      try {
        await fs.writeFile(
          path.join(lockPath, 'owner'),
          `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now() })}\n`,
          'utf8',
        );
      } catch {
        // Fail closed: an unstamped lock is not ours to enter. Running the callback
        // anyway would leave an ownerless directory, and every other process reads a
        // missing owner as reclaimable once `staleMs` passes — deleting a LIVE holder's
        // lock mid-critical-section and letting two mutations interleave. Undo the
        // acquire and report the typed busy outcome callers already handle.
        try {
          const current = await readLockOwner(lockPath);
          // Never remove a directory some other holder has since stamped (only
          // possible if this one was reclaimed in the window above).
          if (!current || current.token === ownerToken) {
            await fs.rm(lockPath, { recursive: true, force: true });
          }
        } catch {
          // best-effort undo; a leftover dir is unheld and reclaimed by the next waiter
        }
        if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
        return { ok: false, reason: 'busy', waitedMs: Date.now() - startedAt };
      }
      owned = true;
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }

    // Someone holds the lock. Reclaim it only after the stale threshold AND only when
    // the holder is provably gone — stealing a live holder reintroduces the exact
    // interleaved-write race this lock exists to prevent.
    let reclaimed = false;
    try {
      const stat = await fs.stat(lockPath);
      if (Date.now() - stat.mtimeMs > stale) {
        const owner = await readLockOwner(lockPath);
        const liveInProcess = inProcessLockHolders.has(lockPath);
        const reclaimable = !owner || owner.pid === process.pid
          ? !liveInProcess
          : !isPidAlive(owner.pid);
        if (reclaimable && await claimReclaim(lockPath, ownerToken, stale)) {
          // Detach and clean only the generation that was validated. The atomic rename
          // makes this safe even when another process acquires lockPath immediately
          // after the stale generation is removed.
          reclaimed = await quarantineReclaim(lockPath, owner, ownerToken);
        }
      }
    } catch {
      reclaimed = false; // lock vanished between mkdir and stat — plain retry handles it
    }
    if (reclaimed) continue;

    const waitedMs = Date.now() - startedAt;
    if (waitedMs >= budget) {
      // Fail closed: the caller's policy decides what a busy lock means. The callback
      // is NOT invoked unlocked.
      return { ok: false, reason: 'busy', waitedMs };
    }

    // Jittered async backoff, clamped so a sleep never overshoots the budget.
    const remaining = budget - (Date.now() - startedAt);
    const sleptFully = await sleepWithAbort(Math.min(lockBackoffDelayMs(), Math.max(1, remaining)), signal);
    if (!sleptFully) {
      return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
    }
  }

  try {
    return { ok: true, value: await fn() };
  } finally {
    // `owned` is only true when the mkdir AND the owner stamp both succeeded, so a
    // failed stamp never reaches the critical section and never needs releasing here.
    if (owned) {
      try {
        // Remove the lock only if THIS acquisition still owns it: after a stale
        // reclaim another holder may already own the dir, and deleting it would
        // unlock their critical section for a third waiter.
        const current = await readLockOwner(lockPath);
        if (current && current.token === ownerToken) {
          await fs.rm(lockPath, { recursive: true, force: true });
        }
      } catch {
        // best-effort release; a leaked dir is reclaimed by the next waiter
      }
      if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
    }
  }
}
