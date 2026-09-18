import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function readJsonIfExists(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

export function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function isDirEmpty(dirPath) {
  try {
    const entries = await fs.readdir(dirPath);
    return entries.length === 0;
  } catch {
    return false;
  }
}

export async function cleanupEmptyParents(targetPath, projectRoot) {
  let currentDir = path.dirname(targetPath);
  const stopDir = path.resolve(projectRoot);

  while (currentDir !== stopDir) {
    const relative = path.relative(stopDir, currentDir);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      break;
    }

    let stat;
    try {
      stat = await fs.lstat(currentDir);
    } catch {
      currentDir = path.dirname(currentDir);
      continue;
    }

    if (!stat.isDirectory() || !(await isDirEmpty(currentDir))) {
      break;
    }

    await fs.rmdir(currentDir);
    currentDir = path.dirname(currentDir);
  }
}

export function resolveProjectRelativePath(projectRoot, relPath) {
  if (typeof relPath !== 'string') {
    return null;
  }

  const trimmed = relPath.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    return null;
  }

  if (path.isAbsolute(trimmed)) {
    return null;
  }

  const absolute = path.resolve(projectRoot, trimmed);
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, absolute);

  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }

  return absolute;
}

export async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

export async function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  await ensureDir(dir);

  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  try {
    if (Buffer.isBuffer(content)) {
      await fs.writeFile(tempPath, content);
    } else {
      await fs.writeFile(tempPath, content, 'utf8');
    }
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {
      // ignore cleanup errors
    }

    if (error?.code === 'EISDIR') {
      throw new Error(
        `Cannot write file ${filePath} because a directory already exists there. Remove or rename the directory and try again.`,
        { cause: error },
      );
    }

    throw error;
  }
}

export async function copyFileSafe(fromPath, toPath) {
  await ensureDir(path.dirname(toPath));
  await fs.copyFile(fromPath, toPath);
}

/**
 * Exclusive-create write ('wx'): succeeds only when `filePath` does not already exist.
 * Used for seed-once (`mergeStrategy: skip`) creates so a file that appears between
 * diff and apply is never overwritten — the caller maps EEXIST to a skipped create.
 * Never used as a temp+rename pair: rename could overwrite a target that just appeared.
 * @param {string} filePath
 * @param {string|Buffer} content - raw bytes; no encoding/normalization is applied
 */
export async function writeFileExclusive(filePath, content) {
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, content, { flag: 'wx' });
}

/**
 * Raw-byte copy into a path that must not already exist (exclusive destination create,
 * `fs.constants.COPYFILE_EXCL`). No decode/re-encode — the destination is byte-identical
 * to the source. Source is opened by path; callers needing no-follow semantics must
 * verify the source type before calling. EEXIST propagates for the caller to handle.
 * @param {string} fromPath
 * @param {string} toPath
 */
export async function copyFileRawExclusive(fromPath, toPath) {
  await ensureDir(path.dirname(toPath));
  await fs.copyFile(fromPath, toPath, fs.constants.COPYFILE_EXCL);
}

