import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

// The shipped runtime carries the single lock implementation; src and the
// installed package always ship template_project/ together (package.json files list),
// so the protocol twin delegates instead of keeping a driftable copy.
import { journalDroppedLockMutation, withAsyncLock, withTransientFsRetry } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

export async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

// Host JSON (settings.json and friends) edited on Windows may start with a BOM; it is still readable.
export function parseHostJson(text) {
  return JSON.parse(String(text).replace(/^\uFEFF/, ''));
}

// The JSON text of a value, written the way the file it replaces was: its BOM and its CRLF line ends (LF for a new file).
export const hostJsonText = (original, value) => {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  return (original?.startsWith('\uFEFF') ? '\uFEFF' : '') + (original?.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text);
};

export async function readJsonIfExists(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return parseHostJson(raw);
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
    if (!relative || (relative === '..' || relative.startsWith(`..${path.sep}`)) || path.isAbsolute(relative)) {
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

    try {
      await fs.rmdir(currentDir);
    } catch {
      // Raced: the dir filled up or vanished between readdir and rmdir
      // (concurrent install/uninstall). Either way the walk stops here —
      // a non-empty or missing parent can never be pruned.
      break;
    }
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

  if (!relative || (relative === '..' || relative.startsWith(`..${path.sep}`)) || path.isAbsolute(relative)) {
    return null;
  }

  return absolute;
}

/**
 * resolveProjectPathReal(projectRoot, relPath) → resolved absolute path or null.
 *
 * Same lexical gate as resolveProjectRelativePath, then a post-resolution
 * containment check: realpath BOTH the project root and the candidate so a
 * project-local symlink — or a path resolving through a symlinked directory —
 * that points outside the root is refused. The lexical check alone lets
 * fs.readFile silently follow the link (C92-F-03 follow-up / dirty-set guard).
 *
 * A candidate whose leaf does not exist is still resolved: realpath walks to
 * the nearest existing ancestor and the unresolved tail is re-attached
 * lexically (ENOENT/ENOTDIR only — a missing leaf under a symlinked parent is
 * still caught). Any other resolution failure (ELOOP, EACCES, …) is a refusal,
 * never a pass. Returns the RESOLVED path so callers read exactly what was
 * containment-checked.
 */
export async function resolveProjectPathReal(projectRoot, relPath) {
  const absolute = resolveProjectRelativePath(projectRoot, relPath);
  if (!absolute) return null;

  let realRoot;
  try {
    realRoot = await fs.realpath(path.resolve(projectRoot));
  } catch {
    return null; // cannot pin the root — nothing is provably inside it
  }

  let real;
  try {
    real = await fs.realpath(absolute);
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') {
      return null;
    }
    const parts = [];
    let cursor = absolute;
    let resolvedAncestor = null;
    while (true) {
      const parent = path.dirname(cursor);
      parts.unshift(path.basename(cursor));
      if (parent === cursor) return null; // walked past the fs root — refuse
      cursor = parent;
      try {
        resolvedAncestor = await fs.realpath(cursor);
        break;
      } catch (inner) {
        if (inner?.code !== 'ENOENT' && inner?.code !== 'ENOTDIR') {
          return null;
        }
      }
    }
    real = path.join(resolvedAncestor, ...parts);
  }

  const relative = path.relative(realRoot, real);
  if (!relative || (relative === '..' || relative.startsWith(`..${path.sep}`)) || path.isAbsolute(relative)) {
    return null;
  }
  return real;
}

/**
 * True when any ANCESTOR directory of absolutePath (below projectRoot) is a symlink,
 * or the path is outside the root. The leaf itself may be a link. Callers use it to
 * refuse destructive operations that would follow a symlinked parent out of the project.
 */
export async function hasSymlinkedParent(projectRoot, absolutePath) {
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, path.resolve(absolutePath));
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return true;
  const segments = relative.split(path.sep);
  segments.pop();
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      if ((await fs.lstat(current)).isSymbolicLink()) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

