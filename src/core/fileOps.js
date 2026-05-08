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

export async function writeJson(filePath, data) {
  await writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`);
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
