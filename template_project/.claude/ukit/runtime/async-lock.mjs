#!/usr/bin/env node
// TASK-028: the one async lock utility for hook processes. Every hook lock used to
// carry its own inline mkdir/owner/backoff copy (auto-allow-bash, verification-guard,
// token-utils withFileLock, src/core/fileOps) with slightly divergent policies; this
// module is now the single implementation for all of them — the two withFileLock
// twins (token-utils.mjs and src/core/fileOps.js) delegate here, so the lock
// protocol, pstart/recycled-pid validation, and claim+quarantine reclaim exist
// exactly once and cannot drift between copies. For hook-side callers:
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
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

// Tolerance for comparing a stamped process start time against `ps`-reported start:
// etimes has 1s granularity and the stamp is taken a few ms after the real start.
const PID_START_TOLERANCE_MS = 3_000;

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

// Transient kernel-level fs failures worth a bounded retry (C44): observed on
// external APFS volumes under metadata churn — `open()`/`mkdir()`/`rename()`
// can return EAGAIN once and succeed on immediate retry. EEXIST is deliberately
// absent: it is the lock-contend signal, not a flake.
export const TRANSIENT_FS_CODES = new Set(['EAGAIN', 'EBUSY', 'EMFILE', 'ENFILE', 'ESTALE']);

// Windows: while a released lock directory is still pending deletion (another process's rm has not
// finished), mkdir of the same path fails with EPERM (sometimes EACCES) instead of EEXIST. That is the
// same "someone holds / is releasing the lock" signal, so it waits like EEXIST instead of throwing
// (observed on windows-latest CI: cacheUtilsConcurrency / stateFileLocks lost updates via EPERM mkdir).
// Elsewhere EPERM/EACCES is a real permission error and still throws.
export function isLockContention(error, platform = process.platform) {
  if (error?.code === 'EEXIST') return true;
  return platform === 'win32' && (error?.code === 'EPERM' || error?.code === 'EACCES');
}

/**
 * Retry an fs operation that can surface a transient kernel error
 * (TRANSIENT_FS_CODES) with jittered exponential backoff. Non-transient codes
 * throw immediately — EEXIST contention and EISDIR mapping are unaffected.
 * The LAST error rethrows on retry exhaustion, deadline, or abort: a retry
 * never extends the caller past `deadlineMs` and never swallows the failure.
 * @param {() => Promise<*>} op
 * @param {{
 *   retries?: number,
 *   baseDelayMs?: number,
 *   maxDelayMs?: number,
 *   deadlineMs?: number,
 *   signal?: AbortSignal,
 *   now?: () => number,
 *   sleep?: (ms: number, signal?: AbortSignal) => Promise<boolean>,
 * }} [options] `now` (monotonic ms) and `sleep` (resolves true when it elapsed fully)
 *   are injectable so deadline semantics can be tested without wall-clock timing.
 * @returns {Promise<*>} op's resolved value
 */
export async function withTransientFsRetry(op, {
  retries = 3,
  baseDelayMs = 15,
  maxDelayMs = 150,
  deadlineMs = Infinity,
  signal,
  now = () => performance.now(),
  sleep = sleepWithAbort,
} = {}) {
  const startedAt = now();
  const maxAttempts = Number.isFinite(retries) && retries >= 0 ? Math.floor(retries) + 1 : 1;
  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      throw lastError ?? signal.reason ?? new Error('withTransientFsRetry aborted');
    }
    try {
      return await op();
    } catch (error) {
      lastError = error;
      if (!TRANSIENT_FS_CODES.has(error?.code) || attempt + 1 >= maxAttempts) throw error;
      const remaining = deadlineMs - (now() - startedAt);
      if (remaining <= 0) throw error;
      const backoff = Math.min(baseDelayMs * (2 ** attempt), maxDelayMs);
      const wanted = backoff * (0.5 + Math.random());
      const waitMs = Math.min(wanted, remaining);
      // A sleep clamped to `remaining` consumes the whole deadline BY CONSTRUCTION. Re-reading a
      // clock afterwards is wrong: timers (libuv, ms-truncated) and the clock can disagree by a
      // millisecond, so a fired 5 ms timer can read as 4 ms elapsed and grant one extra attempt
      // past the deadline (observed: setTimeout(5) woke with Date.now() +4 ms in ~0.4% of runs).
      const exhaustsDeadline = wanted >= remaining;
      const sleptFully = await sleep(Math.max(0, waitMs), signal);
      if (!sleptFully || exhaustsDeadline || now() - startedAt >= deadlineMs) throw error;
    }
  }
  throw lastError;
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