export async function writeJson(filePath, data) {
  await writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

const LOCK_STALE_MS = 10_000;
const LOCK_MAX_WAIT_MS = 5_000;

function lockBackoffDelayMs() {
  return 3 + Math.floor(Math.random() * 9);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

// Same-pid holders are parallel async flows whose liveness a pid probe cannot prove.
const inProcessLockHolders = new Map();

/**
 * Serialize read-modify-write mutations of a shared state file — across processes
 * (hook invocations run as separate node processes) and across concurrent async
 * flows in one process (parallel subagents). The lock is a directory created next
 * to the target file: `mkdir` is atomic, so exactly one caller can create it.
 * Ownership is recorded in an `owner` file inside the lock dir: stale reclaim first
 * proves the recorded holder is gone (dead pid, or no in-process holder for our own
 * pid — no owner file keeps legacy mtime-only recovery). Release only removes a dir
 * this acquisition still owns, so a reclaimed-then-reacquired lock is never deleted
 * out from under its successor.
 * Liveness wins over strictness: if the lock cannot be acquired within maxWaitMs
 * the callback runs anyway (the pre-lock behaviour) — these state files are
 * advisory caches, and losing an update beats freezing a hook mid-flight.
 * Protocol-compatible with the runtime token-utils.mjs lock (same `<file>.lock`
 * path and owner-file format), so CLI and hook processes serialize against each other.
 * @param {string} filePath - state file the mutation targets (lock lives beside it)
 * @param {() => Promise<*>} fn - critical section; its result is returned
 * @returns {Promise<*>} whatever fn resolves with
 */
export async function withFileLock(filePath, fn, { staleMs = LOCK_STALE_MS, maxWaitMs = LOCK_MAX_WAIT_MS } = {}) {
  const lockPath = `${filePath}.lock`;
  const startedAt = Date.now();
  const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
  let locked = false;
  let ownerStamped = false;

  while (!locked) {
    try {
      await ensureDir(path.dirname(lockPath));
      await fs.mkdir(lockPath); // atomic acquire — EEXIST means another holder exists
      locked = true;
      inProcessLockHolders.set(lockPath, ownerToken);
      try {
        await fs.writeFile(
          path.join(lockPath, 'owner'),
          `${JSON.stringify({ pid: process.pid, token: ownerToken, ts: Date.now() })}\n`,
          'utf8',
        );
        ownerStamped = true;
      } catch {
        ownerStamped = false; // unverifiable release skips removal; stale reclaim cleans up
      }
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
    }

    // Someone holds the lock. Reclaim it only when the holder is provably gone.
    try {
      const stat = await fs.stat(lockPath);
      if (Date.now() - stat.mtimeMs > staleMs) {
        const owner = await readLockOwner(lockPath);
        const liveInProcess = inProcessLockHolders.has(lockPath);
        const reclaimable = !owner || owner.pid === process.pid
          ? !liveInProcess
          : !isPidAlive(owner.pid);
        if (reclaimable) {
          await fs.rm(lockPath, { recursive: true, force: true });
          continue; // the slot is free now — retry immediately
        }
      }
    } catch (statError) {
      // BUG-C22-17: a persistent stat error (EPERM/ENOTDIR/EIO on a failing
      // mount, or ELOOP/ENOENT on a dangling symlink where mkdir still reports
      // EEXIST) must not busy-spin — a bare `continue` skipped both the
      // maxWait break and the backoff sleep, looping mkdir→stat→throw forever.
      if (Date.now() - startedAt >= maxWaitMs) break; // fail open — run unlocked
      if (statError?.code === 'ENOENT') continue; // lock vanished — retry immediately
      await sleep(lockBackoffDelayMs());
      continue;
    }

    if (Date.now() - startedAt >= maxWaitMs) break; // fail open — run unlocked
    await sleep(lockBackoffDelayMs());
  }

  try {
    return await fn();
  } finally {
    if (locked) {
      try {
        const current = ownerStamped ? await readLockOwner(lockPath) : null;
        if (current && current.token === ownerToken) {
          await fs.rm(lockPath, { recursive: true, force: true });
        }
        if (inProcessLockHolders.get(lockPath) === ownerToken) inProcessLockHolders.delete(lockPath);
      } catch {
        // best-effort release; a stale lock is reclaimed by the next waiter
      }
    }
  }
}

/**
 * Create a directory symlink (macOS/Linux) or junction (Windows).
 * Junctions on Windows don't require elevated privileges.
 * @param {string} target - Absolute path to the link target directory
 * @param {string} linkPath - Absolute path where the link will be created
 */
export async function createDirectoryLink(target, linkPath) {
  await ensureDir(path.dirname(linkPath));

  if (process.platform === 'win32') {
    // Junctions require absolute paths on Windows
    await fs.symlink(path.resolve(target), linkPath, 'junction');
  } else {
    // Relative symlink for portability on macOS/Linux
    const relTarget = path.relative(path.dirname(linkPath), target);
    await fs.symlink(relTarget, linkPath);
  }
}

/**
 * Check if linkPath is a symlink/junction pointing to the expected target.
 * @param {string} linkPath - Path to check
 * @param {string} expectedTarget - Absolute path the link should resolve to
 * @returns {boolean}
 */
export async function isSymlinkTo(linkPath, expectedTarget) {
  try {
    const stat = await fs.lstat(linkPath);
    if (!stat.isSymbolicLink()) return false;

    const actual = await fs.readlink(linkPath);
    const resolved = path.resolve(path.dirname(linkPath), actual);
    return resolved === path.resolve(expectedTarget);
  } catch {
    return false;
  }
}

/**
 * Remove a symlink or junction only — does NOT remove real directories.
 * Safe to call on adapter link paths where a real directory means user content.
 * @param {string} linkPath - Path to remove
 * @returns {boolean} true if a symlink/junction was removed
 */
export async function removeLinkOnly(linkPath) {
  try {
    const stat = await fs.lstat(linkPath);
    if (!stat.isSymbolicLink()) return false;
    await fs.unlink(linkPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove a managed file or symlink only — does NOT remove real directories.
 * Safe for adapter-managed config/readme files where a directory would imply user content.
 * @param {string} targetPath - Path to remove
 * @returns {boolean} true if a file/symlink was removed
 */
export async function removeFileOrLinkOnly(targetPath) {
  try {
    const stat = await fs.lstat(targetPath);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      return false;
    }
    await fs.unlink(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove a symlink, junction, or directory at the given path.
 * @param {string} linkPath - Path to remove
 * @returns {boolean} true if something was removed
 */
export async function removeLinkOrDir(linkPath) {
  try {
    const stat = await fs.lstat(linkPath);
    if (stat.isSymbolicLink()) {
      await fs.unlink(linkPath);
    } else if (stat.isDirectory()) {
      await fs.rm(linkPath, { recursive: true, force: true });
    } else {
      await fs.unlink(linkPath);
    }
    return true;
  } catch {
    return false;
  }
}