export async function writeFileAtomic(filePath, content, { fsync = false, mode = null } = {}) {
  const dir = path.dirname(filePath);
  await ensureDir(dir);

  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;

  // rename() replaces the inode, so a tighter mode on the existing file (e.g. 0600 on a
  // settings.json holding tokens) would silently widen to the umask default. Carry it over.
  let existingMode = null;
  try {
    const st = await fs.stat(filePath);
    if (st.isFile()) existingMode = st.mode & 0o777;
  } catch { /* new file */ }

  try {
    // C44: temp write, rename, and the EXDEV copy+rm fallback each retry
    // transient kernel errors (EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE) — the same
    // transient-open EAGAIN observed on external APFS volumes under metadata
    // churn. Non-transient codes (EXDEV, EISDIR) throw immediately, unchanged.
    if (Buffer.isBuffer(content)) {
      await withTransientFsRetry(() => fs.writeFile(tempPath, content, mode === null ? undefined : { mode }));
    } else {
      await withTransientFsRetry(() => fs.writeFile(tempPath, content, { encoding: 'utf8', ...(mode === null ? {} : { mode }) }));
    }
    const keep = mode ?? existingMode;
    if (keep !== null) {
      await fs.chmod(tempPath, keep).catch(() => {});
    }
    if (fsync) {
      // Best-effort durability: flush the tmp file to stable storage before
      // the rename publishes it. Filesystems without fsync support report
      // ENOTSUP/EINVAL/EBADF — those are ignored so writes still land.
      let handle;
      try {
        handle = await fs.open(tempPath, 'r');
        await handle.sync();
      } catch (syncError) {
        if (!['ENOTSUP', 'EINVAL', 'EBADF'].includes(syncError?.code)) throw syncError;
      } finally {
        if (handle) await handle.close().catch(() => {});
      }
    }
    // Test-only crash-injection hook (TASK-002): UKIT_TEST_CRASH_AT=
    // 'pre-rename' kills the process after the tmp write but before the
    // rename publishes it — proving a mid-write crash is all-or-nothing.
    if (process.env.UKIT_TEST_CRASH_AT === 'pre-rename') process.exit(1);
    try {
      await withTransientFsRetry(() => fs.rename(tempPath, filePath));
    } catch (renameError) {
      // EXDEV: the tmp file and the destination sit on different mounts (union
      // mounts, per-dir bind mounts, tmpfs overlays), so rename cannot link
      // them. The payload is already fully written — copy it UP to a sibling
      // temp on the destination's mount and publish with a second, same-layer
      // rename. A direct copy onto the live target is the last resort only:
      // it is non-atomic, and a crash mid-copy truncates the live file.
      if (renameError?.code !== 'EXDEV') throw renameError;
      const exdevPath = `${filePath}.exdev-${Date.now()}-${Math.random().toString(16).slice(2)}`;
      try {
        await withTransientFsRetry(() => fs.copyFile(tempPath, exdevPath));
        try {
          await withTransientFsRetry(() => fs.rename(exdevPath, filePath));
        } catch (secondRenameError) {
          // Union/bind mount where even same-dir rename is refused: the direct
          // copy below is non-atomic, but the update must not be silently lost.
          if (secondRenameError?.code !== 'EXDEV') throw secondRenameError;
          await withTransientFsRetry(() => fs.copyFile(tempPath, filePath));
        }
      } finally {
        await withTransientFsRetry(() => fs.rm(exdevPath, { force: true })).catch(() => {});
      }
      await withTransientFsRetry(() => fs.rm(tempPath, { force: true }));
    }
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
  try {
    await fs.writeFile(filePath, content, { flag: 'wx' });
  } catch (error) {
    // A full disk leaves half a file behind, and the next run would keep it as the owner's.
    if (['ENOSPC', 'EDQUOT', 'EFBIG', 'EIO'].includes(error?.code)) await fs.rm(filePath, { force: true }).catch(() => {});
    throw error;
  }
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

/** Permission bits of a file, or null when it cannot be read. A copy of a file is written with them. */
export async function fileMode(filePath) {
  try {
    return (await fs.stat(filePath)).mode & 0o777;
  } catch {
    return null;
  }
}

/** Narrow a copy to its source's permission bits; never widens it, leaves a link at `copyPath` alone. Best effort. */
export async function tightenMode(copyPath, sourcePath) {
  const own = await fs.lstat(copyPath).catch(() => null);
  // a second name of the same file would change with it
  if (!own?.isFile() || own.nlink > 1) return;
  const [copy, source] = await Promise.all([fileMode(copyPath), fileMode(sourcePath)]);
  if (copy === null || source === null) return;
  const next = copy & (source | 0o400);
  if (next !== copy) await fs.chmod(copyPath, next).catch(() => {});
}

/**
 * For a symlinked file: the file it leads to when that exists inside the project, otherwise null (it leaves the
 * project or leads nowhere, so it is not ours to write). undefined when the path is not a link.
 */
export async function linkedFileInProject(projectRoot, filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  if (!stat?.isSymbolicLink()) return undefined;
  try {
    const real = await fs.realpath(filePath);
    const relative = path.relative(await fs.realpath(projectRoot), real);
    return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative) ? null : real;
  } catch {
    return null;
  }
}

export async function writeJson(filePath, data, opts) {
  await writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`, opts);
}

const LOCK_STALE_MS = 10_000;
const LOCK_MAX_WAIT_MS = 5_000;

/**
 * Serialize read-modify-write mutations of a shared state file — across processes
 * (hook invocations run as separate node processes) and across concurrent async
 * flows in one process (parallel subagents). The lock is a directory created next
 * to the target file: `mkdir` is atomic, so exactly one caller can create it.
 *
 * The entire lock protocol lives in template_project/.claude/ukit/runtime/async-lock.mjs
 * (TASK-004 fix round 1): owner stamping (pid + token + pstart), recycled-pid
 * detection via recordedProcessGone, claim+quarantine stale reclaim, and verified
 * release exist exactly once there — this function and the token-utils.mjs twin
 * both delegate to it so the two protocol copies can never drift apart again.
 *
 * FAIL-CLOSED (TASK-004, unified with async-lock/ledger policy): if the lock cannot
 * be acquired within maxWaitMs the callback is SKIPPED — never run unlocked — and
 * the drop is journaled to `<file>.lock-drops.jsonl`. These state files are
 * advisory caches: losing an update was already the accepted outcome of the old
 * fail-open race; now it is explicit and journaled instead of a silent torn write.
 * @param {string} filePath - state file the mutation targets (lock lives beside it)
 * @param {() => Promise<*>} fn - critical section; its result is returned
 * @returns {Promise<*|undefined>} whatever fn resolves with, or undefined when the
 *   lock wait expired and the mutation was skipped (journaled)
 */
export async function withFileLock(filePath, fn, { staleMs = LOCK_STALE_MS, maxWaitMs = LOCK_MAX_WAIT_MS, onDrop } = {}) {
  const outcome = await withAsyncLock(filePath, { deadlineMs: maxWaitMs, staleMs }, fn);
  if (outcome?.ok === true) return outcome.value;
  // Fail closed: the mutation is dropped, never run unlocked. The drop is
  // journaled so the lost update is auditable; callers treat undefined as
  // "update skipped" (they already tolerated losing it silently).
  await journalDroppedLockMutation(filePath, {
    reason: 'lock-wait-expired',
    waitedMs: outcome?.waitedMs ?? maxWaitMs,
  });
  onDrop?.(outcome);
  return undefined;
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

// The sha256 of a file as it is, and as its LF and CRLF twins. Git on Windows (autocrlf) rewrites line endings on
// checkout, so a recorded hash that matches a twin still proves nobody edited the text. Binary files have no twins.
export function contentHashes(bytes) {
  const hash = (value) => createHash('sha256').update(value).digest('hex');
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(String(bytes), 'utf8');
  if (buf.includes(0)) return [hash(buf)];
  const lf = buf.toString('latin1').replace(/\r\n/g, '\n');
  return [hash(buf), hash(Buffer.from(lf, 'latin1')), hash(Buffer.from(lf.replace(/\n/g, '\r\n'), 'latin1'))];
}