// Wall-clock ms when `pid` started, or null when it cannot be determined. `lstart`
// is POSIX-portable across macOS and Linux ps (BSD ps has no `etimes`); the ctime
// shape is parsed manually so no Date.parse implementation quirk can misread it.
// A failed probe is treated as "unknown", never as "dead".
const LSTART_MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const LSTART_RE = /^[A-Za-z]{3}\s+([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})$/;
function processStartMs(pid) {
  try {
    const result = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      encoding: 'utf8',
      timeout: 2_000,
    });
    if (result.status !== 0) return null;
    const match = String(result.stdout || '').replace(/\s+/g, ' ').trim().match(LSTART_RE);
    if (!match) return null;
    const month = LSTART_MONTHS[match[1]];
    if (month === undefined) return null;
    const ms = new Date(
      Number(match[6]), month, Number(match[2]),
      Number(match[3]), Number(match[4]), Number(match[5]),
    ).getTime();
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

// Linux only: `<boot id>:<start ticks>`, which no clock change can move (ps derives lstart from the
// wall clock there, so after a clock step every live holder looked like a recycled pid). Else null.
export function procStart(pid, root = process.platform === 'linux' ? '/proc' : null) {
  if (!root) return null;
  try {
    const stat = readFileSync(`${root}/${pid}/stat`, 'utf8');
    const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    return /^\d+$/.test(ticks ?? '') ? `${readFileSync(`${root}/sys/kernel/random/boot_id`, 'utf8').trim()}:${ticks}` : null;
  } catch {
    return null;
  }
}
const PROC_START = procStart('self');

// This process's own start time, stamped into every owner/reclaim record so a later
// observer can tell a recycled pid (same number, different process) from the real
// holder. `process.kill(pid, 0)` alone cannot: a reused pid probes alive forever and
// used to pin every stale lock unreclaimable (RC-4 PID-reuse residual).
const PROCESS_START_MS = Date.now() - Math.floor(process.uptime() * 1000);

// Provably-gone check for a recorded owner/claim { pid, token, pstart? }:
//  - dead pid probe → gone;
//  - live pid + stamped `proc` (Linux): exact comparison, independent of the clock;
//  - live pid + stamped pstart that does not match the running process's start → the
//    pid was recycled after the holder died → gone;
//  - live pid with no stamp (legacy record) or an undeterminable start → alive
//    (conservative: a live holder's lock is never stolen).
export function recordedProcessGone(owner, startOf = procStart) {
  if (!owner) return true;
  if (!isPidAlive(owner.pid)) return true;
  const live = owner.proc ? startOf(owner.pid) : null;
  if (live) return live !== owner.proc;
  const stamped = Number(owner.pstart);
  if (!Number.isFinite(stamped) || stamped <= 0) return false;
  const actual = processStartMs(owner.pid);
  if (actual === null) return false;
  return Math.abs(actual - stamped) > PID_START_TOLERANCE_MS;
}

async function readLockOwner(lockPath, retry = withTransientFsRetry) {
  try {
    const raw = JSON.parse(await retry(() => fs.readFile(path.join(lockPath, 'owner'), 'utf8')));
    const pid = Number(raw?.pid);
    const pstart = Number(raw?.pstart);
    return Number.isInteger(pid) && pid > 0
      ? {
        pid,
        token: typeof raw?.token === 'string' ? raw.token : null,
        pstart: Number.isFinite(pstart) && pstart > 0 ? pstart : null,
        proc: typeof raw?.proc === 'string' ? raw.proc : null,
      }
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

async function readReclaimOwner(lockPath, retry = withTransientFsRetry) {
  try {
    const raw = JSON.parse(await retry(() => fs.readFile(path.join(lockPath, RECLAIM_FILE), 'utf8')));
    const pid = Number(raw?.pid);
    const pstart = Number(raw?.pstart);
    return Number.isInteger(pid) && pid > 0
      ? {
        pid,
        token: typeof raw?.token === 'string' ? raw.token : null,
        pstart: Number.isFinite(pstart) && pstart > 0 ? pstart : null,
        proc: typeof raw?.proc === 'string' ? raw.proc : null,
      }
      : null;
  } catch {
    return null;
  }
}


// Stale observers must claim the existing lock before removing it. The claim lives
// inside the old generation, so a second observer cannot remove that generation while
// the first observer is between its owner check and rm(). This closes the TOCTOU race
// where a delayed stale observer deleted a freshly acquired successor lock.
async function claimReclaim(lockPath, ownerToken, staleMs, retry = withTransientFsRetry) {
  const reclaimPath = path.join(lockPath, RECLAIM_FILE);
  try {
    const handle = await retry(() => fs.open(reclaimPath, 'wx'));
    try {
      await retry(() => handle.writeFile(
        `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now(), pstart: PROCESS_START_MS, ...(PROC_START ? { proc: PROC_START } : {}) })}\n`,
        'utf8',
      ));
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if (error?.code !== 'EEXIST') return false;

    // A killed reclaimer can leave its claim behind. Only clear an old claim whose
    // recorded process is gone; a live claim remains the exclusive reclaim authority.
    try {
      const stat = await retry(() => fs.stat(reclaimPath));
      if (Date.now() - stat.mtimeMs > staleMs) {
        const claim = await readReclaimOwner(lockPath, retry);
        if (!claim || recordedProcessGone(claim)) {
          await retry(() => fs.rm(reclaimPath, { force: true }));
        }
      }
    } catch {
      // The lock or claim vanished; the caller's normal retry handles it.
    }
    return false;
  }
}

async function releaseReclaimClaim(lockPath, ownerToken, retry = withTransientFsRetry) {
  try {
    const claim = await readReclaimOwner(lockPath, retry);
    if (claim?.token === ownerToken) {
      await retry(() => fs.rm(path.join(lockPath, RECLAIM_FILE), { force: true }));
    }
  } catch {
    // best-effort claim release; the stale-claim path handles an interrupted cleanup
  }
}

async function quarantineReclaim(lockPath, owner, ownerToken, retry = withTransientFsRetry) {
  const quarantinePath = `${lockPath}.reclaim-${ownerToken}`;
  try {
    // The claim serializes stale observers. Re-read before the atomic rename so an
    // observer never detaches a generation different from the one it validated.
    const current = await readLockOwner(lockPath, retry);
    if (!sameLockOwner(current, owner)) {
      await releaseReclaimClaim(lockPath, ownerToken, retry);
      return false;
    }
    // Rename is atomic within the lock's parent directory: the old generation is
    // detached as one filesystem operation, so a successor created at lockPath can
    // never be reached by cleanup of this quarantined generation.
    await retry(() => fs.rename(lockPath, quarantinePath));
    await retry(() => fs.rm(quarantinePath, { recursive: true, force: true }));
    return true;
  } catch {
    // Never recursively remove lockPath here. If rename lost a race or failed, the
    // original path belongs to whoever currently holds it; a later poll can retry.
    try {
      await retry(() => fs.rm(quarantinePath, { recursive: true, force: true }));
    } catch {
      // best-effort cleanup of only this acquisition's quarantine path
    }
    return false;
  }
}

// C79-21: a process dying between quarantineReclaim's rename and rm strands a
// `<lock>.reclaim-<token>` sibling dir forever — the quarantine path carries no
// staleness record of its own, so nothing reclaims it later. Every acquire
// therefore sweeps THIS lock's orphaned quarantine dirs: one bounded readdir on
// the lock's parent dir removes `<basename>.reclaim-*` dirs older than staleMs.
// Fresh dirs are left alone — a live reaper may be between rename and rm on them.
// Best-effort: every failure is swallowed; the next acquire retries the sweep.
async function sweepStaleReclaims(lockPath, staleMs) {
  const parentDir = path.dirname(lockPath);
  const prefix = `${path.basename(lockPath)}.reclaim-`;
  let entries;
  try {
    entries = await fs.readdir(parentDir, { withFileTypes: true });
  } catch {
    return; // missing or unreadable parent — nothing to sweep
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.startsWith(prefix)) continue;
    const orphanPath = path.join(parentDir, entry.name);
    try {
      const stat = await fs.stat(orphanPath);
      if (Date.now() - stat.mtimeMs <= staleMs) continue;
      await fs.rm(orphanPath, { recursive: true, force: true });
    } catch {
      // entry raced away or is unreapable — leave it for the next acquire
    }
  }
}


// In-process holder registry: same-pid holders are parallel async flows whose liveness
// a pid probe cannot prove, so the module tracks them itself (same as withFileLock).
const inProcessLockHolders = new Map();

// --- TASK-004: dropped-update journal -------------------------------------------
// Fail-closed means a skipped mutation is LOST — the journal makes that loss
// explicit and auditable instead of a silent unlocked write. One JSONL record per
// drop, appended under a journal-local async lock (the main lock is unavailable —
// that is why this path runs). Bounded: a full journal applies backpressure and
// rejects the record rather than rewriting history, same as the ledger journal.
// Shared by both withFileLock twins (token-utils.mjs and src/core/fileOps.js) so
// the drop contract can never diverge between the protocol copies.
const LOCK_DROP_JOURNAL_MAX_RECORDS = 128;
const LOCK_DROP_JOURNAL_BUDGET_MS = 400;

export function lockDropJournalPath(filePath) {
  return `${filePath}.lock-drops.jsonl`;
}

export async function journalDroppedLockMutation(filePath, { reason, waitedMs }) {
  const journalPath = lockDropJournalPath(filePath);
  const record = {
    v: 1,
    ts: Date.now(),
    pid: process.pid,
    file: path.basename(filePath),
    reason,
    waitedMs: Math.max(0, Math.round(waitedMs)),
  };
  try {
    const outcome = await withAsyncLock(
      journalPath,
      { deadlineMs: LOCK_DROP_JOURNAL_BUDGET_MS },
      async () => {
        let existing = null;
        try {
          existing = await fs.readFile(journalPath, 'utf8');
        } catch (error) {
          if (error?.code !== 'ENOENT') return false;
        }
        const lines = existing === null
          ? []
          : existing.split('\n').filter((line) => line.trim());
        if (lines.length >= LOCK_DROP_JOURNAL_MAX_RECORDS) return false;
        await fs.appendFile(journalPath, `${JSON.stringify(record)}\n`, 'utf8');
        return true;
      },
    );
    return outcome?.ok === true && outcome.value === true;
  } catch {
    return false; // journaling is best-effort; never resurrect the mutation over it
  }
}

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
  // C44: every lock-protocol fs op retries transient kernel errors (EAGAIN et
  // al.) inside the caller's remaining acquisition budget — a kernel flake must
  // never escape as an untyped throw while budget remains, and a retry must
  // never extend the wait past it.
  const retry = (op) => withTransientFsRetry(op, {
    deadlineMs: Math.max(0, budget - (Date.now() - startedAt)),
    signal,
  });
  // Post-acquisition ops (release, claim cleanup) run after the budget is spent;
  // they get the fixed cleanup reserve instead of the acquisition slice.
  const releaseRetry = (op) => withTransientFsRetry(op, { deadlineMs: LOCK_RESERVE_MS });

  let parentFailed = false;
  // win32 EPERM/EACCES on the acquire is read as contention; if it is still the last acquire error when the budget
  // runs out, the busy outcome names it (cause) so a real permission problem is not hidden as plain contention.
  let permCause = null;
  while (true) {
    // Abort wins over every other condition, checked once per iteration: an abort
    // landing mid-sweep/mid-op must still surface the typed aborted outcome — the
    // ops below can throw the raw signal.reason (withTransientFsRetry rethrows
    // AbortError when the signal fires during a transient retry), and a non-EEXIST
    // throw would otherwise escape as an unhandled rejection instead of the
    // contract's { ok: false, reason: 'aborted' } envelope.
    if (signal?.aborted) {
      return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
    }
    // Reap stale `*.reclaim-*` quarantine dirs stranded by dead reapers. Cheap:
    // one readdir per attempt, all failures swallowed (C79-21).
    await sweepStaleReclaims(lockPath, stale);
    try {
      // The lock parent must exist before the atomic acquire — a first-ever run in a
      // fresh project would otherwise fail mkdir with ENOENT.
      parentFailed = true;
      await retry(() => fs.mkdir(path.dirname(lockPath), { recursive: true }));
      parentFailed = false;
      await retry(() => fs.mkdir(lockPath)); // atomic acquire — EEXIST means another holder exists
      inProcessLockHolders.set(lockPath, ownerToken);
      try {
        await retry(() => fs.writeFile(
          path.join(lockPath, 'owner'),
          `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now(), pstart: PROCESS_START_MS, ...(PROC_START ? { proc: PROC_START } : {}) })}\n`,
          'utf8',
        ));
      } catch (stampError) {
        // Fail closed: an unstamped lock is not ours to enter. Running the callback
        // anyway would leave an ownerless directory, and every other process reads a
        // missing owner as reclaimable once `staleMs` passes — deleting a LIVE holder's
        // lock mid-critical-section and letting two mutations interleave. Undo the
        // acquire and report the typed busy outcome callers already handle.
        try {
          const current = await readLockOwner(lockPath, retry);
          // Never remove a directory some other holder has since stamped (only
          // possible if this one was reclaimed in the window above).
          if (!current || current.token === ownerToken) {
            await retry(() => fs.rm(lockPath, { recursive: true, force: true }));
          }
        } catch {
          // best-effort undo; a leftover dir is unheld and reclaimed by the next waiter
        }
        if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
        // `unstamped` tells a caller this is failing storage, not another holder: the mkdir succeeded.
        // `cause` (disk full, permissions) lets a caller name the real error.
        return { ok: false, reason: 'busy', waitedMs: Date.now() - startedAt, unstamped: stampError?.code || 'write-failed', ...(stampError?.code ? { cause: stampError.code } : {}) };
      }
      owned = true;
      break;
    } catch (error) {
      // An abort surfacing as the raw AbortError out of a transient retry is the
      // typed aborted outcome, never an untyped throw.
      if (signal?.aborted) {
        return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
      }
      // EEXIST from the PARENT mkdir means a regular file squats on the directory path —
      // a broken store, not a lock holder. Waiting out the budget for it would burn the
      // whole acquisition slice and then report 'busy'; surface the real error instead.
      if (parentFailed || !isLockContention(error)) throw error;
      permCause = error?.code === 'EEXIST' ? null : error.code;
    }

    // Someone holds the lock. Reclaim it only after the stale threshold AND only when
    // the holder is provably gone — stealing a live holder reintroduces the exact
    // interleaved-write race this lock exists to prevent.
    //
    // RC-4: the effective stale threshold for a budgeted waiter is
    // min(staleMs, its remaining budget) — a waiter that cannot outlast the full
    // LOCK_STALE_MS still reclaims a genuinely orphaned lock instead of freezing the
    // liveness breakers behind it. A zero/negative remaining budget keeps the full
    // threshold (a no-wait caller never steals). A lock whose recorded owner is a
    // LIVE process is never reclaimed early; "provably gone" includes a recycled pid
    // (stamped pstart no longer matches the running process).
    let reclaimed = false;
    try {
      const stat = await retry(() => fs.stat(lockPath));
      const ageMs = Date.now() - stat.mtimeMs;
      const remainingMs = budget - (Date.now() - startedAt);
      const effectiveStaleMs = remainingMs > 0 ? Math.min(stale, remainingMs) : stale;
      if (ageMs > effectiveStaleMs) {
        const owner = await readLockOwner(lockPath, retry);
        const liveInProcess = inProcessLockHolders.has(lockPath);
        // An ownerless lock may be a holder mid-stamp — only the FULL stale
        // threshold proves abandonment there. A stamped owner provably gone
        // (dead pid, recycled pid, or a same-pid record with no live in-process
        // holder) is reclaimable at the budgeted threshold.
        const reclaimable = !owner
          ? (!liveInProcess && ageMs > stale)
          : owner.pid === process.pid
            ? !liveInProcess
            : recordedProcessGone(owner);
        if (reclaimable && await claimReclaim(lockPath, ownerToken, stale, retry)) {
          // Detach and clean only the generation that was validated. The atomic rename
          // makes this safe even when another process acquires lockPath immediately
          // after the stale generation is removed.
          reclaimed = await quarantineReclaim(lockPath, owner, ownerToken, retry);
        }
      }
    } catch {
      reclaimed = false; // lock vanished between mkdir and stat — plain retry handles it
    }
    if (reclaimed) continue;

    // Abort after the wait phase still returns the typed aborted outcome — the
    // budget check must not claim 'busy' for a caller that was actually cancelled.
    if (signal?.aborted) {
      return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
    }

    const waitedMs = Date.now() - startedAt;
    if (waitedMs >= budget) {
      // Fail closed: the caller's policy decides what a busy lock means. The callback
      // is NOT invoked unlocked.
      return permCause ? { ok: false, reason: 'busy', waitedMs, cause: permCause } : { ok: false, reason: 'busy', waitedMs };
    }

    // Jittered async backoff, clamped so a sleep never overshoots the budget.
    const remaining = budget - (Date.now() - startedAt);
    const sleptFully = await sleepWithAbort(Math.min(lockBackoffDelayMs(), Math.max(1, remaining)), signal);
    if (!sleptFully) {
      return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
    }
  }

  // Abort between acquire and the critical section releases the owned lock through
  // the normal finally path and reports 'aborted' instead of running fn after the
  // caller was cancelled.
  try {
    if (signal?.aborted) {
      return { ok: false, reason: 'aborted', waitedMs: Date.now() - startedAt };
    }
    return { ok: true, value: await fn() };
  } finally {
    // `owned` is only true when the mkdir AND the owner stamp both succeeded, so a
    // failed stamp never reaches the critical section and never needs releasing here.
    if (owned) {
      try {
        // Remove the lock only if THIS acquisition still owns it: after a stale
        // reclaim another holder may already own the dir, and deleting it would
        // unlock their critical section for a third waiter.
        const current = await readLockOwner(lockPath, releaseRetry);
        if (current && current.token === ownerToken) {
          await releaseRetry(() => fs.rm(lockPath, { recursive: true, force: true }));
        }
      } catch {
        // best-effort release; a leaked dir is reclaimed by the next waiter
      }
      if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
    }
  }
}
